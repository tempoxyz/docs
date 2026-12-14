import { describe, expect, it } from 'vitest'
import { finalizeSitemap, sitemapCoverage } from './sitemap'

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://tempo.com/developers/blog</loc>
  </url>
  <url>
    <loc>https://tempo.com/developers/blog/[slug]</loc>
    <lastmod>2026-07-18</lastmod>
  </url>
  <url>
    <loc>https://tempo.com/developers/docs/api</loc>
  </url>
  <url>
    <loc>https://tempo.com/developers/docs/api/authentication</loc>
  </url>
  <url>
    <loc>https://tempo.com/developers/example/[id]</loc>
  </url>
</urlset>`

describe('sitemapCoverage', () => {
  it('validates the new docs home without requiring a /docs index entry', () => {
    const current = sitemap.replace(
      '</urlset>',
      '<url><loc>https://tempo.com/developers/</loc></url></urlset>',
    )
    expect(sitemapCoverage(current, ['/', '/blog', '/docs/api']).missing).toEqual([])
  })

  it('detects missing nested getting-started and blog routes', () => {
    expect(sitemapCoverage(sitemap, ['/get-started/stablecoins', '/blog/t6']).missing).toEqual([
      'https://tempo.com/developers/get-started/stablecoins',
      'https://tempo.com/developers/blog/t6',
    ])
  })

  it('uses the API index if no blog index is available', () => {
    const apiOnly = '<urlset><url><loc>https://example.com/docs/api</loc></url></urlset>'
    expect(sitemapCoverage(apiOnly, ['/docs/api']).missing).toEqual([])
  })

  it('rejects a sitemap without a recognizable content index', () => {
    expect(() => sitemapCoverage('<urlset />', ['/'])).toThrow(
      'Could not resolve the site base URL',
    )
  })
})

describe('finalizeSitemap', () => {
  it('uses the canonical mounted homepage URL without a trailing slash', () => {
    const input = sitemap.replace(
      '</urlset>',
      '<url><loc>https://tempo.com/developers/</loc></url></urlset>',
    )
    const result = finalizeSitemap(input, [])
    expect(result).toContain('<loc>https://tempo.com/developers</loc>')
    expect(result).not.toContain('<loc>https://tempo.com/developers/</loc>')
    expect(finalizeSitemap(result, [])).toBe(result)
  })

  it('excludes redirected marketing surfaces while preserving docs URLs', () => {
    const previousSite = sitemap.replace(
      '</urlset>',
      `${[
        '',
        '/get-started',
        '/get-started/stablecoins',
        '/get-started-extra',
        '/docs',
        '/build',
        '/build/tip20-tokens',
        '/build/tempo-transactions',
        '/performance',
      ]
        .map((route) => `<url><loc>https://tempo.com/developers${route}</loc></url>`)
        .join('\n')}</urlset>`,
    )
    const result = finalizeSitemap(previousSite)

    const locations = [...result.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
    expect(locations.some((location) => location.includes('/blog'))).toBe(false)
    expect(locations).toContain('https://tempo.com/developers/docs/api')
    expect(locations).toContain('https://tempo.com/developers')
    expect(locations).toContain('https://tempo.com/developers/get-started')
    expect(locations).toContain('https://tempo.com/developers/get-started/stablecoins')
    expect(locations).not.toContain('https://tempo.com/developers/get-started-extra')
    expect(locations).not.toContain('https://tempo.com/developers/docs')
    expect(
      locations.every((location) =>
        /^https:\/\/tempo\.com\/developers(?:\/?$|\/get-started(?:\/|$)|\/docs\/)/.test(location),
      ),
    ).toBe(true)
  })

  it('removes blog indexes, previously generated posts, and route templates', () => {
    const previous = sitemap.replace(
      '</urlset>',
      '<url><loc>https://tempo.com/developers/blog/t6</loc><lastmod>2026-07-19</lastmod></url></urlset>',
    )
    const result = finalizeSitemap(previous)
    expect(result).not.toContain('/blog')
    expect(result).not.toContain('[id]')
    expect(result).toContain('/docs/api/authentication')
    expect(finalizeSitemap(result)).toBe(result)
  })

  it('adds generated OpenAPI routes in stable order', () => {
    const result = finalizeSitemap(sitemap, ['billing', 'activities', 'routes/quotes', 'billing'])

    expect(result).toContain('<loc>https://tempo.com/developers/docs/api/activities</loc>')
    expect(result).toContain('<loc>https://tempo.com/developers/docs/api/billing</loc>')
    expect(result).toContain('<loc>https://tempo.com/developers/docs/api/routes/quotes</loc>')
    expect(result.indexOf('/api/activities')).toBeLessThan(result.indexOf('/api/billing'))
    expect(result).not.toMatch(
      /<loc>https:\/\/tempo\.com\/developers\/docs\/api\/(?:activities|billing)<\/loc>\s*<lastmod>/,
    )
  })

  it('gives every URL a lastmod, keeping the dates it already has', () => {
    const dated = sitemap.replace(
      '<loc>https://tempo.com/developers/docs/api/authentication</loc>',
      '<loc>https://tempo.com/developers/docs/api/authentication</loc>\n    <lastmod>2026-11-02</lastmod>',
    )
    const result = finalizeSitemap(dated, ['activities', 'billing'], {
      lastmod: (location) => (location.endsWith('/activities') ? '2026-10-01' : '2026-12-11'),
    })

    const entries = [...result.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, entry]) => entry)
    expect(entries.length).toBeGreaterThan(0)
    expect(entries.every((entry) => /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/.test(entry))).toBe(true)
    expect(result).toContain(
      '<loc>https://tempo.com/developers/docs/api/authentication</loc>\n    <lastmod>2026-11-02</lastmod>',
    )
    expect(result).toContain(
      '<loc>https://tempo.com/developers/docs/api/activities</loc>\n    <lastmod>2026-10-01</lastmod>',
    )
    expect(result).toContain(
      '<loc>https://tempo.com/developers/docs/api/billing</loc>\n    <lastmod>2026-12-11</lastmod>',
    )
  })

  it('does not duplicate an authored OpenAPI route', () => {
    const result = finalizeSitemap(sitemap, ['authentication'])

    expect(
      result.match(/<loc>https:\/\/tempo\.com\/developers\/docs\/api\/authentication<\/loc>/g),
    ).toHaveLength(1)
  })
})
