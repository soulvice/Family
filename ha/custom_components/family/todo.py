"""Todo platform for the Family integration.

todo.family_reminders  — all family reminders; supports create / complete / delete
todo.family_chores     — pending + completed chore assignments (read-only)
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from homeassistant.components.todo import (
    TodoItem,
    TodoItemStatus,
    TodoListEntity,
    TodoListEntityFeature,
)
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
    async_add_entities([
        FamilyRemindersTodo(coordinator, entry),
        FamilyChoresTodo(coordinator, entry),
    ])


def _device_info(coordinator: FamilyCoordinator, entry: ConfigEntry) -> DeviceInfo:
    return DeviceInfo(
        identifiers={(DOMAIN, entry.data[CONF_FAMILY_ID])},
        name=((coordinator.data or {}).get("family") or {}).get("name", "Family"),
        manufacturer="Family App",
        model="Family Hub",
    )


def _parse_due(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


class FamilyRemindersTodo(CoordinatorEntity[FamilyCoordinator], TodoListEntity):
    """Family reminders as a writable HA todo list."""

    _attr_has_entity_name = True
    _attr_name = "Reminders"
    _attr_icon = "mdi:bell-check"
    _attr_supported_features = (
        TodoListEntityFeature.CREATE_TODO_ITEM
        | TodoListEntityFeature.DELETE_TODO_ITEM
        | TodoListEntityFeature.UPDATE_TODO_ITEM
    )

    def __init__(self, coordinator: FamilyCoordinator, entry: ConfigEntry) -> None:
        super().__init__(coordinator)
        self._attr_unique_id = f"{DOMAIN}_{entry.data[CONF_FAMILY_ID]}_reminders"
        self._attr_device_info = _device_info(coordinator, entry)

    @property
    def todo_items(self) -> list[TodoItem]:
        reminders = (self.coordinator.data or {}).get("familyReminders") or []
        return [
            TodoItem(
                uid=r["id"],
                summary=r["title"],
                status=(
                    TodoItemStatus.COMPLETED
                    if r.get("done")
                    else TodoItemStatus.NEEDS_ACTION
                ),
                description=r.get("notes"),
                due=_parse_due(r.get("dueAt")),
            )
            for r in reminders
        ]

    async def async_create_todo_item(self, item: TodoItem) -> None:
        due_str = item.due.isoformat() if item.due else None
        await self.coordinator.client.create_reminder(
            title=item.summary,
            notes=item.description,
            due_at=due_str,
        )
        await self.coordinator.async_request_refresh()

    async def async_update_todo_item(self, item: TodoItem) -> None:
        if item.uid is None:
            return
        reminders = (self.coordinator.data or {}).get("familyReminders") or []
        current = next((r for r in reminders if r["id"] == item.uid), None)
        if current is None:
            return
        want_done = item.status == TodoItemStatus.COMPLETED
        if bool(current.get("done")) != want_done:
            await self.coordinator.client.toggle_reminder(item.uid)
            await self.coordinator.async_request_refresh()

    async def async_delete_todo_items(self, uids: list[str]) -> None:
        for uid in uids:
            await self.coordinator.client.delete_reminder(uid)
        await self.coordinator.async_request_refresh()


class FamilyChoresTodo(CoordinatorEntity[FamilyCoordinator], TodoListEntity):
    """Chore assignments as a read-only HA todo list."""

    _attr_has_entity_name = True
    _attr_name = "Chores"
    _attr_icon = "mdi:broom"
    # Read-only — HA still shows the list, but no add/edit controls appear
    _attr_supported_features = TodoListEntityFeature(0)

    def __init__(self, coordinator: FamilyCoordinator, entry: ConfigEntry) -> None:
        super().__init__(coordinator)
        self._attr_unique_id = f"{DOMAIN}_{entry.data[CONF_FAMILY_ID]}_chores"
        self._attr_device_info = _device_info(coordinator, entry)

    @property
    def todo_items(self) -> list[TodoItem]:
        chores = ((self.coordinator.data or {}).get("family") or {}).get("chores", [])
        items: list[TodoItem] = []
        for chore in chores:
            for a in chore.get("assignments", []):
                if a["status"] not in ("PENDING", "COMPLETED", "APPROVED"):
                    continue
                done = a["status"] in ("COMPLETED", "APPROVED")
                items.append(TodoItem(
                    uid=a["id"],
                    summary=f"{a['assignee']['displayName']}: {chore['title']}",
                    status=(
                        TodoItemStatus.COMPLETED if done else TodoItemStatus.NEEDS_ACTION
                    ),
                    due=_parse_due(a.get("dueAt")),
                ))
        return items
