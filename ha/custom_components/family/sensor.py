"""Sensor platform for the Family integration.

Per-member sensors:
  sensor.family_<name>_points       — leaderboard points (rank, role as attrs)
  sensor.family_<name>_pending_chores — count of PENDING chore assignments
                                       (list of { chore, points, due } as attr)

Both sensors expose a ``linked_person`` attribute when the member has been
mapped to an HA person entity via the options flow.
"""
from __future__ import annotations

import logging

from homeassistant.components.sensor import SensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity import DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from . import DATA_COORDINATOR
from .const import CONF_FAMILY_ID, CONF_MEMBER_PERSON_MAP, DOMAIN
from .coordinator import FamilyCoordinator

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    coordinator: FamilyCoordinator = hass.data[DOMAIN][entry.entry_id][DATA_COORDINATOR]
    person_map: dict[str, str] = entry.options.get(CONF_MEMBER_PERSON_MAP, {})

    leaderboard = ((coordinator.data or {}).get("family") or {}).get("leaderboard", [])
    entities: list[SensorEntity] = []
    for item in leaderboard:
        member = item["member"]
        user_id: str = member["user"]["id"]
        entities.append(FamilyPointsSensor(coordinator, member, entry, person_map.get(user_id)))
        entities.append(FamilyChoresSensor(coordinator, member, entry, person_map.get(user_id)))

    async_add_entities(entities)


def _device_info(coordinator: FamilyCoordinator, entry: ConfigEntry) -> DeviceInfo:
    return DeviceInfo(
        identifiers={(DOMAIN, entry.data[CONF_FAMILY_ID])},
        name=((coordinator.data or {}).get("family") or {}).get("name", "Family"),
        manufacturer="Family App",
        model="Family Hub",
    )


class _FamilyMemberSensor(CoordinatorEntity[FamilyCoordinator], SensorEntity):
    """Base class for per-member sensors."""

    _attr_has_entity_name = True

    def __init__(
        self,
        coordinator: FamilyCoordinator,
        member: dict,
        entry: ConfigEntry,
        linked_person: str | None,
    ) -> None:
        super().__init__(coordinator)
        self._user_id: str = member["user"]["id"]
        self._linked_person = linked_person
        self._attr_device_info = _device_info(coordinator, entry)

    def _leaderboard_entry(self) -> dict | None:
        for item in ((self.coordinator.data or {}).get("family") or {}).get("leaderboard", []):
            if item["member"]["user"]["id"] == self._user_id:
                return item
        return None

    def _pending_chores(self) -> list[dict]:
        chores = ((self.coordinator.data or {}).get("family") or {}).get("chores", [])
        return [
            {
                "chore": chore["title"],
                "points": chore["pointValue"],
                "due": assignment.get("dueAt"),
            }
            for chore in chores
            for assignment in chore.get("assignments", [])
            if assignment["assignee"]["id"] == self._user_id
            and assignment["status"] == "PENDING"
        ]


class FamilyPointsSensor(_FamilyMemberSensor):
    """Leaderboard points for one family member."""

    _attr_icon = "mdi:trophy"
    _attr_native_unit_of_measurement = "pts"

    def __init__(
        self,
        coordinator: FamilyCoordinator,
        member: dict,
        entry: ConfigEntry,
        linked_person: str | None,
    ) -> None:
        super().__init__(coordinator, member, entry, linked_person)
        display = member.get("alias") or member["user"]["displayName"]
        self._attr_unique_id = f"{DOMAIN}_{entry.data[CONF_FAMILY_ID]}_points_{self._user_id}"
        self._attr_name = f"{display} Points"

    @property
    def native_value(self) -> int | None:
        if entry := self._leaderboard_entry():
            return entry["points"]
        return None

    @property
    def extra_state_attributes(self) -> dict:
        attrs: dict = {}
        if item := self._leaderboard_entry():
            attrs["rank"] = item["rank"]
            attrs["role"] = item["member"]["role"]
            attrs["pending_chores"] = len(self._pending_chores())
        if self._linked_person:
            attrs["linked_person"] = self._linked_person
        return attrs


class FamilyChoresSensor(_FamilyMemberSensor):
    """Count of pending chore assignments for one family member."""

    _attr_icon = "mdi:broom"

    def __init__(
        self,
        coordinator: FamilyCoordinator,
        member: dict,
        entry: ConfigEntry,
        linked_person: str | None,
    ) -> None:
        super().__init__(coordinator, member, entry, linked_person)
        display = member.get("alias") or member["user"]["displayName"]
        self._attr_unique_id = f"{DOMAIN}_{entry.data[CONF_FAMILY_ID]}_chores_{self._user_id}"
        self._attr_name = f"{display} Pending Chores"

    @property
    def native_value(self) -> int:
        return len(self._pending_chores())

    @property
    def extra_state_attributes(self) -> dict:
        attrs: dict = {"pending_chores": self._pending_chores()}
        if self._linked_person:
            attrs["linked_person"] = self._linked_person
        return attrs
