# FAMILY

Web application for montoring family, events, birthdays, calendars, reminders, chore.
# Foundation
## Core items are
- Authentication
- GraphQL API
- Exporting CalDAV, CardDAV, WebDAV  (<domain>/dav/<caldav|carddav|webdav>)
- ViteJS, Typescript, SQLITE
- UI elements = COSS-UI (Light and Dark)
- Websocket (live updates, chat, anything else)

## Design
This will provide calendars and task/reminders all importable in to apple calendars and reminders.
When you setup the family, there is a main shared calendar, each user (child/parent/etc..) has a calendar/reminders when they are added.

There is a chore list that you can assign task to members/users, completing chores contributes to points for the leader board and prizes/pocket money.

There is so much i want to add, so ensure the building blocks are there.

# IDEAS (Brain Dump)
## Health
- Family health is important, maybe we track member weights, medication (things like panadol, neurofen, when it/how much was taken so we can see when it should be taken next)
- If anyone has permentant medication we can see, and if its been taken
- Whos been sick when/why/how long/what with
- Doctors Appointments (kind of links to calendar, maybe doctors appointments a done here and auto added to calendar)

## Home Assistant Integration
**Goal:** Embed lightweight home controls into the family dashboard so members can manage lighting and other devices without leaving the app.

### Architecture
- Fastify adds a `homeAssistant` GraphQL resolver namespace that proxies to the HA REST/WebSocket API
- HA long-lived access token stored server-side only (env var / secrets store) — never sent to the browser
- Queries/mutations flow through the existing JWT auth so per-member permissions can be layered on later (e.g. children can read state but not control)
- GraphQL subscriptions (via the existing WebSocket transport) forward HA WebSocket entity state-change events for live updates

### GraphQL Shape (sketch)
```graphql
type HaEntity {
  entityId: String!
  friendlyName: String
  state: String!
  attributes: JSON
}

extend type Query {
  haEntities(domain: String): [HaEntity!]!   # e.g. domain: "light"
  haEntity(entityId: String!): HaEntity
}

extend type Mutation {
  haCallService(domain: String!, service: String!, entityId: String!, data: JSON): Boolean
}

extend type Subscription {
  haEntityChanged(entityId: String!): HaEntity
}
```

### UI — /home page (or dashboard panel)
- Sidebar entry: "Home" (house icon)
- Layout: room cards in a responsive grid (rooms sourced from HA area registry or manually configured)
- Each room card shows:
  - Room name + icon
  - Light group toggle (on/off) with brightness slider when on
  - Badge count for any other active entities (e.g. locks, sensors)
- Tap a room card to expand a drawer/sheet with all entities in that room
- Entity rows: toggle switch, brightness/color picker for lights; lock/unlock for doors; read-only for sensors
- Live state via subscription — no polling

### Config (stored in DB or env)
- `HA_BASE_URL` — e.g. `http://homeassistant.local:8123`
- `HA_TOKEN` — long-lived access token
- Optional: area-to-friendly-name overrides, entity exclusion list

### Permissions (future)
- Owner/parent: full read + control
- Child member: read-only by default; owner can grant control per area

### Build order
1. Server: HA HTTP client util, `haEntities` / `haEntity` queries, `haCallService` mutation
2. Server: WebSocket subscription bridge for entity state changes
3. Web: `/home` route + room grid, light toggle/slider
4. Web: room detail drawer with full entity list
5. Web: live updates via subscription
