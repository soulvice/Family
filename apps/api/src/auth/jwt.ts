import jwt from 'jsonwebtoken'

const ACCESS_SECRET = process.env.JWT_SECRET ?? 'dev-access-secret'

const DOWNLOAD_EXPIRES = '10m'

export function signDownloadToken(fileId: string): string {
  return jwt.sign({ fileId, dl: true }, ACCESS_SECRET, { expiresIn: DOWNLOAD_EXPIRES as jwt.SignOptions['expiresIn'] })
}

export function verifyDownloadToken(token: string): { fileId: string } | null {
  try {
    const p = jwt.verify(token, ACCESS_SECRET) as { fileId?: string; dl?: boolean }
    if (!p.dl || !p.fileId) return null
    return { fileId: p.fileId }
  } catch { return null }
}
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET ?? 'dev-refresh-secret'
const ACCESS_EXPIRES = process.env.JWT_EXPIRES_IN ?? '15m'
const REFRESH_EXPIRES = process.env.JWT_REFRESH_EXPIRES_IN ?? '7d'

export interface TokenPayload {
  userId: string
}

export function signAccessToken(payload: TokenPayload): string {
  return jwt.sign(payload, ACCESS_SECRET, { expiresIn: ACCESS_EXPIRES as jwt.SignOptions['expiresIn'] })
}

export function signRefreshToken(payload: TokenPayload): string {
  return jwt.sign(payload, REFRESH_SECRET, { expiresIn: REFRESH_EXPIRES as jwt.SignOptions['expiresIn'] })
}

export function verifyAccessToken(token: string): TokenPayload {
  return jwt.verify(token, ACCESS_SECRET) as TokenPayload
}

export function verifyRefreshToken(token: string): TokenPayload {
  return jwt.verify(token, REFRESH_SECRET) as TokenPayload
}
