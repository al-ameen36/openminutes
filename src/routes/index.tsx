import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { ShieldCheck } from 'lucide-react'

import { SUPPORTED_AUDIO_UPPER } from '~/shared/types'
import { getAppConfig } from '~/server/appConfig'
import { Dropzone } from '~/client/components/upload/Dropzone'
import { Logo } from '~/client/components/ui/Logo'

export const Route = createFileRoute('/')({
  loader: () => getAppConfig(),
  component: LandingPage,
})

function LandingPage() {
  const navigate = useNavigate()
  const { maxUploadBytes } = Route.useLoaderData()

  return (
    <div className="relative min-h-dvh overflow-hidden bg-desk-900 text-white">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(60% 45% at 50% -5%, rgb(233 171 68 / 0.13), transparent 70%), radial-gradient(40% 35% at 85% 100%, rgb(96 105 140 / 0.16), transparent 70%)',
        }}
      />

      <div className="relative mx-auto flex min-h-dvh max-w-2xl flex-col px-6 pb-16 pt-8 sm:px-8">
        <header className="fade-up flex items-center justify-between">
          <Logo />
          <span className="inline-flex items-center gap-1.5 text-xs text-desk-400">
            <ShieldCheck className="size-3.5" aria-hidden />
            Audio processed on the server
          </span>
        </header>

        <main className="flex flex-1 flex-col justify-center py-14">
          <p
            className="fade-up mb-5 inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-desk-400"
            style={{ animationDelay: '60ms' }}
          >
            <span className="h-px w-6 bg-honey-400/60" aria-hidden />
            From recording to minutes
          </p>

          <h1
            className="fade-up max-w-xl font-display text-[2.6rem] font-medium leading-[1.05] tracking-tight sm:text-6xl"
            style={{ animationDelay: '120ms' }}
          >
            Turn meeting recordings into{' '}
            <span className="highlight-sweep">useful minutes.</span>
          </h1>

          <p
            className="fade-up mt-6 max-w-lg text-[15px] leading-relaxed text-desk-400 sm:text-base"
            style={{ animationDelay: '200ms' }}
          >
            Upload a recording and get the minutes written for you — decisions,
            action items and key discussion points, with a clean transcript to
            match. Ready to share when the meeting ends.
          </p>

          <div
            className="fade-up mt-10"
            style={{ animationDelay: '280ms' }}
          >
            <Dropzone
              maxBytes={maxUploadBytes}
              onJobCreated={(jobId) =>
                navigate({ to: '/workspace/$jobId', params: { jobId } })
              }
            />
          </div>
        </main>

        <footer className="fade-up flex items-center justify-between text-xs text-desk-500" style={{ animationDelay: '360ms' }}>
          <span>{SUPPORTED_AUDIO_UPPER}</span>
          <span>Powered by Speechmatics</span>
        </footer>
      </div>
    </div>
  )
}
