import { Feedback } from 'vocs/config'
import { submitFeedback } from './feedback'
import { recordFeedback } from './feedback-analytics'

/** Read when feedback arrives: the site config also loads this module at build time, outside Vite. */
function posthogConfig() {
  const env = (import.meta.env ?? {}) as Record<string, string | undefined>
  return { key: env.VITE_POSTHOG_KEY, host: env.VITE_POSTHOG_HOST }
}

type VocsFeedbackData = {
  helpful: boolean
  category?: string | undefined
  message?: string | undefined
  pageUrl: string
  timestamp: string
}

export function createFeedbackAdapter() {
  return Feedback.from({
    type: 'tempo-feedback',
    async submit(data: VocsFeedbackData) {
      await submitFeedback(
        {
          source: 'docs',
          helpful: data.helpful,
          category: data.category,
          message: data.message,
          pageUrl: data.pageUrl,
          timestamp: data.timestamp,
        },
        { record: (feedback, posted) => recordFeedback(feedback, posted, posthogConfig()) },
      )
    },
  })
}
