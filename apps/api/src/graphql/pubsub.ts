import { createPubSub } from 'graphql-yoga'
import type { DbCalendarEvent, DbChoreAssignment, DbNote } from '@family/db'

export type PubSubEvents = {
  EVENT_CHANGED: [calendarId: string, payload: { action: string; event: DbCalendarEvent }]
  CHORE_UPDATED: [familyId: string, payload: { action: string; assignment: DbChoreAssignment }]
  NOTE_CHANGED: [familyId: string, payload: { action: string; note: DbNote }]
}

export const pubsub = createPubSub<PubSubEvents>()
