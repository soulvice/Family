# Family — Home Assistant Integration

A Home Assistant custom component that connects to your Family server, pulling in calendars, reminders, chores, and the leaderboard as native HA entities.  Changes on the server are reflected immediately via GraphQL WebSocket subscriptions; a 5-minute poll acts as a fallback.

## What it creates

| Platform | Entity | Notes |
|---|---|---|
| **Calendar** | `calendar.family_<calendar_name>` | One per family calendar |
| **Sensor** | `sensor.family_<name>_points` | Leaderboard points; attrs: rank, role, linked\_person |
| **Sensor** | `sensor.family_<name>_pending_chores` | Count of PENDING assignments; attrs: list of chores |
| **Todo** | `todo.family_reminders` | All family reminders — create / complete / delete from HA |
| **Todo** | `todo.family_chores` | Pending chore assignments (read-only) |

All entities share a single *Family Hub* device in the device registry.

## Installation

1. Copy `custom_components/family/` into your HA config directory:
   ```
   config/
   └── custom_components/
       └── family/   ← paste here
   ```
2. Restart Home Assistant.
3. Go to **Settings → Integrations → Add Integration → Family**.

## Configuration

| Field | Example | Description |
|---|---|---|
| Server URL | `http://family.local:6767` | Base URL of your Family API |
| Email | `owner@example.com` | Owner account email |
| Password | `•••` | Owner account password |

If your account belongs to multiple families you will be asked to pick one.

## Options — member → person linking

After setup, click *Configure* on the integration card to map each family member to an existing HA `person.*` entity.  The mapping is stored in the config entry options and exposed as a `linked_person` attribute on each member's sensors, making it easy to use in automations:

```yaml
trigger:
  - platform: state
    entity_id: person.alice
    to: "home"
action:
  - service: todo.get_items
    target:
      entity_id: todo.family_reminders
```

## Real-time push events

The integration subscribes to:
- `choreUpdated(familyId)` — fires when any chore assignment changes status
- `eventChanged(calendarId)` — fires for every calendar on connect

Each push event triggers an immediate coordinator re-fetch so entity states update within seconds of a change on the server.  The WebSocket reconnects automatically with exponential back-off (5 s → 300 s) on any connection failure.

## Other integration ideas

Below are features that could be added in future iterations:

| Idea | Entity type | Notes |
|---|---|---|
| **Medication schedules** | `sensor` / `calendar` | Next dose time per member |
| **Health metrics** | `sensor` | Latest weight/temperature per member |
| **Prize redeemable** | `binary_sensor` | True when a member has enough points |
| **Water intake today** | `sensor` | Total mL logged today per member |
| **Family presence** | `binary_sensor` | True when any member is home (via person linking) |
| **Chore approval** | `event` | HA event entity fired when a chore needs parent approval |
| **Birthday reminder** | `calendar` | Synthetic all-day events from member birthdays |
| **File count** | `sensor` | Number of files in shared storage |

PRs welcome — the coordinator already fetches all data needed for most of these.
