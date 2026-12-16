import { describe, expect, it } from 'vitest'
import { redirectDevelopers } from '../../worker/developers'

const assets = {
  async fetch(request: Request) {
    const files = ['/docs/accounts', '/assets/md/docs/accounts.md', '/llms.txt', '/robots.txt']
    const found = files.includes(new URL(request.url).pathname)
    return new Response(null, { status: found ? 200 : 404 })
  },
}

async function locationOf(path: string, headers: Record<string, string> = {}) {
  const request = new Request(`https://developers.tempo.xyz${path}`, { headers })
  const response = await redirectDevelopers(request, assets)
  return [response.status, response.headers.get('location')]
}

describe('redirectDevelopers', () => {
  it('sends each page and its Markdown to its tempo.com/developers URL with the query', async () => {
    expect(await locationOf('/docs/accounts?ref=legacy')).toEqual([
      308,
      'https://tempo.com/developers/docs/accounts?ref=legacy',
    ])
    expect(await locationOf('/docs/accounts.md')).toEqual([
      308,
      'https://tempo.com/developers/docs/accounts.md',
    ])
    expect(await locationOf('/llms.txt')).toEqual([308, 'https://tempo.com/developers/llms.txt'])
  })

  it('sends the home page to the docs home for browsers and agents', async () => {
    expect(await locationOf('/?utm_source=x')).toEqual([
      308,
      'https://tempo.com/docs/?utm_source=x',
    ])
    expect(await locationOf('/', { 'user-agent': 'curl/8.0' })).toEqual([
      308,
      'https://tempo.com/docs/',
    ])
  })

  it('sends a path with no page to the docs home, and robots.txt to the site', async () => {
    expect(await locationOf('/docs/retired?ref=legacy')).toEqual([308, 'https://tempo.com/docs/'])
    expect(await locationOf('/robots.txt')).toEqual([308, 'https://tempo.com/robots.txt'])
  })
})
