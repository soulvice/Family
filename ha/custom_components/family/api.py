"""Async GraphQL HTTP client for the Family API."""
from __future__ import annotations

import base64
import json
import time
from datetime import datetime, timedelta, timezone

import aiohttp

from .const import TOKEN_REFRESH_MARGIN

# ── GraphQL documents ─────────────────────────────────────────────────────────

_LOGIN = """
mutation Login($email: String!, $password: String!) {
  login(input: { email: $email, password: $password }) {
    accessToken
    user { id displayName }
  }
}
"""

_MY_FAMILIES = """
query {
  myFamilies { id name }
}
"""

_FAMILY_DATA = """
query FamilyData(
  $familyId: ID!
  $from: DateTime!
  $to: DateTime!
  $todayStart: DateTime!
  $todayEnd: DateTime!
) {
  family(id: $familyId) {
    id
    name
    leaderboard {
      rank
      points
      member {
        id
        role
        alias
        user { id displayName accentColor birthday }
      }
    }
    chores {
      id
      title
      pointValue
      assignments {
        id
        status
        dueAt
        assignee { id displayName }
      }
    }
    calendars {
      id
      name
      color
      owner { id displayName }
      events(from: $from, to: $to) {
        id
        title
        description
        location
        start
        end
        allDay
        icalUid
      }
    }
  }
  familyReminders(familyId: $familyId) {
    id
    title
    notes
    dueAt
    done
    doneAt
    owner { id displayName }
  }
  familyHealthTimeline(familyId: $familyId, limit: 200) {
    id
    type
    timestamp
    memberId
    memberName
    metricType
    metricValue
    metricUnit
  }
  familyMedications(familyId: $familyId) {
    id
    name
    description
    assignments {
      id
      member { id displayName }
      dosageAmount
      scheduleType
      scheduleTimes
      scheduleDays
      active
      logs(limit: 1) {
        givenAt
        amount
        loggedBy { displayName }
      }
    }
  }
  waterToday: familyIntakeLogs(
    familyId: $familyId
    type: WATER
    dateStart: $todayStart
    dateEnd: $todayEnd
  ) {
    id
    amountMl
    loggedAt
    member { id }
  }
  coffeeToday: familyIntakeLogs(
    familyId: $familyId
    type: COFFEE
    dateStart: $todayStart
    dateEnd: $todayEnd
  ) {
    id
    amountMl
    loggedAt
    member { id }
  }
}
"""

_CALENDAR_EVENTS = """
query CalendarEvents($calendarId: ID!, $from: DateTime!, $to: DateTime!) {
  calendar(id: $calendarId) {
    events(from: $from, to: $to) {
      id
      title
      description
      location
      start
      end
      allDay
      icalUid
    }
  }
}
"""

_CREATE_REMINDER = """
mutation CreateReminder($title: String!, $notes: String, $dueAt: DateTime) {
  createReminder(input: { title: $title, notes: $notes, dueAt: $dueAt }) {
    id title notes dueAt done
    owner { id displayName }
  }
}
"""

_TOGGLE_REMINDER = """
mutation ToggleReminder($id: ID!) {
  toggleReminder(id: $id) { id done doneAt }
}
"""

_DELETE_REMINDER = """
mutation DeleteReminder($id: ID!) {
  deleteReminder(id: $id)
}
"""


# ── Exceptions ────────────────────────────────────────────────────────────────

class FamilyApiError(Exception):
    """General API / network error."""


class FamilyAuthError(FamilyApiError):
    """Authentication failure (bad credentials or expired token)."""


# ── Client ────────────────────────────────────────────────────────────────────

class FamilyApiClient:
    """Async client for the Family GraphQL API.

    Holds a short-lived JWT access token.  Callers are responsible for
    calling :meth:`login` when :meth:`token_needs_refresh` returns *True*.
    """

    def __init__(self, session: aiohttp.ClientSession, url: str) -> None:
        self._session = session
        self._endpoint = url.rstrip("/") + "/graphql"
        self.token: str | None = None
        self._token_exp: float = 0.0

    # ── Auth ──────────────────────────────────────────────────────────────────

    def token_needs_refresh(self) -> bool:
        """True if the access token will expire within TOKEN_REFRESH_MARGIN seconds."""
        return time.time() >= self._token_exp - TOKEN_REFRESH_MARGIN

    @staticmethod
    def _decode_exp(token: str) -> float:
        part = token.split(".")[1]
        part += "=" * (-len(part) % 4)
        return float(json.loads(base64.urlsafe_b64decode(part)).get("exp", 0))

    async def login(self, email: str, password: str) -> dict:
        data = await self._gql(_LOGIN, {"email": email, "password": password}, auth=False)
        self.token = data["login"]["accessToken"]
        self._token_exp = self._decode_exp(self.token)
        return data["login"]

    # ── Queries ───────────────────────────────────────────────────────────────

    async def get_families(self) -> list[dict]:
        return (await self._gql(_MY_FAMILIES))["myFamilies"]

    async def fetch_data(
        self, family_id: str, from_dt: datetime, to_dt: datetime
    ) -> dict:
        now = datetime.now(timezone.utc)
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        today_end = today_start + timedelta(days=1)
        return await self._gql(
            _FAMILY_DATA,
            {
                "familyId": family_id,
                "from": from_dt.isoformat(),
                "to": to_dt.isoformat(),
                "todayStart": today_start.isoformat(),
                "todayEnd": today_end.isoformat(),
            },
        )

    async def fetch_calendar_events(
        self, calendar_id: str, from_dt: datetime, to_dt: datetime
    ) -> list[dict]:
        data = await self._gql(
            _CALENDAR_EVENTS,
            {
                "calendarId": calendar_id,
                "from": from_dt.isoformat(),
                "to": to_dt.isoformat(),
            },
        )
        return (data.get("calendar") or {}).get("events", [])

    # ── Mutations ─────────────────────────────────────────────────────────────

    async def create_reminder(
        self, title: str, notes: str | None, due_at: str | None
    ) -> dict:
        return (await self._gql(
            _CREATE_REMINDER, {"title": title, "notes": notes, "dueAt": due_at}
        ))["createReminder"]

    async def toggle_reminder(self, reminder_id: str) -> dict:
        return (await self._gql(_TOGGLE_REMINDER, {"id": reminder_id}))["toggleReminder"]

    async def delete_reminder(self, reminder_id: str) -> None:
        await self._gql(_DELETE_REMINDER, {"id": reminder_id})

    # ── Internal ─────────────────────────────────────────────────────────────

    async def _gql(
        self,
        query: str,
        variables: dict | None = None,
        auth: bool = True,
    ) -> dict:
        headers: dict[str, str] = {"Content-Type": "application/json"}
        if auth and self.token:
            headers["Authorization"] = f"Bearer {self.token}"

        try:
            async with self._session.post(
                self._endpoint,
                json={"query": query, "variables": variables or {}},
                headers=headers,
                timeout=aiohttp.ClientTimeout(total=30),
            ) as resp:
                if resp.status == 401:
                    raise FamilyAuthError("Unauthorized")
                resp.raise_for_status()
                body = await resp.json()
        except aiohttp.ClientError as err:
            raise FamilyApiError(f"Network error: {err}") from err

        if errors := body.get("errors"):
            msg = errors[0].get("message", "Unknown GraphQL error")
            if "Unauthorized" in msg or "UNAUTHORIZED" in msg:
                raise FamilyAuthError(msg)
            raise FamilyApiError(msg)

        return body["data"]
