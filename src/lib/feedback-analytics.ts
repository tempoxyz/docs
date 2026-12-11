import type { NormalizedFeedback } from './feedback'

export type FeedbackAnalyticsConfig = { key?: string | undefined; host?: string | undefined }

/**
 * Records one feedback submission in PostHog, so votes and messages can be counted by page.
 * Event and property names match `POSTHOG_EVENTS.FEEDBACK_SUBMITTED` and
 * `POSTHOG_PROPERTIES.FEEDBACK_*` in `./posthog`, which this server-side module does not import.
 */
export async function recordFeedback(
  feedback: NormalizedFeedback,
  posted: boolean,
  { key, host }: FeedbackAnalyticsConfig,
): Promise<void> {
  if (!key) return
  const url = URL.parse(host || 'https://us.i.posthog.com')
  if (!url || !['https:', 'http:'].includes(url.protocol)) return
  url.pathname = `${url.pathname.replace(/\/$/, '')}/capture/`
  try {
    const response = await fetch(url, {
      body: JSON.stringify({
        api_key: key,
        distinct_id: `docs-feedback:${feedback.source}`,
        event: 'docs_feedback_submitted',
        timestamp: new Date().toISOString(),
        properties: feedbackProperties(feedback, posted),
      }),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    })
    await response.body?.cancel()
  } catch {
    // Analytics delivery does not affect the feedback response.
  }
}

export function feedbackProperties(feedback: NormalizedFeedback, posted: boolean) {
  return {
    $process_person_profile: false,
    site: 'docs',
    feedback_id: feedback.id,
    feedback_source: feedback.source,
    feedback_sentiment: feedback.sentiment,
    feedback_helpful: feedback.helpful ?? feedback.sentiment === 'positive',
    feedback_category: feedback.category,
    feedback_message: feedback.message,
    feedback_has_message: posted,
    feedback_page_url: feedback.pageUrl,
    feedback_path: feedback.path ?? feedback.relatedResource,
    feedback_tool: feedback.toolName,
    feedback_client: feedback.client,
    feedback_posted_to_slack: posted,
  }
}
