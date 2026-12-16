import { serveAsset } from './assets'

type Assets = { fetch(request: Request): Promise<Response> }

/** The docs' former host. tempo.com/docs serves its pages now. */
export const developersHost = 'developers.tempo.xyz'

/**
 * Redirects a page or file request on developers.tempo.xyz to tempo.com. The host serves the
 * same paths as tempo.com/developers, which tempo.com redirects to their pages under /docs. A
 * path with no page here goes to the docs home.
 */
export async function redirectDevelopers(request: Request, assets: Assets) {
  const url = new URL(request.url)
  const location = await (async () => {
    if (url.pathname === '/') return `https://tempo.com/docs/${url.search}`
    if (url.pathname === '/robots.txt') return 'https://tempo.com/robots.txt'
    const page = await serveAsset(
      new Request(url, { headers: request.headers, method: 'HEAD' }),
      assets,
    )
    if (page.status === 404) return 'https://tempo.com/docs/'
    return `https://tempo.com/developers${url.pathname}${url.search}`
  })()
  return Response.redirect(location, 308)
}
