import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dir = dirname(fileURLToPath(import.meta.url))
const DB_PATH = process.env.DATABASE_PATH ?? 'family.db'

export const db = new DatabaseSync(DB_PATH)

db.exec('PRAGMA journal_mode = WAL')
db.exec('PRAGMA foreign_keys = ON')
db.exec('PRAGMA busy_timeout = 5000')
db.exec('PRAGMA synchronous = NORMAL')
db.exec('PRAGMA cache_size = -64000')
db.exec('PRAGMA temp_store = MEMORY')
db.exec('PRAGMA mmap_size = 2147483648')

const schema = readFileSync(resolve(__dir, 'schema.sql'), 'utf-8')
const schemaNoComments = schema.replace(/^\s*--.*$/gm, '')
const creates = schemaNoComments.split(/;\s*\n/).filter((s) => s.trim().startsWith('CREATE'))
for (const stmt of creates) db.exec(stmt + ';')

// Additive column migrations — safe to run repeatedly; SQLite throws on duplicate cols so we catch and ignore
const columnMigrations = [
  "ALTER TABLE users ADD COLUMN accent_color TEXT NOT NULL DEFAULT '#6366f1'",
  'ALTER TABLE users ADD COLUMN pin_hash TEXT',
  'ALTER TABLE users ADD COLUMN timezone TEXT',
  'ALTER TABLE families ADD COLUMN address TEXT',
  'ALTER TABLE families ADD COLUMN lat REAL',
  'ALTER TABLE families ADD COLUMN lng REAL',
  'ALTER TABLE calendar_events ADD COLUMN color TEXT',
  'ALTER TABLE calendar_events ADD COLUMN exceptions TEXT',
  'ALTER TABLE family_members ADD COLUMN alias TEXT',
  'ALTER TABLE chores ADD COLUMN is_core INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE chores ADD COLUMN is_multi INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE users ADD COLUMN birthday TEXT',
  'ALTER TABLE files ADD COLUMN expires_at TEXT',
  'ALTER TABLE files ADD COLUMN deleted_at TEXT',
  'ALTER TABLE files ADD COLUMN password_hash TEXT',
  'ALTER TABLE files ADD COLUMN restricted_to_user_id TEXT',
]
for (const m of columnMigrations) {
  try { db.exec(m) } catch { /* column already exists */ }
}

// If users.email was created as NOT NULL, rebuild the table to make it nullable.
// This is a one-time migration; after it runs the column will have notnull=0.
const emailColInfo = (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string; notnull: number }>)
  .find(c => c.name === 'email')
if (emailColInfo && emailColInfo.notnull === 1) {
  db.exec('PRAGMA foreign_keys = OFF')
  db.exec(`CREATE TABLE users_rebuild (
    id            TEXT PRIMARY KEY,
    email         TEXT UNIQUE,
    password_hash TEXT NOT NULL,
    display_name  TEXT NOT NULL,
    avatar_url    TEXT,
    accent_color  TEXT NOT NULL DEFAULT '#6366f1',
    pin_hash      TEXT,
    timezone      TEXT,
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
  )`)
  db.exec('INSERT INTO users_rebuild SELECT id, email, password_hash, display_name, avatar_url, accent_color, pin_hash, NULL, created_at, updated_at FROM users')
  db.exec('DROP TABLE users')
  db.exec('ALTER TABLE users_rebuild RENAME TO users')
  db.exec('PRAGMA foreign_keys = ON')
}

// Bootstrap personal calendars for any family members who don't have one (e.g. created before
// the createFamilyMember mutation was updated to auto-create them).
const membersWithoutCalendar = db
  .prepare(
    `SELECT fm.family_id, fm.user_id
     FROM family_members fm
     LEFT JOIN calendars c ON c.family_id = fm.family_id AND c.owner_id = fm.user_id
     WHERE c.id IS NULL`,
  )
  .all() as Array<{ family_id: string; user_id: string }>

for (const { family_id, user_id } of membersWithoutCalendar) {
  try {
    db.prepare(
      'INSERT INTO calendars (id, family_id, owner_id, name, color, cal_dav_uid) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(crypto.randomUUID(), family_id, user_id, 'Personal', '#10B981', crypto.randomUUID())
  } catch { /* ignore */ }
}

// auto_vacuum = INCREMENTAL reclaims space from deleted rows (refresh tokens, done reminders, etc.)
// without a full blocking VACUUM. The PRAGMA is stored in the db header; changing it requires
// one VACUUM to reorganise the file — only runs once on upgrade.
const avMode = (db.prepare('PRAGMA auto_vacuum').get() as { auto_vacuum: number }).auto_vacuum
if (avMode !== 2) {
  db.exec('PRAGMA auto_vacuum = INCREMENTAL')
  db.exec('VACUUM')
}

db.exec('PRAGMA optimize')

export * from './types.js'
