import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { FeedbackError, parseFeedbackRequest, submitFeedback } from '../../../lib/feedback'
import { type FeedbackAnalyticsConfig, recordFeedback } from '../../../lib/feedback-analytics'

/** A Cloudflare Workers rate limit binding. */
export type FeedbackRateLimiter = { limit(options: { key: string }): Promise<{ success: boolean }> }

/** What the Worker provides; local dev runs without it. */
export type FeedbackContext = {
  rateLimiter?: FeedbackRateLimiter | undefined
  posthog?: FeedbackAnalyticsConfig | undefined
  waitUntil?: ((promise: Promise<unknown>) => void) | undefined
}

export function createFeedbackApp(context: FeedbackContext = {}) {
  const app = new Hono()

  app.use(
    '*',
    cors({
      allowHeaders: ['Content-Type'],
      allowMethods: ['POST', 'OPTIONS'],
      origin: (origin) => (isAllowedOrigin(origin) ? origin : null),
    }),
  )

  app.post('/api/feedback', async (c) => {
    if (context.rateLimiter) {
      const key = c.req.header('cf-connecting-ip') ?? 'unknown'
      const { success } = await context.rateLimiter.limit({ key })
      if (!success)
        return c.json({ success: false, error: 'Too many requests. Try again in a minute.' }, 429)
    }

    try {
      const body = await parseFeedbackRequest(c.req.raw)

      const result = await submitFeedback(body, {
        record: (feedback, posted) => {
          if (!context.posthog?.key) return
          const recorded = recordFeedback(feedback, posted, context.posthog)
          if (context.waitUntil) context.waitUntil(recorded)
          else return recorded
        },
      })
      return c.json({ success: true, id: result.feedback.id, delivered: result.delivered })
    } catch (error) {
      if (error instanceof FeedbackError) {
        const status = error.status === 413 ? 413 : 400
        return c.json({ success: false, error: error.message }, status)
      }

      console.error('Feedback submission failed:', error)
      return c.json({ success: false, error: 'Submission failed' }, 500)
    }
  })

  return app
}

export default function feedback(request: Request, context?: FeedbackContext) {
  return createFeedbackApp(context).fetch(request)
}

function isAllowedOrigin(origin: string | undefined) {
  if (!origin) return false
  if (process.env.NODE_ENV === 'development' && origin === 'http://localhost:5173') return true

  try {
    const { hostname, protocol } = new URL(origin)
    if (protocol !== 'https:') return false
    return (
      hostname === 'tempo.com' ||
      hostname === 'tempo.xyz' ||
      hostname.endsWith('.tempo.xyz') ||
      hostname.endsWith('.vercel.app')
    )
  } catch {
    return false
  }
}
