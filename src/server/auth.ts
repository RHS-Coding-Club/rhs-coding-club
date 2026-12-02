import {
  createMiddleware,
  createServerFn,
  createServerOnlyFn,
} from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'
import { and, eq, gt } from 'drizzle-orm'
import { getDb, schema } from '#/db'
import { getAuth } from '#/lib/auth'
import { hasRole, isRole } from '#/lib/roles'
import type { Role } from '#/lib/roles'

export interface SessionUser {
  id: string
  name: string
  email: string
  image: string | null
  /** R2 key of an uploaded avatar; render with `avatarUrl(user)`. */
  avatarKey: string | null
  role: Role
}

export class AuthError extends Error {
  constructor(
    public readonly code: 'UNAUTHORIZED' | 'FORBIDDEN',
    message?: string,
  ) {
    super(message ?? code)
    this.name = 'AuthError'
  }
}

/**
 * The signed-in user, read past Better Auth's 5-minute cookie cache. The cache
 * would keep a session working after it was revoked (a password reset, signing
 * out other devices), and keep an old role or avatar, so the session row and
 * the user row are both checked on every call, in one query.
 */
export const readSessionUser = createServerOnlyFn(
  async (): Promise<SessionUser | null> => {
    const session = await getAuth().api.getSession({ headers: getRequestHeaders() })
    if (!session) return null
    const { user: u, session: s } = schema
    const row = await getDb()
      .select({ name: u.name, image: u.image, role: u.role, avatarKey: u.avatarKey })
      .from(s)
      .innerJoin(u, eq(u.id, s.userId))
      .where(
        and(
          eq(s.id, session.session.id),
          eq(s.userId, session.user.id),
          gt(s.expiresAt, new Date()),
        ),
      )
      .get()
    if (!row) return null
    return {
      id: session.user.id,
      name: row.name,
      email: session.user.email,
      image: row.image ?? null,
      avatarKey: row.avatarKey ?? null,
      // Read defensively so a bad value can never grant more than guest.
      role: isRole(row.role) ? row.role : 'guest',
    }
  },
)

/** The signed-in user, or null. Safe to call from any loader. */
export const getSessionUser = createServerFn({ method: 'GET' }).handler(readSessionUser)

/** Server-function middleware: rejects anonymous callers, exposes `context.user`. */
export const requireUser = createMiddleware({ type: 'function' }).server(
  async ({ next }) => {
    const user = await readSessionUser()
    if (!user) throw new AuthError('UNAUTHORIZED')
    return next({ context: { user } })
  },
)

/** Server-function middleware factory: requires `minimum` role or higher. */
export function requireRole(minimum: Role) {
  return createMiddleware({ type: 'function' })
    .middleware([requireUser])
    .server(async ({ next, context }) => {
      if (!hasRole(context.user.role, minimum)) throw new AuthError('FORBIDDEN')
      return next({ context: { user: context.user } })
    })
}

export const requireMember = requireRole('member')
export const requireOfficer = requireRole('officer')
export const requireAdmin = requireRole('admin')
