import { Client, fetchExchange, mapExchange, subscriptionExchange, type Operation } from '@urql/core'
import { createClient as createWsClient } from 'graphql-ws'
import { getAccessToken, setAccessToken } from './auth'
import { REFRESH_TOKEN_MUTATION } from './gql'

const WS_URL = import.meta.env.VITE_WS_URL ?? `ws://${location.host}/graphql`
const API_URL = import.meta.env.VITE_API_URL ?? '/graphql'

const wsClient = createWsClient({
  url: WS_URL,
  connectionParams: () => {
    const token = getAccessToken()
    return token ? { Authorization: `Bearer ${token}` } : {}
  },
})

// Serialise concurrent refresh attempts so only one request goes out at a time.
let pendingRefresh: Promise<string | null> | null = null

async function refreshAccessToken(): Promise<string | null> {
  if (pendingRefresh) return pendingRefresh
  pendingRefresh = doRefresh().finally(() => { pendingRefresh = null })
  return pendingRefresh
}

async function doRefresh(): Promise<string | null> {
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: REFRESH_TOKEN_MUTATION }),
    })
    const { data } = await res.json() as { data?: { refreshToken?: { accessToken: string } } }
    if (data?.refreshToken?.accessToken) {
      setAccessToken(data.refreshToken.accessToken)
      return data.refreshToken.accessToken
    }
  } catch {
    // no valid session — user needs to log in
  }
  return null
}

// Names of mutations that do their own auth — don't try to attach / refresh a token for these.
const AUTH_OPERATION_NAMES = new Set(['Login', 'LoginById', 'LoginWithPin', 'Register', 'RefreshToken'])

export const urqlClient = new Client({
  url: API_URL,
  exchanges: [
    mapExchange({
      async onOperation(operation: Operation) {
        const opName = (operation.query.definitions[0] as { name?: { value?: string } })?.name?.value
        if (opName && AUTH_OPERATION_NAMES.has(opName)) return operation

        let token = getAccessToken()
        if (!token) token = await refreshAccessToken()

        return {
          ...operation,
          context: {
            ...operation.context,
            fetchOptions: {
              credentials: 'include' as const,
              headers: token ? { Authorization: `Bearer ${token}` } : {},
            },
          },
        } as Operation
      },
    }),
    fetchExchange,
    subscriptionExchange({
      forwardSubscription(request) {
        const input = { ...request, query: request.query ?? '' }
        return {
          subscribe(sink) {
            const unsubscribe = wsClient.subscribe(input, sink)
            return { unsubscribe }
          },
        }
      },
    }),
  ],
})

export { refreshAccessToken }
