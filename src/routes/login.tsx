import { useState } from 'react'
import { Link, createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { AtSign } from '#/components/icons/at-sign'
import { LockKeyhole } from '#/components/icons/lock-keyhole'
import { z } from 'zod'
import { signIn } from '#/lib/auth-client'
import { safeRedirect } from '#/lib/format'
import { AuthDivider, AuthLayout } from '#/components/auth/auth-layout'
import { AuthField, FinePrint } from '#/components/auth/auth-field'
import { SocialButtons } from '#/components/auth/social-buttons'
import { RaisedButton } from '#/components/raised-button'
import { getClubPulse } from '#/server/public'

// Loose because an MCP app's sign-in arrives here with a signed query that has to
// stay in the URL: the auth client sends it along when the user logs in.
const searchSchema = z.looseObject({
  redirect: z.string().optional(),
  /** Set by Better Auth when a Google or GitHub sign-in fails. */
  error: z.string().max(100).optional().catch(undefined),
})

/**
 * Why a Google or GitHub sign-in failed. The likely "not linked" case: someone
 * started a password sign-up with this address and never confirmed it, and an
 * unconfirmed account is never linked to a provider. Resetting the password
 * proves the address and confirms the account, which unblocks linking.
 */
const SOCIAL_ERRORS: Record<string, string> = {
  account_not_linked:
    'This email already has a password account that was never confirmed. Use “Forgot password?” to claim it, then Google and GitHub sign-in will work too.',
}
const socialError = (code: string | undefined) =>
  code ? (SOCIAL_ERRORS[code] ?? "That sign-in didn't work. Try again.") : null

export const Route = createFileRoute('/login')({
  validateSearch: searchSchema,
  beforeLoad: ({ context, search }) => {
    if (context.user) throw redirect({ to: safeRedirect(search.redirect) })
  },
  loader: () => getClubPulse(),
  head: () => ({ meta: [{ title: 'Log in · RHS Coding Club' }] }),
  component: LoginPage,
})

function LoginPage() {
  const router = useRouter()
  const pulse = Route.useLoaderData()
  const { redirect: requested, error: providerError } = Route.useSearch()
  const next = safeRedirect(requested)
  const [error, setError] = useState<string | null>(socialError(providerError))
  const [pending, setPending] = useState(false)

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setPending(true)
    const form = new FormData(e.currentTarget)
    const { data, error: err } = await signIn.email({
      email: String(form.get('email')),
      password: String(form.get('password')),
    })
    if (err) {
      setPending(false)
      setError(
        err.code === 'EMAIL_NOT_VERIFIED'
          ? 'Confirm your email first. We just sent you a new link.'
          : (err.message ?? 'Could not sign in. Check your email and password.'),
      )
      return
    }
    // Continuing an MCP app's sign-in: the auth client is already navigating.
    if (data.redirect) return
    await router.invalidate()
    await router.navigate({ to: next })
  }

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Log in to submit challenges, RSVP, and check your points."
      pulse={pulse}
    >
      <SocialButtons callbackURL={next} />
      <AuthDivider>OR</AuthDivider>
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <p className="text-muted-foreground text-xs">
          Log in with your email and password
        </p>
        <AuthField
          id="email"
          label="Email"
          icon={<AtSign />}
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          required
        />
        <AuthField
          id="password"
          label="Password"
          icon={<LockKeyhole />}
          type="password"
          autoComplete="current-password"
          placeholder="Password"
          required
        />
        <Link
          to="/forgot-password"
          className="text-muted-foreground hover:text-foreground -mt-1 self-end text-xs underline-offset-4 hover:underline"
        >
          Forgot password?
        </Link>
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        <RaisedButton
          type="submit"
          size="lg"
          className="mt-1 w-full"
          loading={pending}
          loadingText="Signing in…"
        >
          Log in
        </RaisedButton>
      </form>
      <p className="text-muted-foreground text-sm">
        New here?{' '}
        <Link
          to="/signup"
          search={{ redirect: requested }}
          className="text-foreground font-medium underline-offset-4 hover:underline"
        >
          Join the club
        </Link>
      </p>
      <FinePrint action="continuing" />
    </AuthLayout>
  )
}
