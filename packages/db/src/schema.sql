-- ─── Auth ────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  display_name  TEXT NOT NULL,
  avatar_url    TEXT,
  accent_color  TEXT NOT NULL DEFAULT '#6366f1',
  pin_hash      TEXT,
  timezone      TEXT,
  birthday      TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id         TEXT PRIMARY KEY,
  token      TEXT NOT NULL UNIQUE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ─── Family ──────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS families (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  address    TEXT,
  lat        REAL,
  lng        REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS family_members (
  id        TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role      TEXT NOT NULL DEFAULT 'CHILD' CHECK (role IN ('OWNER','PARENT','GUARDIAN','CHILD')),
  points    INTEGER NOT NULL DEFAULT 0,
  alias             TEXT,
  immich_person_id  TEXT,
  joined_at         TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(family_id, user_id)
);

CREATE TABLE IF NOT EXISTS invite_tokens (
  id         TEXT PRIMARY KEY,
  family_id  TEXT NOT NULL,
  email      TEXT NOT NULL,
  token      TEXT NOT NULL UNIQUE,
  role       TEXT NOT NULL DEFAULT 'CHILD' CHECK (role IN ('OWNER','PARENT','GUARDIAN','CHILD')),
  expires_at TEXT NOT NULL,
  used_at    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ─── Calendar ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS calendars (
  id          TEXT PRIMARY KEY,
  family_id   TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  owner_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  name        TEXT NOT NULL,
  color       TEXT NOT NULL DEFAULT '#3B82F6',
  cal_dav_uid TEXT NOT NULL UNIQUE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS calendar_events (
  id          TEXT PRIMARY KEY,
  calendar_id TEXT NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  description TEXT,
  location    TEXT,
  start       TEXT NOT NULL,
  end         TEXT NOT NULL,
  all_day     INTEGER NOT NULL DEFAULT 0,
  recurrence  TEXT,
  color       TEXT,
  ical_uid    TEXT NOT NULL UNIQUE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ─── Reminder ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS reminders (
  id         TEXT PRIMARY KEY,
  owner_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  notes      TEXT,
  due_at     TEXT,
  done       INTEGER NOT NULL DEFAULT 0,
  done_at    TEXT,
  ical_uid   TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ─── Chore ───────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS chores (
  id          TEXT PRIMARY KEY,
  family_id   TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  description TEXT,
  point_value INTEGER NOT NULL DEFAULT 10,
  recurrence  TEXT,
  is_core     INTEGER NOT NULL DEFAULT 0,
  is_multi    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS chore_assignments (
  id             TEXT PRIMARY KEY,
  chore_id       TEXT NOT NULL REFERENCES chores(id) ON DELETE CASCADE,
  assignee_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status         TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','COMPLETED','APPROVED','REJECTED')),
  due_at         TEXT,
  completed_at   TEXT,
  approved_at    TEXT,
  approved_by    TEXT,
  points_awarded INTEGER,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS prizes (
  id          TEXT PRIMARY KEY,
  family_id   TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  description TEXT,
  point_cost  INTEGER NOT NULL,
  claimed_by  TEXT,
  claimed_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ─── Files ───────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS folders (
  id         TEXT PRIMARY KEY,
  family_id  TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  parent_id  TEXT REFERENCES folders(id),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS files (
  id                    TEXT PRIMARY KEY,
  family_id             TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  folder_id             TEXT REFERENCES folders(id) ON DELETE SET NULL,
  uploaded_by           TEXT NOT NULL REFERENCES users(id),
  name                  TEXT NOT NULL,
  s3_key                TEXT NOT NULL UNIQUE,
  bucket                TEXT NOT NULL,
  size                  INTEGER NOT NULL,
  mime_type             TEXT NOT NULL,
  expires_at            TEXT,
  deleted_at            TEXT,
  password_hash         TEXT,
  restricted_to_user_id TEXT,
  created_at            TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at            TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS file_shares (
  id             TEXT PRIMARY KEY,
  file_id        TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  shared_with_id TEXT,
  can_write      INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ─── Health ──────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS medications (
  id            TEXT PRIMARY KEY,
  family_id     TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  description   TEXT,
  manufacturer  TEXT,
  barcode       TEXT,
  photo_s3_key  TEXT,
  photo_bucket  TEXT,
  created_by    TEXT NOT NULL REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS medication_assignments (
  id              TEXT PRIMARY KEY,
  medication_id   TEXT NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
  member_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id       TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  dosage_amount   TEXT NOT NULL,
  schedule_type   TEXT NOT NULL DEFAULT 'PRN' CHECK (schedule_type IN ('SCHEDULED','PRN')),
  schedule_times  TEXT,
  schedule_days   TEXT,
  notes           TEXT,
  active          INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS medication_logs (
  id             TEXT PRIMARY KEY,
  assignment_id  TEXT NOT NULL REFERENCES medication_assignments(id) ON DELETE CASCADE,
  logged_by      TEXT NOT NULL REFERENCES users(id),
  amount         TEXT NOT NULL,
  given_at       TEXT NOT NULL,
  notes          TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS health_metrics (
  id           TEXT PRIMARY KEY,
  member_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id    TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  type         TEXT NOT NULL CHECK (type IN ('WEIGHT','HEIGHT','TEMPERATURE')),
  value        REAL NOT NULL,
  unit         TEXT NOT NULL,
  measured_at  TEXT NOT NULL,
  logged_by    TEXT NOT NULL REFERENCES users(id),
  notes        TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ─── App settings ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS app_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ─── Indexes ─────────────────────────────────────────────────────────────────

-- Auth
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);

-- Family membership — used on almost every authenticated request
CREATE INDEX IF NOT EXISTS idx_family_members_family ON family_members(family_id);
CREATE INDEX IF NOT EXISTS idx_family_members_user   ON family_members(user_id);

-- Calendars
CREATE INDEX IF NOT EXISTS idx_calendars_family      ON calendars(family_id);
-- Date-range queries for calendar views: WHERE calendar_id = ? AND start >= ? AND start < ?
CREATE INDEX IF NOT EXISTS idx_events_calendar_start ON calendar_events(calendar_id, start);

-- Reminders — list active reminders for a user ordered by due date
CREATE INDEX IF NOT EXISTS idx_reminders_owner_done  ON reminders(owner_id, done, due_at);

-- Chores
CREATE INDEX IF NOT EXISTS idx_chores_family         ON chores(family_id);
-- Filter by assignee + status (e.g. pending chores for a member)
CREATE INDEX IF NOT EXISTS idx_assignments_assignee  ON chore_assignments(assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_assignments_chore     ON chore_assignments(chore_id);

-- Prizes
CREATE INDEX IF NOT EXISTS idx_prizes_family         ON prizes(family_id);

-- Files
CREATE INDEX IF NOT EXISTS idx_folders_family_parent ON folders(family_id, parent_id);
CREATE INDEX IF NOT EXISTS idx_files_family_folder   ON files(family_id, folder_id);
CREATE INDEX IF NOT EXISTS idx_file_shares_file      ON file_shares(file_id);

-- Health
CREATE INDEX IF NOT EXISTS idx_medications_family          ON medications(family_id);
CREATE INDEX IF NOT EXISTS idx_med_assignments_member      ON medication_assignments(member_id, active);
CREATE INDEX IF NOT EXISTS idx_med_assignments_medication  ON medication_assignments(medication_id);
CREATE INDEX IF NOT EXISTS idx_med_logs_assignment         ON medication_logs(assignment_id, given_at);
CREATE INDEX IF NOT EXISTS idx_health_metrics_member_type  ON health_metrics(member_id, type, measured_at);

-- File short links (members-only sharing)
CREATE TABLE IF NOT EXISTS file_links (
  id          TEXT PRIMARY KEY,
  file_id     TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  created_by  TEXT NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_file_links_file ON file_links(file_id);

-- Ad-hoc medication dose logs (no assignment required)
CREATE TABLE IF NOT EXISTS ad_hoc_dose_logs (
  id             TEXT PRIMARY KEY,
  medication_id  TEXT NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
  member_id      TEXT REFERENCES users(id),
  logged_by      TEXT NOT NULL REFERENCES users(id),
  amount         TEXT NOT NULL,
  given_at       TEXT NOT NULL,
  notes          TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ad_hoc_dose_logs_med ON ad_hoc_dose_logs(medication_id, given_at);

-- Intake logs: water and coffee
CREATE TABLE IF NOT EXISTS intake_logs (
  id          TEXT PRIMARY KEY,
  family_id   TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  logged_by   TEXT NOT NULL REFERENCES users(id),
  member_id   TEXT REFERENCES users(id),
  type        TEXT NOT NULL CHECK (type IN ('WATER','COFFEE')),
  amount_ml   REAL NOT NULL,
  logged_at   TEXT NOT NULL,
  notes       TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_intake_logs_family_type ON intake_logs(family_id, type, logged_at);

-- Email ingest log
CREATE TABLE IF NOT EXISTS email_ingest_log (
  id           TEXT PRIMARY KEY,
  message_uid  TEXT NOT NULL,
  mailbox      TEXT NOT NULL,
  subject      TEXT,
  from_address TEXT,
  processed_at TEXT NOT NULL DEFAULT (datetime('now')),
  result       TEXT NOT NULL,
  detail       TEXT
);
CREATE INDEX IF NOT EXISTS idx_email_ingest_log_processed ON email_ingest_log(processed_at);

-- ─── Notes & Lists ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS notes (
  id             TEXT PRIMARY KEY,
  family_id      TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  created_by     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title          TEXT,
  content        TEXT,
  type           TEXT NOT NULL DEFAULT 'NOTE' CHECK (type IN ('NOTE','LIST')),
  visibility     TEXT NOT NULL DEFAULT 'PRIVATE' CHECK (visibility IN ('PRIVATE','PARENTS','MEMBER','CHILDREN','FAMILY')),
  target_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  color          TEXT,
  pinned         INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS note_items (
  id          TEXT PRIMARY KEY,
  note_id     TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  content     TEXT NOT NULL,
  checked     INTEGER NOT NULL DEFAULT 0,
  checked_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  checked_at  TEXT,
  position    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_notes_family     ON notes(family_id, created_at);
CREATE INDEX IF NOT EXISTS idx_notes_created_by ON notes(created_by);
CREATE INDEX IF NOT EXISTS idx_note_items_note  ON note_items(note_id, position);
