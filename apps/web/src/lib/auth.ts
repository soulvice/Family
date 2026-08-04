// Access token lives in memory — never touches the DOM or localStorage.
// The refresh token is stored exclusively as an httpOnly cookie by the server.

let accessToken: string | null = null

export function getAccessToken() {
  return accessToken
}

export function setAccessToken(token: string | null) {
  accessToken = token
}

export function clearTokens() {
  accessToken = null
}
