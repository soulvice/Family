"""The Family integration.

Sets up:
  - FamilyApiClient   — async GraphQL HTTP client (JWT auth, auto-refresh)
  - FamilyCoordinator — DataUpdateCoordinator for periodic polls
  - FamilyWsManager   — graphql-ws subscription connection for push events

Push events (eventChanged, choreUpdated) trigger an immediate coordinator
refresh so entities reflect changes without waiting for the next poll.
"""
from __future__ import annotations

import logging

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import FamilyApiClient
from .const import CONF_EMAIL, CONF_FAMILY_ID, CONF_PASSWORD, CONF_URL, DOMAIN
from .coordinator import FamilyCoordinator
from .ws_client import FamilyWsManager

_LOGGER = logging.getLogger(__name__)

PLATFORMS = ["calendar", "sensor", "todo"]

# Keys stored in hass.data[DOMAIN][entry.entry_id]
DATA_COORDINATOR = "coordinator"
DATA_WS = "ws"


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up Family from a config entry."""
    session = async_get_clientsession(hass)
    client = FamilyApiClient(session, entry.data[CONF_URL])

    # Authenticate before the first poll
    await client.login(entry.data[CONF_EMAIL], entry.data[CONF_PASSWORD])

    coordinator = FamilyCoordinator(
        hass,
        client,
        email=entry.data[CONF_EMAIL],
        password=entry.data[CONF_PASSWORD],
        family_id=entry.data[CONF_FAMILY_ID],
    )
    await coordinator.async_config_entry_first_refresh()

    # Build WebSocket URL from the HTTP base URL
    http_base = entry.data[CONF_URL].rstrip("/")
    ws_url = (
        http_base.replace("https://", "wss://").replace("http://", "ws://")
        + "/graphql"
    )

    # Derive subscription subjects from the first fetch
    family = (coordinator.data or {}).get("family", {})
    family_id = entry.data[CONF_FAMILY_ID]
    calendar_ids = [c["id"] for c in family.get("calendars", [])]

    async def _on_push_event(event: dict) -> None:
        """Trigger a coordinator refresh whenever any push event arrives."""
        await coordinator.async_request_refresh()

    ws = FamilyWsManager(
        hass,
        session,
        ws_url,
        on_event=_on_push_event,
        get_token=lambda: client.token,
    )

    # Subscribe to chore assignments for the whole family
    ws.add_subscription(
        "chores",
        f'subscription {{ choreUpdated(familyId: "{family_id}") '
        f'{{ action assignment {{ id status assignee {{ id }} }} }} }}',
    )

    # Subscribe to calendar events for each calendar
    for cal_id in calendar_ids:
        ws.add_subscription(
            f"cal_{cal_id}",
            f'subscription {{ eventChanged(calendarId: "{cal_id}") '
            f'{{ action event {{ id title start end allDay }} }} }}',
        )

    ws.start()

    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = {
        DATA_COORDINATOR: coordinator,
        DATA_WS: ws,
    }

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(_async_update_listener))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload a config entry."""
    entry_data = hass.data[DOMAIN].get(entry.entry_id, {})

    # Stop the WebSocket connection first
    if ws := entry_data.get(DATA_WS):
        await ws.stop()

    if unload_ok := await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        hass.data[DOMAIN].pop(entry.entry_id, None)

    return unload_ok


async def _async_update_listener(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Reload the entry when options change (e.g. member-person mapping)."""
    await hass.config_entries.async_reload(entry.entry_id)
