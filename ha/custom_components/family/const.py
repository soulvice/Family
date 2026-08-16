"""Constants for the Family integration."""

DOMAIN = "family"

CONF_URL = "url"
CONF_EMAIL = "email"
CONF_PASSWORD = "password"
CONF_FAMILY_ID = "family_id"
CONF_FAMILY_NAME = "family_name"
CONF_MEMBER_PERSON_MAP = "member_person_map"

# Poll interval — short enough that we catch missed push events
DEFAULT_SCAN_INTERVAL = 300  # seconds

# Refresh the JWT if less than this many seconds remain
TOKEN_REFRESH_MARGIN = 120  # seconds

# Calendar event fetch window relative to now
CALENDAR_DAYS_PAST = 7
CALENDAR_DAYS_FUTURE = 60

# WebSocket reconnection
WS_INITIAL_BACKOFF = 5    # seconds
WS_MAX_BACKOFF = 300      # 5 minutes
WS_PROTOCOL = "graphql-ws"
