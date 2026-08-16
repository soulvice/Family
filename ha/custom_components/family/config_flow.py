"""Config flow for the Family integration.

Step 1 (user):     URL + email + password — validated by attempting login.
Step 2 (optional): If the account has multiple families, pick one.
Options flow:      Map each family member to a Home Assistant person entity.
"""
from __future__ import annotations

import logging
from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.core import callback
from homeassistant.helpers import selector
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import FamilyApiClient, FamilyApiError, FamilyAuthError
from .const import (
    CONF_EMAIL,
    CONF_FAMILY_ID,
    CONF_FAMILY_NAME,
    CONF_MEMBER_PERSON_MAP,
    CONF_PASSWORD,
    CONF_URL,
    DOMAIN,
)

_LOGGER = logging.getLogger(__name__)

STEP_USER_SCHEMA = vol.Schema({
    vol.Required(CONF_URL): str,
    vol.Required(CONF_EMAIL): str,
    vol.Required(CONF_PASSWORD): selector.TextSelector(
        selector.TextSelectorConfig(type=selector.TextSelectorType.PASSWORD)
    ),
})


class FamilyConfigFlow(ConfigFlow, domain=DOMAIN):
    """Config flow for Family."""

    VERSION = 1

    def __init__(self) -> None:
        self._url: str = ""
        self._email: str = ""
        self._password: str = ""
        self._families: list[dict] = []
        self._client: FamilyApiClient | None = None

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        errors: dict[str, str] = {}

        if user_input is not None:
            self._url = user_input[CONF_URL].rstrip("/")
            self._email = user_input[CONF_EMAIL]
            self._password = user_input[CONF_PASSWORD]

            session = async_get_clientsession(self.hass)
            self._client = FamilyApiClient(session, self._url)

            try:
                await self._client.login(self._email, self._password)
                self._families = await self._client.get_families()
            except FamilyAuthError:
                errors["base"] = "invalid_auth"
            except FamilyApiError:
                errors["base"] = "cannot_connect"
            except Exception:
                _LOGGER.exception("Unexpected error setting up Family")
                errors["base"] = "unknown"
            else:
                if not self._families:
                    errors["base"] = "no_families"
                elif len(self._families) == 1:
                    return await self._create_entry(self._families[0])
                else:
                    return await self.async_step_pick_family()

        return self.async_show_form(
            step_id="user",
            data_schema=STEP_USER_SCHEMA,
            errors=errors,
            description_placeholders={"url_hint": "e.g. http://family.local:6767"},
        )

    async def async_step_pick_family(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        if user_input is not None:
            family = next(f for f in self._families if f["id"] == user_input[CONF_FAMILY_ID])
            return await self._create_entry(family)

        schema = vol.Schema({
            vol.Required(CONF_FAMILY_ID): selector.SelectSelector(
                selector.SelectSelectorConfig(
                    options=[
                        selector.SelectOptionDict(value=f["id"], label=f["name"])
                        for f in self._families
                    ],
                )
            )
        })
        return self.async_show_form(step_id="pick_family", data_schema=schema)

    async def _create_entry(self, family: dict) -> ConfigFlowResult:
        unique_id = f"{self._url}_{family['id']}"
        await self.async_set_unique_id(unique_id)
        self._abort_if_unique_id_configured()

        return self.async_create_entry(
            title=family["name"],
            data={
                CONF_URL: self._url,
                CONF_EMAIL: self._email,
                CONF_PASSWORD: self._password,
                CONF_FAMILY_ID: family["id"],
                CONF_FAMILY_NAME: family["name"],
            },
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return FamilyOptionsFlow()


class FamilyOptionsFlow(OptionsFlow):
    """Options flow for linking family members to HA person entities."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        from . import DATA_COORDINATOR

        coordinator = self.hass.data[DOMAIN][self.config_entry.entry_id][DATA_COORDINATOR]
        leaderboard = ((coordinator.data or {}).get("family") or {}).get("leaderboard", [])

        if user_input is not None:
            # Strip blank entries
            mapping = {k: v for k, v in user_input.items() if v}
            return self.async_create_entry(
                title="", data={CONF_MEMBER_PERSON_MAP: mapping}
            )

        current_map: dict[str, str] = self.config_entry.options.get(
            CONF_MEMBER_PERSON_MAP, {}
        )

        # Build one entity-selector field per member
        schema_dict: dict = {}
        for entry in leaderboard:
            member = entry["member"]
            uid: str = member["user"]["id"]
            display: str = member.get("alias") or member["user"]["displayName"]
            schema_dict[vol.Optional(uid, default=current_map.get(uid, ""))] = (
                selector.EntitySelector(
                    selector.EntitySelectorConfig(domain="person")
                )
            )

        if not schema_dict:
            return self.async_create_entry(title="", data={})

        return self.async_show_form(
            step_id="init",
            data_schema=vol.Schema(schema_dict),
            description_placeholders={
                "hint": "Leave blank if a member has no corresponding HA person."
            },
        )
