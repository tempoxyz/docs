import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFeedbackAdapter } from '../lib/feedback-adapter'

vi.mock('vocs/config', () => ({
  Feedback: {
    from: (adapter: unknown) => adapter,
    slack: () => ({ submit: async () => {} }),
  },
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('createFeedbackAdapter', () => {
  it('records widget votes in PostHog', async () => {
    vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test')
    const fetchMock = vi.fn(async () => new Response(null))
    vi.stubGlobal('fetch', fetchMock)

    await createFeedbackAdapter().submit({
      helpful: true,
      pageUrl: 'https://tempo.com/developers/docs/guide/payments',
      timestamp: new Date().toISOString(),
    })

    expect(fetchMock).toHaveBeenCalledOnce()
    const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit]
    expect(JSON.parse(init.body as string)).toMatchObject({
      event: 'docs_feedback_submitted',
      properties: { feedback_helpful: true, feedback_posted_to_slack: false },
    })
  })
})
