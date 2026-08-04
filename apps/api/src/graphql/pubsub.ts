import { createPubSub } from 'graphql-yoga'
import type { DbCalendarEvent, DbChoreAssignment } from '@family/db'

export type PubSubEvents = {
  EVENT_CHANGED: [calendarId: string, payload: { action: string; event: DbCalendarEvent }]
  CHORE_UPDATED: [familyId: string, payload: { action: string; assignment: DbChoreAssignment }]
}

export const pubsub = createPubSub<PubSubEvents>()
