import { canonicalMailbox } from '#/lib/email-address'

/** Auth routes that send email, or check a password. Reads are never limited. */
const AUTH_WRITE =
  /^\/api\/auth\/(sign-in|sign-up|request-password-reset|send-verification-email|reset-password)(\/|$)/

export function isAuthWrite(method: string, pathname: string) {
  return method === 'POST' && AUTH_WRITE.test(pathname)
}

/**
 * MCP sign-in: tokens, consent, and authorize, which can fetch a client's
 * metadata. Limited apart from the routes above, so an app can't use up the
 * attempts someone on the same network needs to log in to the site.
 */
export function isOAuthRoute(pathname: string) {
  return pathname.startsWith('/api/auth/oauth2/')
}

/**
 * The rate-limit key for a visitor: their IPv4 address, or the /64 network of
 * an IPv6 one. A single IPv6 customer usually holds a whole /64, so keying on
 * the full address would give them billions of fresh allowances.
 */
export function clientKey(headers: Headers): string | null {
  const ip = headers.get('cf-connecting-ip')?.trim().toLowerCase()
  if (!ip) return null
  // IPv4, and IPv6 with an embedded IPv4 tail, are used as they are.
  if (!ip.includes(':') || ip.includes('.')) return ip
  const halves = ip.split('::')
  const left = halves[0] ? halves[0].split(':') : []
  const right = halves[1] ? halves[1].split(':') : []
  const groups =
    halves.length === 1
      ? left
      : [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right]
  const prefix = groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, ''))
  return `${prefix.join(':')}::/64`
}

/** Email sign-in, which checks a password and so also gets a per-account limit. */
export const SIGN_IN_EMAIL = '/api/auth/sign-in/email'

/**
 * The per-account key for an email sign-in attempt: a hash of the mailbox, so
 * guessing one member's password from many networks still runs into a limit.
 * Null when the body has no email (Better Auth rejects those itself).
 */
export async function signInAccountKey(request: Request): Promise<string | null> {
  let email: unknown
  try {
    email = (await request.clone().json<{ email?: unknown }>()).email
  } catch {
    return null
  }
  if (typeof email !== 'string' || !email.trim()) return null
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonicalMailbox(email)),
  )
  const hex = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
  return `sign-in:${hex}`
}

/**
 * True when this IP or user is over a Workers rate limit. Only Cloudflare sets
 * cf-connecting-ip (visitors can't), so local dev and tests have no IP limits.
 */
export async function isRateLimited(limiter: RateLimit, key: string | null | undefined) {
  if (!key) return false
  const { success } = await limiter.limit({ key })
  return !success
}
