"""Calendar platform for the Family integration.

FamilyCalendarEntity  — one per family calendar (fetched from API)
FamilyBirthdayCalendar — synthetic recurring events from member birthdays
"""
from __future__ import annotations

import logging
from datetime import date, datetime, timedelta, timezone

from homeassistant.components.calendar import CalendarEntity, CalendarEvent
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity import DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from . import DATA_COORDINATOR
from .const import CONF_FAMILY_ID, DOMAIN
from .coordinator import FamilyCoordinator

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    coordinator: FamilyCoordinator = hass.data[DOMAIN][entry.entry_id][DATA_COORDINATOR]
    family = (coordinator.data or {}).get("family", {})
    entities: list[CalendarEntity] = [
        FamilyCalendarEntity(coordinator, cal, entry)
        for cal in family.get("calendars", [])
    ]
    entities.append(FamilyBirthdayCalendar(coordinator, entry))
    async_add_entities(entities)


# ── Helpers ───────────────────────────────────────────────────────────────────

def _parse_start(value: str, all_day: bool) -> datetime | date:
    if all_day:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).date()
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _parse_end(value: str, all_day: bool) -> datetime | date:
    """Parse event end; for all-day CalDAV DTEND is the exclusive next day."""
    if all_day:
        d = datetime.fromisoformat(value.replace("Z", "+00:00")).date()
        # CalDAV stores DTEND as T00:00:00Z the day *after* the last day
        return d
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _to_ha_event(ev: dict) -> CalendarEvent | None:
    try:
        all_day = ev.get("allDay", False)
        return CalendarEvent(
            summary=ev["title"],
            start=_parse_start(ev["start"], all_day),
            end=_parse_end(ev["end"], all_day),
            description=ev.get("description"),
            location=ev.get("location"),
            uid=ev.get("icalUid") or ev.get("id"),
        )
    except Exception:
        _LOGGER.debug("Could not parse calendar event %s", ev.get("id"))
        return None


def _event_start_dt(e: CalendarEvent) -> datetime:
    """Normalise start to an aware datetime for sorting."""
    if isinstance(e.start, datetime):
        return e.start
    return datetime(e.start.year, e.start.month, e.start.day, tzinfo=timezone.utc)


# ── Entity ────────────────────────────────────────────────────────────────────

class FamilyCalendarEntity(CoordinatorEntity[FamilyCoordinator], CalendarEntity):
    """Calendar entity backed by a single Family calendar."""

    _attr_has_entity_name = True

    def __init__(
        self, coordinator: FamilyCoordinator, cal: dict, entry: ConfigEntry
    ) -> None:
        super().__init__(coordinator)
        self._cal_id: str = cal["id"]
        self._attr_unique_id = f"{DOMAIN}_{entry.data[CONF_FAMILY_ID]}_{cal['id']}"
        self._attr_name = cal["name"]
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.data[CONF_FAMILY_ID])},
            name=(coordinator.data or {}).get("family", {}).get("name", "Family"),
            manufacturer="Family App",
            model="Family Hub",
        )

    def _cached_events(self) -> list[CalendarEvent]:
        family = (self.coordinator.data or {}).get("family", {})
        for cal in family.get("calendars", []):
            if cal["id"] == self._cal_id:
                return [e for ev in cal.get("events", []) if (e := _to_ha_event(ev))]
        return []

    @property
    def event(self) -> CalendarEvent | None:
        """Return the next upcoming event (used for the entity state)."""
        now = datetime.now(timezone.utc)
        now_date = now.date()
        upcoming: list[CalendarEvent] = []
        for e in self._cached_events():
            if isinstance(e.end, datetime):
                if e.end > now:
                    upcoming.append(e)
            else:
                if e.end > now_date:
                    upcoming.append(e)
        return min(upcoming, key=_event_start_dt, default=None)

    async def async_get_events(
        self, hass: HomeAssistant, start_date: datetime, end_date: datetime
    ) -> list[CalendarEvent]:
        """Fetch events for the date range shown in the frontend calendar."""
        try:
            raw = await self.coordinator.client.fetch_calendar_events(
                self._cal_id, start_date, end_date
            )
            return [e for ev in raw if (e := _to_ha_event(ev))]
        except Exception as err:
            _LOGGER.error("Failed to fetch events for calendar %s: %s", self._cal_id, err)
            return []


# ── Birthday calendar ─────────────────────────────────────────────────────────

class FamilyBirthdayCalendar(CoordinatorEntity[FamilyCoordinator], CalendarEntity):
    """Synthetic all-day recurring events from family member birthdays.

    Events are generated on-the-fly from coordinator data — no API call needed
    for async_get_events.
    """

    _attr_has_entity_name = True
    _attr_name = "Birthdays"
    _attr_icon = "mdi:cake-variant"

    def __init__(self, coordinator: FamilyCoordinator, entry: ConfigEntry) -> None:
        super().__init__(coordinator)
        self._attr_unique_id = f"{DOMAIN}_{entry.data[CONF_FAMILY_ID]}_birthdays"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.data[CONF_FAMILY_ID])},
            name=(coordinator.data or {}).get("family", {}).get("name", "Family"),
            manufacturer="Family App",
            model="Family Hub",
        )

    def _birthdays(self) -> list[tuple[str, date]]:
        """Return [(display_name, birthday_date)] for all members with a birthday set."""
        leaderboard = ((self.coordinator.data or {}).get("family") or {}).get("leaderboard", [])
        result: list[tuple[str, date]] = []
        for item in leaderboard:
            member = item["member"]
            raw = member["user"].get("birthday")
            if not raw:
                continue
            try:
                bd = date.fromisoformat(raw[:10])  # "YYYY-MM-DD" or longer ISO string
                name = member.get("alias") or member["user"]["displayName"]
                result.append((name, bd))
            except ValueError:
                pass
        return result

    def _birthday_event(self, name: str, bday: date, year: int) -> CalendarEvent | None:
        """Build a CalendarEvent for a birthday occurrence in the given year."""
        try:
            start = date(year, bday.month, bday.day)
        except ValueError:
            return None  # Feb 29 in non-leap year
        return CalendarEvent(
            summary=f"{name}'s Birthday",
            start=start,
            end=start + timedelta(days=1),  # exclusive end for all-day events
        )

    @property
    def event(self) -> CalendarEvent | None:
        """Return the next upcoming birthday."""
        today = date.today()
        upcoming: list[tuple[date, CalendarEvent]] = []
        for name, bday in self._birthdays():
            for year_offset in (0, 1):
                ev = self._birthday_event(name, bday, today.year + year_offset)
                if ev and ev.start >= today:
                    upcoming.append((ev.start, ev))
                    break
        if not upcoming:
            return None
        return min(upcoming, key=lambda t: t[0])[1]

    async def async_get_events(
        self, hass: HomeAssistant, start_date: datetime, end_date: datetime
    ) -> list[CalendarEvent]:
        start_d = start_date.date() if isinstance(start_date, datetime) else start_date
        end_d = end_date.date() if isinstance(end_date, datetime) else end_date

        events: list[CalendarEvent] = []
        for name, bday in self._birthdays():
            for year in range(start_d.year, end_d.year + 1):
                ev = self._birthday_event(name, bday, year)
                if ev and start_d <= ev.start <= end_d:
                    events.append(ev)
        return events
