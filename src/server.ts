import handler from '@tanstack/react-start/server-entry'
import {
  SIGN_IN_EMAIL,
  clientKey,
  isAuthWrite,
  isOAuthRoute,
  isRateLimited,
  signInAccountKey,
} from '#/lib/rate-limit'
import { withSecurityHeaders } from '#/lib/security-headers'
import { runScheduled } from '#/services/cron'

const isMcpPath = (pathname: string) =>
  pathname === '/mcp' || pathname.startsWith('/.well-known/')

// Worker entry: TanStack Start serves every request; the cron triggers in
// wrangler.jsonc call `scheduled`, which runs the matching background jobs.
export default {
  async fetch(request, env) {
    // Vite's dev client needs inline eval and a websocket, so dev skips the CSP.
    const secure = (response: Response) =>
      withSecurityHeaders(response, !import.meta.env.DEV)
    const { pathname } = new URL(request.url)
    const limiter = isAuthWrite(request.method, pathname)
      ? env.AUTH_LIMIT
      : isOAuthRoute(pathname)
        ? env.OAUTH_LIMIT
        : null
    const ip = clientKey(request.headers)
    const overLimit =
      (limiter && (await isRateLimited(limiter, ip))) ||
      // Per account too, so rotating networks can't guess one member's
      // password without limit. Skipped without an IP (local dev and tests).
      (ip !== null &&
        request.method === 'POST' &&
        pathname === SIGN_IN_EMAIL &&
        (await isRateLimited(env.ACCOUNT_LIMIT, await signInAccountKey(request))))
    if (overLimit) {
      return secure(
        Response.json(
          { code: 'RATE_LIMITED', message: 'Too many attempts. Try again in a minute.' },
          { status: 429, headers: { 'retry-after': '60' } },
        ),
      )
    }
    if (isMcpPath(pathname)) {
      const { handleMcpRequest } = await import('#/mcp/http')
      const response = await handleMcpRequest(request)
      if (response) return secure(response)
    }
    return secure(await handler.fetch(request))
  },
  scheduled(controller, _env, ctx) {
    ctx.waitUntil(runScheduled(controller.cron, new Date(controller.scheduledTime)))
  },
} satisfies ExportedHandler<Cloudflare.Env>
