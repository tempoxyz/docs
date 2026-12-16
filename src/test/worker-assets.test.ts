import { describe, expect, it } from 'vitest'
import { serveAsset } from '../../worker/assets'

function assetsServing(files: Record<string, { body: string; type: string }>) {
  return {
    async fetch(request: Request) {
      const file = files[new URL(request.url).pathname]
      if (!file) return new Response('Not Found', { status: 404 })
      return new Response(file.body, { headers: { 'Content-Type': file.type } })
    },
  }
}

describe('serveAsset', () => {
  it('serves plain-text exports as UTF-8', async () => {
    const assets = assetsServing({
      '/llms.txt': { body: '# Tempo Docs — index', type: 'text/plain' },
      '/llms-full-accounts.txt': { body: '# Accounts', type: 'text/plain' },
    })
    for (const path of ['/llms.txt', '/llms-full-accounts.txt']) {
      const response = await serveAsset(new Request(`https://docs.test${path}`), assets)
      expect(response.status).toBe(200)
      expect(response.headers.get('Content-Type')).toBe('text/plain; charset=utf-8')
    }
  })

  it('keeps a charset the asset already declares', async () => {
    const assets = assetsServing({
      '/notes.txt': { body: 'notes', type: 'text/plain; charset=iso-8859-1' },
    })
    const response = await serveAsset(new Request('https://docs.test/notes.txt'), assets)
    expect(response.headers.get('Content-Type')).toBe('text/plain; charset=iso-8859-1')
  })

  it('leaves other content types alone', async () => {
    const assets = assetsServing({
      '/sitemap.xml': { body: '<urlset />', type: 'application/xml' },
    })
    const response = await serveAsset(new Request('https://docs.test/sitemap.xml'), assets)
    expect(response.headers.get('Content-Type')).toBe('application/xml')
  })
})
