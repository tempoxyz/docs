import build from '../dist/cloudflare/cloudflare-build.json'
import { trackDocsRequest } from '../src/lib/docs-request-analytics'
import type { FeedbackRateLimiter } from '../src/pages/_api/api/feedback'
import { handleApi } from './api'
import { serveAsset } from './assets'
import { developersHost, redirectDevelopers } from './developers'
import { edgeRedirect, edgeRewrite } from './routes'

type Env = {
  ASSETS: { fetch(request: Request): Promise<Response> }
  FEEDBACK_RATE_LIMIT?: FeedbackRateLimiter
}

export default {
  async fetch(request: Request, env: Env, ctx: { waitUntil(promise: Promise<unknown>): void }) {
    const startedAt = performance.now()
    const url = new URL(request.url)
    const redirect = edgeRedirect(url)
    if (redirect) return redirect

    const target = edgeRewrite(url)
    // Serve both the strip-prefix and doubled RSC URLs used by the web proxy.
    if (target.pathname.startsWith('/developers/RSC/')) {
      target.pathname = target.pathname.slice('/developers'.length)
    }
    const rewritten = target.href === request.url ? request : new Request(target, request)
    if (target.origin !== url.origin) {
      rewritten.headers.delete('host')
      if (url.pathname.startsWith('/ingest/')) {
        rewritten.headers.delete('authorization')
        rewritten.headers.delete('cookie')
      }
      return fetch(rewritten, { redirect: 'manual' })
    }

    const api = handleApi(rewritten, target.pathname, {
      feedback: {
        rateLimiter: env.FEEDBACK_RATE_LIMIT,
        posthog: build.posthog,
        waitUntil: (promise) => ctx.waitUntil(promise),
      },
    })
    if (api) return api
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Not Found', { status: 404 })
    }
    // Proxied services and API routes stay on the old host. Its pages and files move to tempo.com.
    if (url.hostname === developersHost) return redirectDevelopers(rewritten, env.ASSETS)

    const response = await serveAsset(rewritten, env.ASSETS)
    if (build.posthog.key && (response.ok || response.status === 304)) {
      ctx.waitUntil(trackDocsRequest(rewritten, response.status, startedAt, build.posthog))
    }
    return response
  },
}
