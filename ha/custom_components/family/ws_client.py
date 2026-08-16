"""WebSocket subscription manager for the Family integration.

Implements the graphql-ws protocol so Home Assistant receives push events
from the Family server and can update entities without waiting for the next
poll cycle.

Protocol flow (per graphql-ws spec):
  client → connection_init { payload: { Authorization: "Bearer <token>" } }
  server → connection_ack
  client → subscribe { id, payload: { query } }  (one per subscription)
  server → next { id, payload: { data } }         (live event messages)
  server → ping / client → pong                   (keep-alive)
  client → complete { id }                        (on unsubscribe)
"""
from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Callable

import aiohttp

from .const import WS_INITIAL_BACKOFF, WS_MAX_BACKOFF, WS_PROTOCOL

_LOGGER = logging.getLogger(__name__)


class FamilyWsManager:
    """Maintains a graphql-ws WebSocket connection.

    On each received ``next`` message the *on_event* coroutine is called so
    the coordinator can trigger an immediate refresh.  The connection
    automatically reconnects with exponential back-off on any error.
    """

    def __init__(
        self,
        hass,
        session: aiohttp.ClientSession,
        ws_url: str,
        on_event: Callable[[dict], None],
        get_token: Callable[[], str | None],
    ) -> None:
        self._hass = hass
        self._session = session
        self._ws_url = ws_url
        self._on_event = on_event
        self._get_token = get_token
        # subscription id → GQL subscription query
        self._subscriptions: dict[str, str] = {}
        self._task: asyncio.Task | None = None

    # ── Lifecycle ─────────────────────────────────────────────────────────────

    def add_subscription(self, sub_id: str, query: str) -> None:
        """Register a subscription to send on each (re)connect."""
        self._subscriptions[sub_id] = query

    def start(self) -> None:
        """Launch the background connection task."""
        self._task = self._hass.async_create_background_task(
            self._run(), name=f"family_ws_{id(self)}"
        )

    async def stop(self) -> None:
        """Cancel the background task and close the socket."""
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass

    # ── Connection loop ───────────────────────────────────────────────────────

    async def _run(self) -> None:
        backoff = WS_INITIAL_BACKOFF
        while True:
            try:
                await self._connect_and_listen()
                backoff = WS_INITIAL_BACKOFF  # reset after a clean close
            except asyncio.CancelledError:
                return
            except Exception as err:
                _LOGGER.warning(
                    "Family WS connection error: %s — reconnecting in %ds", err, backoff
                )
                try:
                    await asyncio.sleep(backoff)
                except asyncio.CancelledError:
                    return
                backoff = min(backoff * 2, WS_MAX_BACKOFF)

    async def _connect_and_listen(self) -> None:
        token = self._get_token()

        async with self._session.ws_connect(
            self._ws_url,
            protocols=[WS_PROTOCOL],
            heartbeat=30,
        ) as ws:
            _LOGGER.debug("Family WS connected to %s", self._ws_url)

            # ── Handshake ─────────────────────────────────────────────────────
            await ws.send_json({
                "type": "connection_init",
                "payload": {"Authorization": f"Bearer {token}" if token else ""},
            })

            acked = False

            async for msg in ws:
                if msg.type == aiohttp.WSMsgType.ERROR:
                    raise RuntimeError(f"WS error: {ws.exception()}")
                if msg.type != aiohttp.WSMsgType.TEXT:
                    break

                data: dict = json.loads(msg.data)
                msg_type: str = data.get("type", "")

                if not acked:
                    if msg_type != "connection_ack":
                        raise RuntimeError(
                            f"Expected connection_ack, got {msg_type!r}"
                        )
                    acked = True
                    _LOGGER.info(
                        "Family WS handshake complete — starting %d subscription(s)",
                        len(self._subscriptions),
                    )
                    for sub_id, query in self._subscriptions.items():
                        await ws.send_json({
                            "type": "subscribe",
                            "id": sub_id,
                            "payload": {"query": query},
                        })
                    continue

                await self._handle_message(ws, data, msg_type)

    async def _handle_message(
        self,
        ws: aiohttp.ClientWebSocketResponse,
        data: dict,
        msg_type: str,
    ) -> None:
        if msg_type == "next":
            sub_id = data.get("id", "?")
            _LOGGER.debug("Family WS push event on subscription %s", sub_id)
            await self._on_event(data)

        elif msg_type == "ping":
            await ws.send_json({"type": "pong"})

        elif msg_type == "error":
            _LOGGER.warning(
                "Family WS subscription %s error: %s",
                data.get("id"),
                data.get("payload"),
            )

        elif msg_type == "complete":
            _LOGGER.debug("Family WS subscription %s completed by server", data.get("id"))
