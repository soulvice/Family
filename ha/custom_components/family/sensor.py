"""Sensor platform for the Family integration.

Per-member sensors (leaderboard):
  sensor.<family>_<name>_points           — leaderboard points
  sensor.<family>_<name>_pending_chores   — count of PENDING chore assignments

Per-member health sensors:
  sensor.<family>_<name>_weight           — latest recorded weight
  sensor.<family>_<name>_height           — latest recorded height
  sensor.<family>_<name>_temperature      — latest recorded temperature

Per-member intake sensors (resets each UTC day):
  sensor.<family>_<name>_water_today      — total water intake in mL
  sensor.<family>_<name>_coffee_today     — total coffee intake in mL

Per-member-medication sensors (one per active assignment):
  sensor.<family>_<name>_<medication>_last_dose — timestamp of most recent dose
"""
from __future__ import annotations

import logging
import re

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorStateClass,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import (
    UnitOfMass,
    UnitOfLength,
    UnitOfTemperature,
    UnitOfVolume,
)
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity import DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from . import DATA_COORDINATOR
from .const import CONF_FAMILY_ID, CONF_MEMBER_PERSON_MAP, DOMAIN
from .coordinator import FamilyCoordinator

_LOGGER = logging.getLogger(__name__)

# Maps API unit strings to HA unit constants where possible
_MASS_UNITS = {"kg": UnitOfMass.KILOGRAMS, "lb": UnitOfMass.POUNDS, "lbs": UnitOfMass.POUNDS}
_LENGTH_UNITS = {"cm": UnitOfLength.CENTIMETERS, "m": UnitOfLength.METERS, "in": UnitOfLength.INCHES, "ft": UnitOfLength.FEET}
_TEMP_UNITS = {"°C": UnitOfTemperature.CELSIUS, "C": UnitOfTemperature.CELSIUS, "°F": UnitOfTemperature.FAHRENHEIT, "F": UnitOfTemperature.FAHRENHEIT}


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    coordinator: FamilyCoordinator = hass.data[DOMAIN][entry.entry_id][DATA_COORDINATOR]
    person_map: dict[str, str] = entry.options.get(CONF_MEMBER_PERSON_MAP, {})

    data = coordinator.data or {}
    leaderboard = (data.get("family") or {}).get("leaderboard", [])
    medications = data.get("familyMedications") or []

    entities: list[SensorEntity] = []

    for item in leaderboard:
        member = item["member"]
        user_id: str = member["user"]["id"]
        linked = person_map.get(user_id)

        # Leaderboard
        entities.append(FamilyPointsSensor(coordinator, member, entry, linked))
        entities.append(FamilyChoresSensor(coordinator, member, entry, linked))

        # Health metrics
        for metric_type in ("WEIGHT", "HEIGHT", "TEMPERATURE"):
            entities.append(FamilyHealthMetricSensor(coordinator, member, entry, metric_type))

        # Intake
        entities.append(FamilyIntakeSensor(coordinator, member, entry, "WATER"))
        entities.append(FamilyIntakeSensor(coordinator, member, entry, "COFFEE"))

    # Medication sensors — one per active assignment
    for med in medications:
        for assignment in med.get("assignments", []):
            if not assignment.get("active", True):
                continue
            member_user = assignment.get("member")
            if not member_user:
                continue
            entities.append(
                FamilyMedicationSensor(coordinator, assignment, med, entry)
            )

    async_add_entities(entities)


# ── Shared helpers ────────────────────────────────────────────────────────────

def _device_info(coordinator: FamilyCoordinator, entry: ConfigEntry) -> DeviceInfo:
    return DeviceInfo(
        identifiers={(DOMAIN, entry.data[CONF_FAMILY_ID])},
        name=((coordinator.data or {}).get("family") or {}).get("name", "Family"),
        manufacturer="Family App",
        model="Family Hub",
    )


class _FamilyMemberSensor(CoordinatorEntity[FamilyCoordinator], SensorEntity):
    """Base for all per-member sensors."""

    _attr_has_entity_name = True

    def __init__(
        self,
        coordinator: FamilyCoordinator,
        member: dict,
        entry: ConfigEntry,
        linked_person: str | None = None,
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
            {"chore": c["title"], "points": c["pointValue"], "due": a.get("dueAt")}
            for c in chores
            for a in c.get("assignments", [])
            if a["assignee"]["id"] == self._user_id and a["status"] == "PENDING"
        ]

    def _latest_metric(self, metric_type: str) -> dict | None:
        """Return the most recent health_metric timeline entry for this member + type."""
        timeline = (self.coordinator.data or {}).get("familyHealthTimeline") or []
        for entry in timeline:  # already sorted newest-first by server
            if (
                entry.get("type") == "health_metric"
                and entry.get("memberId") == self._user_id
                and entry.get("metricType") == metric_type
            ):
                return entry
        return None

    def _intake_today_ml(self, intake_type: str) -> float:
        key = "waterToday" if intake_type == "WATER" else "coffeeToday"
        logs = (self.coordinator.data or {}).get(key) or []
        return sum(
            log.get("amountMl", 0.0)
            for log in logs
            if (log.get("member") or {}).get("id") == self._user_id
        )

    def _base_attrs(self) -> dict:
        attrs: dict = {}
        if self._linked_person:
            attrs["linked_person"] = self._linked_person
        return attrs


# ── Leaderboard sensors ───────────────────────────────────────────────────────

class FamilyPointsSensor(_FamilyMemberSensor):
    _attr_icon = "mdi:trophy"
    _attr_native_unit_of_measurement = "pts"
    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(self, coordinator, member, entry, linked_person):
        super().__init__(coordinator, member, entry, linked_person)
        display = member.get("alias") or member["user"]["displayName"]
        self._attr_unique_id = f"{DOMAIN}_{entry.data[CONF_FAMILY_ID]}_points_{self._user_id}"
        self._attr_name = f"{display} Points"

    @property
    def native_value(self) -> int | None:
        if e := self._leaderboard_entry():
            return e["points"]
        return None

    @property
    def extra_state_attributes(self) -> dict:
        attrs = self._base_attrs()
        if e := self._leaderboard_entry():
            attrs["rank"] = e["rank"]
            attrs["role"] = e["member"]["role"]
            attrs["pending_chores"] = len(self._pending_chores())
        return attrs


class FamilyChoresSensor(_FamilyMemberSensor):
    _attr_icon = "mdi:broom"
    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(self, coordinator, member, entry, linked_person):
        super().__init__(coordinator, member, entry, linked_person)
        display = member.get("alias") or member["user"]["displayName"]
        self._attr_unique_id = f"{DOMAIN}_{entry.data[CONF_FAMILY_ID]}_chores_{self._user_id}"
        self._attr_name = f"{display} Pending Chores"

    @property
    def native_value(self) -> int:
        return len(self._pending_chores())

    @property
    def extra_state_attributes(self) -> dict:
        attrs = self._base_attrs()
        attrs["pending_chores"] = self._pending_chores()
        return attrs


# ── Health metric sensors ─────────────────────────────────────────────────────

_METRIC_META: dict[str, tuple[str, str, type]] = {
    # type → (icon, state_class, device_class_or_None)
    "WEIGHT":      ("mdi:scale-bathroom", SensorStateClass.MEASUREMENT, None),
    "HEIGHT":      ("mdi:human-male-height", SensorStateClass.MEASUREMENT, None),
    "TEMPERATURE": ("mdi:thermometer", SensorStateClass.MEASUREMENT, SensorDeviceClass.TEMPERATURE),
}


class FamilyHealthMetricSensor(_FamilyMemberSensor):
    """Latest recorded health metric (weight / height / temperature) for a member."""

    def __init__(
        self,
        coordinator: FamilyCoordinator,
        member: dict,
        entry: ConfigEntry,
        metric_type: str,
    ) -> None:
        super().__init__(coordinator, member, entry)
        self._metric_type = metric_type
        display = member.get("alias") or member["user"]["displayName"]
        label = metric_type.capitalize()
        self._attr_unique_id = (
            f"{DOMAIN}_{entry.data[CONF_FAMILY_ID]}_metric_{metric_type.lower()}_{self._user_id}"
        )
        self._attr_name = f"{display} {label}"
        icon, state_class, device_class = _METRIC_META.get(
            metric_type, ("mdi:heart-pulse", SensorStateClass.MEASUREMENT, None)
        )
        self._attr_icon = icon
        self._attr_state_class = state_class
        if device_class:
            self._attr_device_class = device_class

    @property
    def native_value(self) -> float | None:
        if m := self._latest_metric(self._metric_type):
            return m.get("metricValue")
        return None

    @property
    def native_unit_of_measurement(self) -> str | None:
        if m := self._latest_metric(self._metric_type):
            raw_unit = m.get("metricUnit") or ""
            if self._metric_type == "WEIGHT":
                return _MASS_UNITS.get(raw_unit, raw_unit)
            if self._metric_type == "HEIGHT":
                return _LENGTH_UNITS.get(raw_unit, raw_unit)
            if self._metric_type == "TEMPERATURE":
                return _TEMP_UNITS.get(raw_unit, UnitOfTemperature.CELSIUS)
        return None

    @property
    def extra_state_attributes(self) -> dict:
        attrs = self._base_attrs()
        if m := self._latest_metric(self._metric_type):
            attrs["measured_at"] = m.get("timestamp")
        return attrs

    @property
    def available(self) -> bool:
        return self._latest_metric(self._metric_type) is not None


# ── Intake sensors ────────────────────────────────────────────────────────────

class FamilyIntakeSensor(_FamilyMemberSensor):
    """Total water or coffee intake for a member today (UTC day)."""

    _attr_state_class = SensorStateClass.TOTAL_INCREASING
    _attr_native_unit_of_measurement = UnitOfVolume.MILLILITERS

    def __init__(
        self,
        coordinator: FamilyCoordinator,
        member: dict,
        entry: ConfigEntry,
        intake_type: str,
    ) -> None:
        super().__init__(coordinator, member, entry)
        self._intake_type = intake_type
        display = member.get("alias") or member["user"]["displayName"]
        label = "Water Today" if intake_type == "WATER" else "Coffee Today"
        self._attr_icon = "mdi:water" if intake_type == "WATER" else "mdi:coffee"
        self._attr_unique_id = (
            f"{DOMAIN}_{entry.data[CONF_FAMILY_ID]}_intake_{intake_type.lower()}_{self._user_id}"
        )
        self._attr_name = f"{display} {label}"

    @property
    def native_value(self) -> float:
        return self._intake_today_ml(self._intake_type)


# ── Medication sensors ────────────────────────────────────────────────────────

class FamilyMedicationSensor(CoordinatorEntity[FamilyCoordinator], SensorEntity):
    """Last dose time for one medication assignment."""

    _attr_has_entity_name = True
    _attr_icon = "mdi:pill"
    _attr_device_class = SensorDeviceClass.TIMESTAMP

    def __init__(
        self,
        coordinator: FamilyCoordinator,
        assignment: dict,
        medication: dict,
        entry: ConfigEntry,
    ) -> None:
        super().__init__(coordinator)
        self._assignment_id: str = assignment["id"]
        self._med_id: str = medication["id"]
        member = assignment["member"]
        display = member.get("displayName", "Unknown")
        med_name = medication["name"]
        self._attr_unique_id = (
            f"{DOMAIN}_{entry.data[CONF_FAMILY_ID]}_med_{assignment['id']}"
        )
        self._attr_name = f"{display} {med_name} Last Dose"
        self._attr_device_info = _device_info(coordinator, entry)

    def _current_assignment(self) -> dict | None:
        for med in (self.coordinator.data or {}).get("familyMedications") or []:
            if med["id"] == self._med_id:
                for a in med.get("assignments", []):
                    if a["id"] == self._assignment_id:
                        return a
        return None

    @property
    def native_value(self):
        """Return last dose as an aware datetime (device_class=timestamp requires it)."""
        from datetime import datetime, timezone
        a = self._current_assignment()
        if not a:
            return None
        logs = a.get("logs") or []
        if not logs:
            return None
        raw = logs[0].get("givenAt")
        if not raw:
            return None
        try:
            dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            return None

    @property
    def extra_state_attributes(self) -> dict:
        a = self._current_assignment()
        if not a:
            return {}
        attrs: dict = {
            "dosage": a.get("dosageAmount"),
            "schedule_type": a.get("scheduleType"),
            "schedule_times": a.get("scheduleTimes"),
            "schedule_days": a.get("scheduleDays"),
            "active": a.get("active"),
        }
        logs = a.get("logs") or []
        if logs:
            attrs["last_dose_amount"] = logs[0].get("amount")
            attrs["last_dose_by"] = (logs[0].get("loggedBy") or {}).get("displayName")
        return attrs

    @property
    def available(self) -> bool:
        return self._current_assignment() is not None
