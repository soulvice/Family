"""DataUpdateCoordinator for the Family integration."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from homeassistant.core import HomeAssistant
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import FamilyApiClient, FamilyApiError, FamilyAuthError
from .const import CALENDAR_DAYS_FUTURE, CALENDAR_DAYS_PAST, DEFAULT_SCAN_INTERVAL, DOMAIN

_LOGGER = logging.getLogger(__name__)


class FamilyCoordinator(DataUpdateCoordinator[dict]):
    """Polls the Family GraphQL API and holds the latest state.

    WebSocket push events (see ws_client.py) call async_request_refresh()
    so entities update immediately on server changes, with the polling
    interval acting as a fallback for missed events.
    """

    def __init__(
        self,
        hass: HomeAssistant,
        client: FamilyApiClient,
        email: str,
        password: str,
        family_id: str,
    ) -> None:
        super().__init__(
            hass,
            _LOGGER,
            name=f"{DOMAIN}_{family_id}",
            update_interval=timedelta(seconds=DEFAULT_SCAN_INTERVAL),
        )
        self.client = client
        self._email = email
        self._password = password
        self.family_id = family_id

    async def _async_update_data(self) -> dict:
        # Proactively refresh the JWT before it expires
        if self.client.token_needs_refresh():
            _LOGGER.debug("Refreshing Family API token")
            try:
                await self.client.login(self._email, self._password)
            except FamilyApiError as err:
                raise UpdateFailed(f"Re-authentication failed: {err}") from err

        now = datetime.now(timezone.utc)
        from_dt = now - timedelta(days=CALENDAR_DAYS_PAST)
        to_dt = now + timedelta(days=CALENDAR_DAYS_FUTURE)

        try:
            return await self.client.fetch_data(self.family_id, from_dt, to_dt)
        except FamilyAuthError:
            # Token was accepted but the fetch still got a 401 — re-login once
            _LOGGER.warning("Family API auth error during fetch, re-authenticating")
            await self.client.login(self._email, self._password)
            return await self.client.fetch_data(self.family_id, from_dt, to_dt)
        except FamilyApiError as err:
            raise UpdateFailed(f"Failed to fetch Family data: {err}") from err
