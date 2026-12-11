import { afterEach, describe, expect, it, vi } from 'vitest'
import { clientKey } from '../lib/feedback-client-key'
import feedback, { type FeedbackContext } from '../pages/_api/api/feedback'

const submitted: unknown[] = []
vi.mock('vocs/config', () => ({
  Feedback: {
    slack: () => ({
      submit: async (data: unknown) => {
        submitted.push(data)
      },
    }),
  },
}))

afterEach(() => {
  submitted.length = 0
  vi.unstubAllGlobals()
})

const pageVote = {
  helpful: false,
  message: 'The faucet section could show the response example',
  pageUrl: 'https://tempo.com/developers/docs/quickstart/faucet',
}
const agentFeedback = {
  source: 'mcp',
  message: 'read_page is missing fee-token setup',
  relatedResource: '/docs/guide/payments/send-a-payment',
}

function post(body: unknown, headers: Record<string, string> = {}, context?: FeedbackContext) {
  return feedback(
    new Request('https://developers.tempo.xyz/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
    context,
  )
}

describe('clientKey', () => {
  const request = (headers: Record<string, string>) =>
    new Request('https://developers.tempo.xyz/api/feedback', { headers })

  it('uses the connecting IP for direct requests', () => {
    expect(
      clientKey(request({ 'CF-Connecting-IP': '192.0.2.7', 'X-Forwarded-For': '198.51.100.1' })),
    ).toBe('192.0.2.7')
  })

  it('uses the visitor seen by the tempo.com edge for proxied requests', () => {
    const egress = '2a06:98c0:3600::103'
    const key = clientKey(
      request({
        'CF-Connecting-IP': egress,
        'CF-Worker': 'tempo.com',
        'X-Forwarded-For': `203.0.113.9, 198.51.100.4, ${egress}`,
      }),
    )
    expect(key).toBe('tempo.com:198.51.100.4')
  })

  it('ignores a forged worker header from a regular client', () => {
    const key = clientKey(
      request({
        'CF-Connecting-IP': '192.0.2.7',
        'CF-Worker': 'tempo.com',
        'X-Forwarded-For': '198.51.100.4',
      }),
    )
    expect(key).toBe('192.0.2.7')
  })
})

describe('POST /api/feedback', () => {
  it('posts page feedback with a message to Slack', async () => {
    const response = await post(pageVote, { Origin: 'https://tempo.com' })
    expect(response.status).toBe(200)
    expect(submitted).toHaveLength(1)
  })

  it('accepts feedback from any origin', async () => {
    const response = await post(pageVote, { Origin: 'https://example.com' })
    expect(response.status).toBe(200)
    expect(submitted).toHaveLength(1)
  })

  it('accepts agent feedback without an origin', async () => {
    const response = await post(agentFeedback)
    expect(response.status).toBe(200)
    expect(submitted).toHaveLength(1)
  })

  it('limits submissions per client', async () => {
    const keys: string[] = []
    let remaining = 1
    const rateLimiter = {
      limit: async ({ key }: { key: string }) => {
        keys.push(key)
        return { success: remaining-- > 0 }
      },
    }
    const headers = { 'CF-Connecting-IP': '192.0.2.7' }
    expect((await post(agentFeedback, headers, { rateLimiter })).status).toBe(200)
    expect((await post(agentFeedback, headers, { rateLimiter })).status).toBe(429)
    expect(keys).toEqual(['192.0.2.7', '192.0.2.7'])
    expect(submitted).toHaveLength(1)
  })

  it('does not count malformed requests against the limit', async () => {
    let calls = 0
    const rateLimiter = {
      limit: async () => {
        calls++
        return { success: false }
      },
    }
    const response = await post({ source: 'mcp', sentiment: 'bogus' }, {}, { rateLimiter })
    expect(response.status).toBe(400)
    expect(calls).toBe(0)
  })

  it('records every vote in PostHog with its page', async () => {
    const fetchMock = vi.fn(async () => new Response(null))
    vi.stubGlobal('fetch', fetchMock)
    const pending: Promise<unknown>[] = []
    const response = await post(
      { helpful: true, pageUrl: 'https://tempo.com/developers/docs/guide/payments' },
      { Origin: 'https://tempo.com' },
      { posthog: { key: 'phc_test' }, waitUntil: (promise) => void pending.push(promise) },
    )
    await Promise.all(pending)

    expect(response.status).toBe(200)
    expect(submitted).toHaveLength(0)
    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit]
    expect(url.toString()).toBe('https://us.i.posthog.com/capture/')
    expect(JSON.parse(init.body as string)).toMatchObject({
      event: 'docs_feedback_submitted',
      properties: {
        feedback_helpful: true,
        feedback_path: '/guide/payments',
        feedback_page_url: 'https://tempo.com/developers/docs/guide/payments',
        feedback_posted_to_slack: false,
      },
    })
  })
})
