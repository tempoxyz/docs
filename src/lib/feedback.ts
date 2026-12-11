import { Feedback } from 'vocs/config'
import { z } from 'zod'

const maxBodyBytes = 16 * 1024
const maxMessageLength = 4_000
const maxShortLength = 160
const maxUrlLength = 2_048
// Slack only gets feedback with a written message of at least this many visible characters,
// using at least this many different ones, so votes and filler such as "hi" or "aaaa" are only counted.
const minMessageLength = 6
const minDistinctCharacters = 4
const defaultPageUrl = 'https://tempo.com/developers/'

const schemeUrlPattern = /\b[a-z][a-z0-9+.-]*:\/\/[^\s<>"'`]+/gi
const bareIpv4Pattern = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g
// Hostnames without a scheme, such as example.com/x, which Slack also turns into links.
const bareHostPattern =
  /(?<![\w@./:[-])((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,})(?=[:/\s)\],;!?]|\.?$|\.\s)/gi
const invisibleCategory = /^[\p{Cc}\p{Cf}]$/u

const feedbackInputSchema = z
  .object({
    source: z.enum(['docs', 'mcp']).optional(),
    helpful: z.boolean().optional(),
    sentiment: z.enum(['positive', 'negative', 'neutral']).optional(),
    category: z.string().optional(),
    message: z.string().optional(),
    pageUrl: z.string().optional(),
    path: z.string().optional(),
    toolName: z.string().optional(),
    relatedTool: z.string().optional(),
    relatedResource: z.string().optional(),
    client: z.string().optional(),
    requestId: z.string().optional(),
    timestamp: z.string().optional(),
  })
  .strict()

export type FeedbackInput = z.input<typeof feedbackInputSchema>

export type NormalizedFeedback = {
  id: string
  source: 'docs' | 'mcp'
  sentiment: 'positive' | 'negative' | 'neutral'
  timestamp: string
  helpful?: boolean | undefined
  category?: string | undefined
  message?: string | undefined
  pageUrl?: string | undefined
  path?: string | undefined
  toolName?: string | undefined
  relatedResource?: string | undefined
  client?: string | undefined
  requestId?: string | undefined
}

export type SubmitFeedbackResult = {
  feedback: NormalizedFeedback
  /** Whether the feedback reached Slack. */
  delivered: boolean
  /** Whether the feedback has a written message worth posting to Slack. */
  posted: boolean
}

export type SubmitFeedbackOptions = {
  /** Records every accepted submission, such as in PostHog, whether or not it goes to Slack. */
  record?: ((feedback: NormalizedFeedback, posted: boolean) => Promise<void> | void) | undefined
}

export async function parseFeedbackRequest(request: Request): Promise<FeedbackInput> {
  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (contentLength > maxBodyBytes) throw new FeedbackError('Request body too large', 413)

  const text = await request.text().catch(() => {
    throw new FeedbackError('Could not read request body', 400)
  })

  if (new TextEncoder().encode(text).byteLength > maxBodyBytes)
    throw new FeedbackError('Request body too large', 413)

  try {
    return JSON.parse(text) as FeedbackInput
  } catch {
    throw new FeedbackError('Invalid JSON', 400)
  }
}

export async function submitFeedback(
  input: FeedbackInput,
  options: SubmitFeedbackOptions = {},
): Promise<SubmitFeedbackResult> {
  const feedback = normalizeFeedback(input)
  const posted = hasWrittenMessage(feedback)
  const delivered = posted ? await sendSlackFeedback(feedback) : false
  await options.record?.(feedback, posted)
  return { feedback, delivered, posted }
}

/** Whether feedback carries a message someone should read, not just a vote or filler. */
export function hasWrittenMessage(feedback: Pick<NormalizedFeedback, 'message'>): boolean {
  const characters = Array.from(feedback.message?.replace(/\s+/g, '').toLowerCase() ?? '')
  return characters.length >= minMessageLength && new Set(characters).size >= minDistinctCharacters
}

export function normalizeFeedback(input: FeedbackInput): NormalizedFeedback {
  const parsed = feedbackInputSchema.safeParse(input)
  if (!parsed.success) throw new FeedbackError('Invalid feedback payload', 400)

  const data = parsed.data
  const source = data.source ?? (typeof data.helpful === 'boolean' ? 'docs' : 'mcp')
  const pageUrl = cleanUrl(data.pageUrl) ?? tempoUrlFromPath(rawPathFromUrl(data.pageUrl))
  const path = cleanPath(data.path ?? pathFromUrl(pageUrl))
  const feedback = {
    id: `fb_${Date.now().toString(36)}_${crypto.randomUUID()}`,
    source,
    sentiment: data.sentiment ?? sentimentFromHelpful(data.helpful),
    timestamp: normalizeTimestamp(data.timestamp),
    helpful: data.helpful,
    category: cleanFreeText(data.category, maxShortLength),
    message: cleanFreeText(data.message, maxMessageLength),
    pageUrl,
    path,
    toolName: cleanFreeText(data.toolName ?? data.relatedTool, maxShortLength),
    relatedResource: cleanResource(data.relatedResource),
    client: cleanFreeText(data.client, maxShortLength),
    requestId: cleanFreeText(data.requestId, maxShortLength),
  } satisfies NormalizedFeedback

  if (feedback.source === 'docs' && typeof feedback.helpful !== 'boolean')
    throw new FeedbackError('Docs feedback requires helpful', 400)
  if (feedback.source === 'docs' && !feedback.pageUrl && !feedback.path)
    throw new FeedbackError('Docs feedback requires pageUrl or path', 400)
  if (feedback.source === 'mcp' && !feedback.message && !feedback.category)
    throw new FeedbackError('MCP feedback requires message or category', 400)

  return feedback
}

export function redactSecrets(value: string): string {
  return value
    .replace(/\b0x[a-fA-F0-9]{64}\b/g, '[REDACTED_PRIVATE_KEY]')
    .replace(/\b(?:sk|pk|rk|ghp|gho|github_pat)_[A-Za-z0-9_=-]{16,}\b/g, '[REDACTED_TOKEN]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{16,}\b/gi, '$1 [REDACTED_TOKEN]')
    .replace(
      /\b(api[_-]?key|token|secret|password|private[_-]?key)\s*[:=]\s*["']?[^"'\s,;]{8,}/gi,
      '$1=[REDACTED_SECRET]',
    )
}

export class FeedbackError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'FeedbackError'
  }
}

async function sendSlackFeedback(feedback: NormalizedFeedback): Promise<boolean> {
  try {
    await Feedback.slack().submit(toVocsFeedback(feedback))
    return Boolean(process.env.SLACK_FEEDBACK_WEBHOOK)
  } catch {
    return false
  }
}

function cleanText(value: string | undefined, maxLength: number) {
  if (typeof value !== 'string') return undefined
  const cleaned = redactSecrets(stripInvisible(value).replace(/\s+/g, ' ').trim()).slice(
    0,
    maxLength,
  )
  return cleaned || undefined
}

/** Drops control, zero-width and bidi-override characters that hide or reorder text. */
function stripInvisible(value: string) {
  let out = ''
  for (const char of value) {
    const whitespace = char === '\t' || char === '\n' || char === '\r'
    if (whitespace || !invisibleCategory.test(char)) out += char
  }
  return out
}

/** Free text shown in Slack: links outside Tempo are defanged so they are not clickable. */
function cleanFreeText(value: string | undefined, maxLength: number) {
  const cleaned = cleanText(value, maxLength)
  return cleaned ? defangLinks(cleaned) : undefined
}

function cleanResource(value: string | undefined) {
  const cleaned = cleanText(value, maxUrlLength)
  if (!cleaned) return undefined
  if (/^[a-z][a-z0-9+.-]*:/i.test(cleaned) || cleaned.startsWith('//')) {
    const url = allowedUrl(cleaned)
    return url ? url.toString() : defangLinks(cleaned)
  }
  return defangLinks(cleaned)
}

export function defangLinks(value: string): string {
  return value
    .replace(schemeUrlPattern, (match) => (allowedUrl(match) ? match : defangUrl(match)))
    .replace(bareIpv4Pattern, (match) => match.replaceAll('.', '[.]'))
    .replace(bareHostPattern, (host) =>
      isTempoHost(host.toLowerCase()) ? host : host.replaceAll('.', '[.]'),
    )
}

function defangUrl(value: string) {
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)(.*)$/is.exec(value)
  if (!match) return value
  const [, scheme = '', host = '', rest = ''] = match
  const safeScheme = scheme.toLowerCase().replace(/^http/, 'hxxp').replace(/^ftp/, 'fxp')
  return `${safeScheme}[://]${host.replaceAll('.', '[.]')}${rest}`
}

export function isTempoHost(hostname: string) {
  return (
    hostname === 'tempo.com' ||
    hostname.endsWith('.tempo.com') ||
    hostname === 'tempo.xyz' ||
    hostname.endsWith('.tempo.xyz')
  )
}

function allowedUrl(value: string) {
  // Check the host as written: URL parsing accepts punctuation and non-ASCII dots in hosts,
  // such as https://evil.example,.tempo.xyz, where a chat client would link only evil.example.
  const rawHost = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i.exec(value)?.[1]
  if (rawHost === undefined || !/^[a-z0-9-]+(\.[a-z0-9-]+)*$/i.test(rawHost)) return undefined
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || !isTempoHost(url.hostname)) return undefined
    if (url.username || url.password || url.port) return undefined
    return url
  } catch {
    return undefined
  }
}

function cleanPath(value: string | undefined) {
  const cleaned = cleanText(value, 512)
  if (!cleaned) return undefined
  const path = cleaned.startsWith('/') ? cleaned : `/${cleaned}`
  return path.replace(/^\/developers(?=\/|$)/, '').replace(/^\/docs(?=\/|$)/, '') || '/'
}

function cleanUrl(value: string | undefined) {
  const cleaned = cleanText(value, maxUrlLength)
  if (!cleaned) return undefined

  const url = allowedUrl(cleaned)
  if (!url) return undefined
  url.hash = ''
  return url.toString()
}

/** The Tempo docs URL for a page path from another host, such as a preview deployment. */
function tempoUrlFromPath(pathname: string | undefined) {
  if (!pathname) return undefined
  const path = pathname.replace(/^\/+/, '/')
  const full = /^\/developers(?=\/|$)/.test(path) ? path : `/developers${path === '/' ? '/' : path}`
  return cleanUrl(new URL(full, 'https://tempo.com').toString())
}

/** The path of any http(s) URL, so feedback from preview hosts still names its page. */
function rawPathFromUrl(value: string | undefined) {
  const cleaned = cleanText(value, maxUrlLength)
  if (!cleaned) return undefined
  try {
    const url = new URL(cleaned)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    return url.pathname
  } catch {
    return undefined
  }
}

function pathFromUrl(value: string | undefined) {
  if (!value) return undefined
  try {
    return new URL(value).pathname
  } catch {
    return undefined
  }
}

function normalizeTimestamp(value: string | undefined) {
  const date = value ? new Date(value) : new Date()
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

function sentimentFromHelpful(helpful: boolean | undefined) {
  if (helpful === true) return 'positive'
  if (helpful === false) return 'negative'
  return 'neutral'
}

function toVocsFeedback(feedback: NormalizedFeedback) {
  if (feedback.source === 'docs') {
    return {
      helpful: feedback.helpful ?? feedback.sentiment === 'positive',
      category: feedback.category,
      message: feedback.message,
      pageUrl: feedback.pageUrl ?? urlFromPath(feedback.path),
      timestamp: feedback.timestamp,
    }
  }

  return {
    helpful: feedback.sentiment === 'positive',
    category: compact(['MCP feedback', feedback.toolName && `tool: ${feedback.toolName}`]).join(
      ' | ',
    ),
    message: compact([
      feedback.message,
      feedback.relatedResource && `Resource: ${feedback.relatedResource}`,
      feedback.client && `Client: ${feedback.client}`,
      feedback.requestId && `Request ID: ${feedback.requestId}`,
    ]).join('\n'),
    pageUrl: feedback.pageUrl ?? urlFromPath(feedback.path ?? feedback.relatedResource),
    timestamp: feedback.timestamp,
  }
}

function compact<T>(values: Array<T | false | undefined>): T[] {
  return values.filter(Boolean) as T[]
}

function urlFromPath(path: string | undefined) {
  if (!path) return defaultPageUrl
  if (URL.canParse(path)) return allowedUrl(path)?.toString() ?? defaultPageUrl
  try {
    const url = new URL(path.startsWith('/') ? path : `/${path}`, 'https://tempo.com/developers')
    return isTempoHost(url.hostname) ? url.toString() : defaultPageUrl
  } catch {
    return defaultPageUrl
  }
}
