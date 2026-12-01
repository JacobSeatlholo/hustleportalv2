import type { Metadata } from 'next'
import CaptureForm from './CaptureForm'

// The campaign landing page (public, no auth): where the ads send people.
// One job — turn a click into a dated-today lead in the adviser's pipeline.
// The ?c= token carries the campaign; without it the page still works and
// the lead routes to the default campaign (kbir1).

export const metadata: Metadata = {
  title: 'Free financial needs analysis | Speak to a qualified adviser',
  description:
    'Life cover, funeral cover, investments, retirement. Tell us what you need and a qualified South African financial adviser calls you back — the first conversation is free.',
}

export default async function CapturePage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string }>
}) {
  const { c } = await searchParams
  return <CaptureForm token={typeof c === 'string' ? c : ''} />
}
