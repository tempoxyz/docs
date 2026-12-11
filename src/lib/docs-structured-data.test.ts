import { describe, expect, test } from 'vitest'
import { docsStructuredDataHead } from './docs-structured-data'
import { tempoOrganizationSchema, tempoWebsiteSchema } from './tempo-entity'

function graph(path: string, frontmatter?: { description?: string; title?: string }) {
  const head = docsStructuredDataHead(path, { frontmatter })
  const json = head?.script?.[0]?.innerHTML
  if (!json) throw new Error(`Structured data is missing for ${path}`)
  return JSON.parse(json) as {
    '@graph': Record<string, unknown>[]
  }
}

function node(schema: ReturnType<typeof graph>, type: string) {
  const match = schema['@graph'].find((entry) => {
    const entryType = entry['@type']
    return entryType === type || (Array.isArray(entryType) && entryType.includes(type))
  })
  if (!match) throw new Error(`${type} schema is missing`)
  return match
}

describe('docs structured data', () => {
  test('describes the organization as the marketing pages do', () => {
    const schema = graph('/docs/guide/payments/send-a-payment', { title: 'Send a payment' })
    expect(node(schema, 'Corporation')).toEqual(tempoOrganizationSchema())
    expect(node(schema, 'WebSite')).toEqual(tempoWebsiteSchema())
  })

  test.each([
    ['/', '/index'],
    ['/get-started', '/get-started'],
    ['/docs/guide/payments/send-a-payment', '/docs/guide/payments/send-a-payment'],
    ['/docs/api/activities', '/docs/api/activities'],
  ])('advertises existing text exports for %s before hydration', (route, markdownRoute) => {
    expect(docsStructuredDataHead(route, {})?.link).toEqual([
      {
        rel: 'alternate',
        type: 'text/markdown',
        href: `https://tempo.com/developers/assets/md${markdownRoute}.md`,
        title: 'Markdown version of this page',
      },
      {
        rel: 'help',
        type: 'text/plain',
        href: 'https://tempo.com/developers/llms.txt',
        title: 'Tempo documentation index',
      },
    ])
  })

  test('names the homepage in full for link previews and structured data', () => {
    const frontmatter = { title: 'Documentation', ogTitle: 'Tempo Developer Documentation' }
    expect(docsStructuredDataHead('/', { frontmatter })?.meta).toMatchObject({
      ogTitle: 'Tempo Developer Documentation',
      twitterTitle: 'Tempo Developer Documentation',
    })
    const article = node(graph('/', frontmatter), 'TechArticle')
    expect(article).toMatchObject({
      name: 'Tempo Developer Documentation',
      headline: 'Tempo Developer Documentation',
    })
    expect(docsStructuredDataHead('/get-started', {})?.meta).not.toHaveProperty('ogTitle')
  })

  test('uses the no-slash homepage canonical in both head and structured data', () => {
    const head = docsStructuredDataHead('/', { frontmatter: { title: 'Documentation' } })
    expect(head).toMatchObject({ canonical: 'https://tempo.com/developers' })
    expect(node(graph('/', { title: 'Documentation' }), 'TechArticle').url).toBe(head?.canonical)
    expect(docsStructuredDataHead('/', {})).toMatchObject({
      canonical: 'https://tempo.com/developers',
    })
    expect(docsStructuredDataHead('/get-started', {})).not.toHaveProperty('canonical')
  })

  test('uses authored page metadata for TechArticle semantics', () => {
    const schema = graph('/docs/guide/payments/send-a-payment', {
      title: 'Send a Payment',
      description: 'Send stablecoin payments between accounts on Tempo.',
    })

    expect(node(schema, 'TechArticle')).toMatchObject({
      '@id': 'https://tempo.com/developers/docs/guide/payments/send-a-payment',
      url: 'https://tempo.com/developers/docs/guide/payments/send-a-payment',
      name: 'Send a Payment',
      headline: 'Send a Payment',
      description: 'Send stablecoin payments between accounts on Tempo.',
      breadcrumb: {
        '@id': 'https://tempo.com/developers/docs/guide/payments/send-a-payment#breadcrumb',
      },
    })
  })

  test('describes the API reference landing page as a WebAPI', () => {
    const schema = graph('/docs/api', { title: 'Tempo API', description: 'Sponsor gas.' })

    expect(node(schema, 'WebAPI')).toMatchObject({
      name: 'Tempo API',
      description: 'Sponsor gas.',
      url: 'https://api.tempo.xyz',
      documentation: 'https://tempo.com/developers/docs/api',
      provider: { '@id': 'https://tempo.com/#organization' },
    })
    expect(() => node(graph('/docs/api/balances', { title: 'Balances' }), 'WebAPI')).toThrow()
  })

  test("matches tempo.com's organization and verified profiles", () => {
    const schema = graph('/docs/api/authentication', { title: 'Authentication' })
    const description =
      'Tempo is a purpose-built blockchain for stablecoin financial products, including global payments, stablecoin accounts, institutional settlement, and agentic payments.'

    expect(node(schema, 'Corporation')).toMatchObject({
      legalName: 'Tempo Labs Inc.',
      alternateName: ['Tempo Labs', 'Tempo blockchain'],
      description,
      logo: { url: 'https://tempo.com/android-chrome-512x512.png', width: 512, height: 512 },
      sameAs: [
        'https://x.com/tempo',
        'https://twitter.com/tempo',
        'https://github.com/tempoxyz',
        'https://www.linkedin.com/company/tempo',
        'https://www.youtube.com/@tempo',
        'https://www.crunchbase.com/organization/tempo-24b7',
        'https://www.wikidata.org/wiki/Q140472934',
      ],
    })
    expect(node(schema, 'WebSite')).toMatchObject({ description })
  })

  test('uses generated titles and omits an unavailable generated description', () => {
    const article = node(
      graph('/docs/api/activities', { title: 'Activities · Tempo API' }),
      'TechArticle',
    )

    expect(article).toMatchObject({
      name: 'Activities · Tempo API',
      headline: 'Activities · Tempo API',
    })
    expect(article).not.toHaveProperty('description')
  })

  test('adds a BreadcrumbList with authored current-page names', () => {
    const breadcrumbs = node(
      graph('/docs/api/authentication', { title: 'Authentication' }),
      'BreadcrumbList',
    )

    expect(breadcrumbs.itemListElement).toEqual([
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Tempo Docs',
        item: 'https://tempo.com/developers',
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Authentication',
        item: 'https://tempo.com/developers/docs/api/authentication',
      },
    ])
  })

  test('keeps the serialized callback self-contained and escapes script content', () => {
    const revived = Function(
      `return (${docsStructuredDataHead.toString()})`,
    )() as typeof docsStructuredDataHead
    const head = revived('/docs/example', {
      frontmatter: { title: '</script><script>alert(1)</script>' },
    })

    expect(head?.script?.[0]?.innerHTML).not.toContain('</script>')
    expect(head?.script?.[0]?.innerHTML).toContain('\\u003c/script\\u003e')
  })

  test.each([
    ['/', 'Documentation'],
    ['/get-started', 'Get Started'],
    ['/get-started/stablecoins', 'Stablecoins on Tempo'],
  ])('includes %s with the canonical docs root breadcrumb', (path, title) => {
    const schema = graph(path, { title })
    expect(node(schema, 'TechArticle').url).toBe(
      `https://tempo.com/developers${path === '/' ? '' : path}`,
    )
    expect(node(schema, 'BreadcrumbList').itemListElement).toEqual(
      expect.arrayContaining([
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Tempo Docs',
          item: 'https://tempo.com/developers',
        },
      ]),
    )
  })

  test('omits the base tag on non-docs routes too', () => {
    expect(docsStructuredDataHead('/blog', {})).toEqual({ base: false, meta: {} })
    expect(docsStructuredDataHead('/get-started-extra', {})).toEqual({ base: false, meta: {} })
  })

  test('does not emit JSON-LD outside the page frontmatter context', () => {
    expect(docsStructuredDataHead('/docs/api/activities', {})).not.toHaveProperty('script')
    expect(docsStructuredDataHead('/docs/api/activities', {})).toMatchObject({
      base: false,
      meta: {
        articleModifiedTime: false,
        ogImage:
          'https://tempo.com/developers/og/2026-q4/og_2026-q4_docs_api-activities_title-f5_v03.png',
      },
    })
  })
})
