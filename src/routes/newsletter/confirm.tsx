import { useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { toast } from 'sonner'
import { MailCheck } from '#/components/icons/mail-check'
import { Unlink } from '#/components/icons/unlink'
import { PageHero } from '#/components/page-hero'
import { RaisedButton } from '#/components/raised-button'
import { unsubscribeSearchSchema } from '#/lib/schemas/newsletter'
import { serverErrorMessage } from '#/lib/schemas/community'
import { confirmSubscription, getUnsubscribeState } from '#/server/newsletter'

export const Route = createFileRoute('/newsletter/confirm')({
  validateSearch: unsubscribeSearchSchema,
  loaderDeps: ({ search }) => ({ token: search.token }),
  // Mail scanners open links, so reading this page changes nothing; the button confirms.
  loader: ({ deps }) => getUnsubscribeState({ data: { token: deps.token } }),
  head: () => ({
    meta: [
      { title: 'Confirm your subscription · RHS Coding Club' },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: ConfirmPage,
})

function ConfirmPage() {
  const initial = Route.useLoaderData()
  const { token } = Route.useSearch()
  const confirm = useServerFn(confirmSubscription)
  const [status, setStatus] = useState(initial.status)
  const [pending, setPending] = useState(false)

  async function onConfirm() {
    if (!token) return
    setPending(true)
    try {
      setStatus((await confirm({ data: { token } })).status)
    } catch (err) {
      toast.error(serverErrorMessage(err))
    } finally {
      setPending(false)
    }
  }

  const who = initial.email ? (
    <span className="font-mono text-[0.92em]">{initial.email}</span>
  ) : (
    'this address'
  )
  const home = (
    <RaisedButton asChild size="lg" variant="outline">
      <Link to="/">Back to the site</Link>
    </RaisedButton>
  )

  const view =
    status === 'pending'
      ? {
          icon: MailCheck,
          title: 'Confirm your subscription',
          description: <>Start sending the RHS Coding Club newsletter to {who}?</>,
          actions: (
            <>
              <RaisedButton
                size="lg"
                loading={pending}
                loadingText="Confirming…"
                onClick={onConfirm}
              >
                Confirm
              </RaisedButton>
              {home}
            </>
          ),
        }
      : status === 'active'
        ? {
            icon: MailCheck,
            title: 'You’re subscribed.',
            description: <>The next issue will land in {who}.</>,
            actions: home,
          }
        : status === 'unsubscribed'
          ? {
              icon: MailCheck,
              title: 'You unsubscribed.',
              description: (
                <>{who} is off the list. Sign up again from the site footer any time.</>
              ),
              actions: home,
            }
          : {
              icon: Unlink,
              title: 'This link doesn’t work.',
              description: (
                <>
                  The link may be cut off. Open it again from the email, or sign up again
                  from the site footer.
                </>
              ),
              actions: home,
            }

  const Icon = view.icon
  return (
    <div className="pb-16 sm:pb-24">
      <PageHero
        key={status}
        size="md"
        background={
          <div className="absolute inset-0 bg-[radial-gradient(55%_70%_at_88%_90%,color-mix(in_srgb,var(--brand-sky)_32%,transparent)_0%,transparent_70%)] dark:bg-[radial-gradient(55%_70%_at_88%_90%,color-mix(in_srgb,var(--brand-navy)_60%,transparent)_0%,transparent_70%)]" />
        }
        eyebrow={
          <span className="inline-flex items-center gap-2">
            <Icon className="size-4" aria-hidden="true" />
            Newsletter
          </span>
        }
        title={view.title}
        description={view.description}
        actions={view.actions}
      />
      <p role="status" className="sr-only">
        {status === 'active' ? 'You are subscribed.' : ''}
      </p>
    </div>
  )
}
