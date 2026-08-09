import { ImapFlow } from 'imapflow'
import PostalMime from 'postal-mime'
import { randomUUID } from 'node:crypto'
import { db } from '@family/db'

interface Log {
  info(obj: object | string, msg?: string): void
  error(obj: object | string, msg?: string): void
}

export interface ImapConfig {
  host: string | null
  port: number
  user: string | null
  password: string | null
  mailbox: string
  pollIntervalMinutes: number
  enabled: boolean
  targetCalendarId: string | null
}

function getSetting(key: string): string | null {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

export function getImapConfig(): ImapConfig {
  return {
    host: getSetting('imap.host'),
    port: Number(getSetting('imap.port') ?? 993),
    user: getSetting('imap.user'),
    password: getSetting('imap.password'),
    mailbox: getSetting('imap.mailbox') ?? 'INBOX',
    pollIntervalMinutes: Number(getSetting('imap.poll_interval_minutes') ?? 5),
    enabled: getSetting('imap.enabled') === 'true',
    targetCalendarId: getSetting('imap.target_calendar_id'),
  }
}

// ─── ICS parser ───────────────────────────────────────────────────────────────

interface VEvent {
  uid: string
  summary: string
  start: string
  end: string
  allDay: boolean
  description: string | null
  location: string | null
}

function unfoldIcs(text: string): string {
  return text.replace(/\r\n[ \t]/g, '').replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '')
}

function getIcsField(block: string, key: string): string | null {
  const match = block.match(new RegExp(`^${key}(?:;[^:]*)?:(.*)$`, 'm'))
  return match?.[1]?.trim().replace(/\\n/g, '\n').replace(/\\,/g, ',') ?? null
}

// Convert a local datetime string + TZID into a UTC ISO string using the
// Intl "reciprocal" approach: find the UTC moment whose wall clock in tzid
// equals the local string.
function localToUtcIso(localStr: string, tzid: string): string | null {
  const m = localStr.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/)
  if (!m) return null
  const [, yr, mo, dy, hr, mn, sc] = m
  // Candidate: treat localStr as UTC, then apply the real offset
  const candidate = Date.UTC(Number(yr), Number(mo) - 1, Number(dy), Number(hr), Number(mn), Number(sc))
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tzid,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    })
    const parts = Object.fromEntries(fmt.formatToParts(candidate).map((p) => [p.type, p.value]))
    const wallMs = Date.UTC(
      Number(parts.year), Number(parts.month) - 1, Number(parts.day),
      Number(parts.hour === '24' ? '0' : parts.hour), Number(parts.minute), Number(parts.second),
    )
    const offsetMs = wallMs - candidate
    const utcMs = candidate - offsetMs
    return new Date(utcMs).toISOString().replace(/\.\d{3}Z$/, 'Z')
  } catch {
    // IANA lookup failed — try parsing as a raw GMT offset (e.g. GMT+1000, GMT-05:00, UTC+5)
    const gm = tzid.match(/^(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?$/)
    if (gm) {
      const sign = gm[1] === '+' ? 1 : -1
      const offsetMs = sign * (Number(gm[2]) * 60 + Number(gm[3] ?? 0)) * 60_000
      return new Date(candidate - offsetMs).toISOString().replace(/\.\d{3}Z$/, 'Z')
    }
    return null
  }
}

// Get a DTSTART/DTEND field, normalising it to a UTC ISO string.
function getDateFieldUtc(block: string, key: string): { value: string; allDay: boolean } | null {
  // Try TZID form first: KEY;TZID=America/New_York:20240315T090000
  const tzidMatch = block.match(new RegExp(`^${key};TZID=([^:]+):(.+)$`, 'm'))
  if (tzidMatch) {
    const tzid = tzidMatch[1].trim()
    const raw = tzidMatch[2].trim()
    if (!raw.includes('T')) return { value: raw.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3'), allDay: true }
    const utc = localToUtcIso(raw, tzid)
    return utc ? { value: utc, allDay: false } : null
  }
  // Plain form: KEY:20240315T090000Z or KEY:20240315
  const plain = getIcsField(block, key)
  if (!plain) return null
  if (!plain.includes('T')) {
    return { value: plain.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3'), allDay: true }
  }
  const m = plain.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/)
  if (!m) return null
  // Always treat floating as UTC (safest assumption for inbound calendar emails)
  return { value: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`, allDay: false }
}

function parseIcs(icsText: string): VEvent[] {
  const unfolded = unfoldIcs(icsText)
  const blocks = unfolded.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g) ?? []
  return blocks.flatMap((block) => {
    const uid = getIcsField(block, 'UID')
    const summary = getIcsField(block, 'SUMMARY')
    if (!uid || !summary) return []
    const startField = getDateFieldUtc(block, 'DTSTART')
    const endField = getDateFieldUtc(block, 'DTEND')
    if (!startField) return []
    return [{
      uid, summary,
      start: startField.value,
      end: endField?.value ?? startField.value,
      allDay: startField.allDay,
      description: getIcsField(block, 'DESCRIPTION'),
      location: getIcsField(block, 'LOCATION'),
    }]
  })
}

// ─── Connection test ──────────────────────────────────────────────────────────

export async function testImapConnection(): Promise<string | null> {
  const config = getImapConfig()
  if (!config.host || !config.user || !config.password) {
    return 'IMAP host, username, and password are required'
  }
  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.port !== 143,
    auth: { user: config.user, pass: config.password },
    logger: false,
  })
  try {
    await client.connect()
    await client.logout()
    return null
  } catch (err) {
    return err instanceof Error ? err.message : String(err)
  }
}

// ─── Poll cycle ───────────────────────────────────────────────────────────────

export async function runEmailPoll(log: Log): Promise<number> {
  const config = getImapConfig()
  if (!config.host || !config.user || !config.password) return 0

  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.port !== 143,
    auth: { user: config.user, pass: config.password },
    logger: false,
  })

  let processed = 0

  try {
    await client.connect()
    const lock = await client.getMailboxLock(config.mailbox)
    try {
      const rawUids = await client.search({ seen: false }, { uid: true })
      const uids = Array.isArray(rawUids) ? rawUids : []
      if (uids.length === 0) return 0

      // Cap at 50 per cycle to avoid long-running polls
      const uidRange = uids.slice(0, 50).join(',')

      for await (const msg of client.fetch(uidRange, { source: true, uid: true }, { uid: true })) {
        try {
          const email = await new PostalMime().parse(msg.source as Buffer)
          const fromAddress = email.from?.address ?? null
          const subject = email.subject ?? null

          let result = 'ignored'
          let detail: string | null = null

          // Collect ICS content from all possible locations.
          // Clients differ: some send it as an attachment (various MIME types),
          // others embed it inline as a body part or in the plain-text body.
          const ICS_MIME = ['text/calendar', 'application/ics', 'application/x-vcalendar', 'text/x-vcalendar']
          const icsTexts: string[] = []

          for (const a of email.attachments ?? []) {
            const mt = a.mimeType?.toLowerCase() ?? ''
            if (ICS_MIME.some((t) => mt.startsWith(t)) || a.filename?.toLowerCase().endsWith('.ics')) {
              icsTexts.push(Buffer.from(a.content as Uint8Array).toString('utf-8'))
            }
          }
          // Fallback: ICS embedded directly in the plain-text body
          if (icsTexts.length === 0 && email.text?.includes('BEGIN:VCALENDAR')) {
            icsTexts.push(email.text)
          }

          if (icsTexts.length === 0) {
            const mimeTypes = (email.attachments ?? []).map((a) => a.mimeType ?? 'unknown').join(', ')
            detail = mimeTypes ? `No ICS found. Attachment MIME types: ${mimeTypes}` : 'No attachments'
          }

          if (icsTexts.length > 0) {
            if (!config.targetCalendarId) {
              result = 'no_calendar'
              detail = 'ICS found but no target calendar configured'
            } else {
              const calExists = db.prepare('SELECT id FROM calendars WHERE id = ?').get(config.targetCalendarId)
              if (!calExists) {
                result = 'no_calendar'
                detail = 'Configured target calendar was not found'
              } else {
                const created: string[] = []
                const skipped: string[] = []
                for (const icsText of icsTexts) {
                  const events = parseIcs(icsText)
                  const unfolded = icsText.replace(/\r\n[ \t]/g, '').replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '')
                  const rawBlocks = unfolded.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g) ?? []
                  const blockDiag = rawBlocks.map((b) => {
                    const getF = (k: string) => b.match(new RegExp(`^${k}(?:;[^:]*)?:(.*)$`, 'm'))?.[1]?.trim() ?? null
                    // Find the full DTSTART line (before value extraction) to see TZID etc.
                    const dtstartLine = b.match(/^DTSTART[^\r\n]*/m)?.[0] ?? null
                    return {
                      uid: getF('UID'),
                      summary: getF('SUMMARY'),
                      dtstart_line: dtstartLine,
                      dtstart_val: getF('DTSTART'),
                    }
                  })
                  log.info({
                    icsLen: icsText.length,
                    blockCount: rawBlocks.length,
                    blocks: blockDiag,
                    eventCount: events.length,
                  }, '[email-ingest] ICS parse result')
                  for (const event of events) {
                    const exists = db.prepare('SELECT id FROM calendar_events WHERE ical_uid = ?').get(event.uid)
                    if (exists) { skipped.push(event.summary); continue }
                    db.prepare(
                      `INSERT INTO calendar_events (id, calendar_id, ical_uid, title, description, location, start, end, all_day)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    ).run(
                      randomUUID(), config.targetCalendarId, event.uid,
                      event.summary, event.description, event.location,
                      event.start, event.end, event.allDay ? 1 : 0,
                    )
                    created.push(event.summary)
                  }
                }
                result = created.length > 0 || skipped.length > 0 ? 'calendar_event' : 'ics_parse_empty'
                detail = JSON.stringify({ created, skipped })
              }
            }
          }

          db.prepare(
            `INSERT INTO email_ingest_log (id, message_uid, mailbox, subject, from_address, result, detail)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          ).run(randomUUID(), String(msg.uid), config.mailbox, subject, fromAddress, result, detail)

          if (msg.uid != null) {
            await client.messageFlagsAdd(String(msg.uid), ['\\Seen'], { uid: true })
          }
          processed++
        } catch (err) {
          log.error({ err }, '[email-ingest] Failed to process message')
          try {
            db.prepare(
              `INSERT INTO email_ingest_log (id, message_uid, mailbox, subject, from_address, result, detail)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
            ).run(
              randomUUID(), String(msg.uid ?? '?'), config.mailbox,
              null, null, 'error',
              err instanceof Error ? err.message : String(err),
            )
          } catch { /* best effort */ }
        }
      }
    } finally {
      lock.release()
    }
  } catch (err) {
    // Produce a human-readable message before re-throwing so callers get context
    const friendly = (err as Record<string, unknown>)?.mailboxMissing === true
      ? `Mailbox "${config.mailbox}" does not exist on the server — update your IMAP settings`
      : err instanceof Error ? err.message : String(err)
    log.error({ err, mailbox: config.mailbox }, `[email-ingest] Poll failed: ${friendly}`)
    throw new Error(friendly)
  } finally {
    try { await client.logout() } catch { /* best effort */ }
  }

  return processed
}

// ─── Poller lifecycle ─────────────────────────────────────────────────────────

let pollerTimer: NodeJS.Timeout | null = null
let pollerLog: Log | null = null

export function startEmailPoller(log: Log): void {
  pollerLog = log
  if (pollerTimer) { clearInterval(pollerTimer); pollerTimer = null }

  const config = getImapConfig()
  if (!config.enabled || !config.host || !config.user || !config.password) return

  const intervalMs = Math.max(1, config.pollIntervalMinutes) * 60 * 1000
  pollerTimer = setInterval(
    () => runEmailPoll(log).catch((err: unknown) => log.error({ err }, '[email-ingest] Poll error')),
    intervalMs,
  )
  log.info(`[email-ingest] Polling ${config.mailbox} every ${config.pollIntervalMinutes}m`)
}

export function restartEmailPoller(): void {
  if (pollerLog) startEmailPoller(pollerLog)
}
