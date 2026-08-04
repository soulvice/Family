import { GraphQLError } from 'graphql'
import { pubsub } from '../pubsub.js'
import type { Context } from '../../context.js'

function requireAuth(ctx: Context) {
  if (!ctx.user) throw new GraphQLError('Unauthorized', { extensions: { code: 'UNAUTHORIZED' } })
  return ctx.user
}

export const subscriptionResolvers = {
  Subscription: {
    eventChanged: {
      subscribe: async function* (_: unknown, { calendarId }: { calendarId: string }, ctx: Context) {
        requireAuth(ctx)
        yield* pubsub.subscribe('EVENT_CHANGED', calendarId)
      },
      resolve: (payload: { action: string; event: unknown }) => payload,
    },

    choreUpdated: {
      subscribe: async function* (_: unknown, { familyId }: { familyId: string }, ctx: Context) {
        requireAuth(ctx)
        yield* pubsub.subscribe('CHORE_UPDATED', familyId)
      },
      resolve: (payload: { action: string; assignment: unknown }) => payload,
    },
  },
}
