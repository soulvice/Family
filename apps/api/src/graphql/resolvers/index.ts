import { GraphQLScalarType, Kind } from 'graphql'
import { authResolvers } from './auth.js'
import { familyResolvers } from './family.js'
import { calendarResolvers } from './calendar.js'
import { reminderResolvers } from './reminder.js'
import { choreResolvers } from './chore.js'
import { fileResolvers } from './file.js'
import { prizeResolvers } from './prize.js'
import { settingsResolvers } from './settings.js'
import { immichResolvers } from './immich.js'
import { healthResolvers } from './health.js'
import { subscriptionResolvers } from './subscription.js'
import { emailResolvers } from './email.js'
import { noteResolvers } from './notes.js'

const DateTimeScalar = new GraphQLScalarType({
  name: 'DateTime',
  // Output: DB stores ISO strings; also handle Date objects from pubsub payloads
  serialize: (value) => (value instanceof Date ? value.toISOString() : value),
  // Input: keep as ISO string — resolvers pass directly to SQLite which can't bind Date objects
  parseValue: (value) => (value instanceof Date ? value.toISOString() : String(value)),
  parseLiteral: (ast) => (ast.kind === Kind.STRING ? ast.value : null),
})

function merge(...resolvers: Record<string, unknown>[]): Record<string, unknown> {
  const result: Record<string, Record<string, unknown>> = {}
  for (const r of resolvers) {
    for (const [key, val] of Object.entries(r)) {
      result[key] = { ...(result[key] ?? {}), ...(val as Record<string, unknown>) }
    }
  }
  return result
}

export const resolvers = {
  DateTime: DateTimeScalar,
  ...merge(
    authResolvers,
    familyResolvers,
    calendarResolvers,
    reminderResolvers,
    choreResolvers,
    prizeResolvers,
    fileResolvers,
    settingsResolvers,
    immichResolvers,
    healthResolvers,
    subscriptionResolvers,
    emailResolvers,
    noteResolvers,
  ),
}
