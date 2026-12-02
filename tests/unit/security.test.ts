import { describe, expect, it } from 'vitest'
import { canonicalMailbox } from '#/lib/email-address'
import { clientKey, isAuthWrite, isOAuthRoute, signInAccountKey } from '#/lib/rate-limit'
import { redirectKind } from '#/lib/redirect-kind'
import { CONTENT_SECURITY_POLICY, withSecurityHeaders } from '#/lib/security-headers'

describe('canonicalMailbox', () => {
  it('folds aliases that reach one Gmail inbox', () => {
    const same = ['n.ame+1@gmail.com', 'NAME@gmail.com', 'na.me+x@googlemail.com']
    expect(new Set(same.map(canonicalMailbox))).toEqual(new Set(['name@gmail.com']))
  })

  it('keeps dots elsewhere, where they can be different people', () => {
    expect(canonicalMailbox('a.b+c@school.org')).toBe('a.b@school.org')
  })
})

const ipHeaders = (ip?: string) => new Headers(ip ? { 'cf-connecting-ip': ip } : {})

describe('clientKey', () => {
  it('keys IPv4 on the full address', () => {
    expect(clientKey(ipHeaders('203.0.113.7'))).toBe('203.0.113.7')
  })

  it('keys IPv6 on its /64, however the address is written', () => {
    const same = [
      '2001:db8:1:2::1',
      '2001:0db8:0001:0002:ffff:ffff:ffff:ffff',
      '2001:DB8:1:2:abcd::9',
    ]
    expect(new Set(same.map((ip) => clientKey(ipHeaders(ip))))).toEqual(
      new Set(['2001:db8:1:2::/64']),
    )
    expect(clientKey(ipHeaders('2001:db8::1'))).toBe('2001:db8:0:0::/64')
    expect(clientKey(ipHeaders('2001:db8:1:3::1'))).not.toBe('2001:db8:1:2::/64')
  })

  it('keeps IPv4-mapped addresses apart, and has no key without an IP', () => {
    expect(clientKey(ipHeaders('::ffff:203.0.113.7'))).toBe('::ffff:203.0.113.7')
    expect(clientKey(ipHeaders())).toBeNull()
  })
})

describe('signInAccountKey', () => {
  const attempt = (body: unknown) =>
    new Request('https://example.test/api/auth/sign-in/email', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })

  it('is the same for every alias of one mailbox, and leaves the body readable', async () => {
    const request = attempt({ email: 'n.ame+x@gmail.com', password: 'pw' })
    const key = await signInAccountKey(request)
    expect(key).toBe(await signInAccountKey(attempt({ email: 'NAME@gmail.com' })))
    expect(key).not.toContain('name')
    await expect(request.json()).resolves.toMatchObject({ password: 'pw' })
  })

  it('has no key for a body without an email', async () => {
    expect(await signInAccountKey(attempt('not json'))).toBeNull()
    expect(await signInAccountKey(attempt({ email: 4 }))).toBeNull()
  })
})

describe('isAuthWrite', () => {
  it('covers password checks and routes that send email', () => {
    expect(isAuthWrite('POST', '/api/auth/sign-in/email')).toBe(true)
    expect(isAuthWrite('POST', '/api/auth/sign-up/email')).toBe(true)
    expect(isAuthWrite('POST', '/api/auth/request-password-reset')).toBe(true)
    expect(isAuthWrite('POST', '/api/auth/send-verification-email')).toBe(true)
  })

  it('leaves reads and OAuth callbacks alone', () => {
    expect(isAuthWrite('GET', '/api/auth/get-session')).toBe(false)
    expect(isAuthWrite('GET', '/api/auth/callback/github')).toBe(false)
    expect(isAuthWrite('POST', '/api/auth/sign-out')).toBe(false)
  })
})

describe('isOAuthRoute', () => {
  it('covers MCP sign-in, apart from the limit on site logins', () => {
    expect(isOAuthRoute('/api/auth/oauth2/token')).toBe(true)
    expect(isOAuthRoute('/api/auth/oauth2/authorize')).toBe(true)
    expect(isAuthWrite('POST', '/api/auth/oauth2/token')).toBe(false)
    expect(isOAuthRoute('/api/auth/sign-in/email')).toBe(false)
  })
})

describe('redirectKind', () => {
  it('only trusts https', () => {
    expect(redirectKind('https://claude.ai/api/mcp/auth_callback')).toBe('https')
    expect(redirectKind('http://localhost:3334/callback')).toBe('local')
    expect(redirectKind('http://127.0.0.1:3334/callback')).toBe('local')
    expect(redirectKind('http://[::1]:3334/callback')).toBe('local')
  })

  it('warns about everything else, including addresses dressed as local', () => {
    expect(redirectKind('cursor://anysphere.cursor/oauth')).toBe('other')
    expect(redirectKind('my-app:/callback')).toBe('other')
    expect(redirectKind('http://evil.example/callback')).toBe('other')
    expect(redirectKind('http://localhost.evil.example/callback')).toBe('other')
    expect(redirectKind(undefined)).toBe('other')
  })
})

describe('withSecurityHeaders', () => {
  it('adds the headers and keeps the response', async () => {
    const res = withSecurityHeaders(
      new Response('hi', { status: 201, headers: { etag: 'x' } }),
    )
    expect(res.status).toBe(201)
    expect(res.headers.get('etag')).toBe('x')
    expect(res.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY)
    expect(res.headers.get('x-frame-options')).toBe('DENY')
    expect(await res.text()).toBe('hi')
  })

  it('can skip only the CSP, and handles an empty 304', () => {
    const res = withSecurityHeaders(new Response(null, { status: 304 }), false)
    expect(res.headers.get('content-security-policy')).toBeNull()
    expect(res.headers.get('x-frame-options')).toBe('DENY')
  })
})
