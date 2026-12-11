/** The address Cloudflare gives requests that another Worker sends with fetch(). */
const workerEgressPrefix = '2a06:98c0:3600:'

/**
 * The rate limit key for the visitor. tempo.com/developers is served by the tempo.com Worker,
 * which fetches this one, so every proxied visitor shares that Worker's address. For those
 * requests, use the address the tempo.com edge saw: the last x-forwarded-for hop before the
 * Worker's own. Earlier hops come from the visitor and aren't trusted.
 */
export function clientKey(request: Request): string {
  const connecting = request.headers.get('cf-connecting-ip') ?? 'unknown'
  const proxied =
    request.headers.get('cf-worker') === 'tempo.com' && connecting.startsWith(workerEgressPrefix)
  if (!proxied) return connecting

  const hops = (request.headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((hop) => hop.trim())
    .filter(Boolean)
  while (hops.length > 0 && hops.at(-1) === connecting) hops.pop()
  const visitor = hops.at(-1)
  return visitor ? `tempo.com:${visitor}` : connecting
}
