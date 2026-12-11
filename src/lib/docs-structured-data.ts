type DocsFrontmatter = {
  description?: string
  title?: string
  ogImage?: string
  // The page's name in link previews and structured data, where the short
  // on-page title (such as "Documentation") doesn't say whose it is.
  ogTitle?: string
}

type DocsStructuredDataContext = {
  frontmatter?: DocsFrontmatter
}

type DocsHeadTags = {
  base: false
  canonical?: string
  link?: (
    | { rel: 'alternate'; type: 'text/markdown'; href: string; title: string }
    | { rel: 'help'; type: 'text/plain'; href: string; title: string }
  )[]
  meta: {
    ogImage?: string
    ogTitle?: string
    twitterTitle?: string
    articleModifiedTime?: false
  }
  script?: { type: 'application/ld+json'; innerHTML: string }[]
}

/**
 * Builds the docs JSON-LD head entry from Vocs' page context.
 *
 * Vocs serializes this callback for the client, so every runtime dependency must
 * remain inside the function body.
 */
export function docsStructuredDataHead(
  path: string,
  { frontmatter }: DocsStructuredDataContext,
): DocsHeadTags | undefined {
  const pagePath = path.startsWith('/') ? path : `/${path}`
  const developersUrl = 'https://tempo.com/developers'
  // Pages set a root-relative share image in frontmatter `ogImage`. Generated
  // API reference pages have no source file, so their images are listed here.
  const apiReferenceImages = [
    'activities',
    'api-keys',
    'balances',
    'billing',
    'blocks',
    'coingecko',
    'console/authentication',
    'earn',
    'exchange',
    'faucet',
    'fee-amm',
    'indexer',
    'invitations',
    'invite-links',
    'mcp',
    'members',
    'mpp',
    'organizations',
    'projects',
    'routes/deposit-addresses',
    'routes/routes',
    'routes/transfers',
    'rpc',
    'tokens',
    'usage',
    'users',
    'verified-token-requests',
    'verified-tokens',
    'webhooks',
  ]
  const apiReference = pagePath.replace(/^\/docs\/api\//, '')
  const image =
    frontmatter?.ogImage ??
    (apiReferenceImages.includes(apiReference)
      ? `/og/2026-q4/og_2026-q4_docs_api-${apiReference.replace('/', '-')}_title-f5_v03.png`
      : undefined)
  const ogTitle = frontmatter?.ogTitle?.trim() || undefined
  const ogImage = {
    ...(image ? { ogImage: image.startsWith('/') ? `${developersUrl}${image}` : image } : {}),
    ...(ogTitle ? { ogTitle, twitterTitle: ogTitle } : {}),
  }

  if (
    pagePath !== '/' &&
    pagePath !== '/get-started' &&
    !pagePath.startsWith('/get-started/') &&
    !pagePath.startsWith('/docs/')
  ) {
    return { base: false, meta: ogImage }
  }

  // The public mount has no trailing slash. Match its redirect policy and the
  // URLs used by the docs graph instead of Vocs' default baseUrl + "/".
  const canonical = pagePath === '/' ? { canonical: developersUrl } : {}
  // Advertise the existing generated text without requiring hydration or a
  // reader to discover the page-tools menu. Use the canonical public mount.
  const markdownRoute = pagePath === '/' ? '/index' : pagePath.replace(/\/$/, '')
  const link: DocsHeadTags['link'] = [
    {
      rel: 'alternate',
      type: 'text/markdown',
      href: `${developersUrl}/assets/md${markdownRoute}.md`,
      title: 'Markdown version of this page',
    },
    {
      rel: 'help',
      type: 'text/plain',
      href: `${developersUrl}/llms.txt`,
      title: 'Tempo documentation index',
    },
  ]
  const title = frontmatter?.title?.trim()
  if (!title)
    return {
      base: false,
      ...canonical,
      link,
      meta: { articleModifiedTime: false as const, ...ogImage },
    }

  const docsUrl = developersUrl
  const organizationId = 'https://tempo.com/#organization'
  const websiteId = 'https://tempo.com/#website'
  const entityDescription =
    'Tempo is a payments-first Layer 1 blockchain built for stablecoin payments, global payouts, agentic payments, and enterprise settlement.'
  const url = `${developersUrl}${pagePath === '/' ? '' : pagePath}`
  const description = frontmatter?.description?.trim()
  const breadcrumbId = `${url}#breadcrumb`
  const breadcrumbs = [
    {
      '@type': 'ListItem',
      position: 1,
      name: 'Tempo Docs',
      item: docsUrl,
    },
  ]

  if (pagePath !== '/') {
    breadcrumbs.push({
      '@type': 'ListItem',
      position: 2,
      name: title,
      item: url,
    })
  }

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Corporation',
        '@id': organizationId,
        name: 'Tempo',
        url: 'https://tempo.com',
        logo: {
          '@type': 'ImageObject',
          '@id': 'https://tempo.com/#logo',
          url: 'https://tempo.com/apple-touch-icon.png',
          contentUrl: 'https://tempo.com/apple-touch-icon.png',
          width: 180,
          height: 180,
        },
        description: entityDescription,
        sameAs: [
          'https://x.com/tempo',
          'https://twitter.com/tempo',
          'https://github.com/tempoxyz',
          'https://www.linkedin.com/company/tempo',
        ],
        knowsAbout: [
          'stablecoin payments',
          'cross-border payments',
          'global payouts',
          'agentic payments',
          'machine payments',
          'enterprise settlement',
          'payment blockchains',
          'Layer 1 blockchain',
          'stablecoin infrastructure',
        ],
      },
      {
        '@type': 'WebSite',
        '@id': websiteId,
        name: 'Tempo',
        url: 'https://tempo.com',
        description: entityDescription,
        publisher: { '@id': organizationId },
      },
      {
        '@type': ['WebPage', 'TechArticle'],
        '@id': url,
        url,
        name: ogTitle ?? title,
        headline: ogTitle ?? title,
        ...(description ? { description } : {}),
        isPartOf: { '@id': websiteId },
        about: { '@id': organizationId },
        publisher: { '@id': organizationId },
        breadcrumb: { '@id': breadcrumbId },
      },
      ...(pagePath === '/docs/api'
        ? [
            {
              '@type': 'WebAPI',
              '@id': 'https://tempo.com/developers/docs/api#webapi',
              name: 'Tempo API',
              alternateName: ['Tempo Fee Payer API', 'Tempo Routes API'],
              ...(description ? { description } : {}),
              url: 'https://api.tempo.xyz',
              documentation: url,
              provider: { '@id': organizationId },
              keywords: [
                'gas sponsorship',
                'fee payer',
                'stablecoin routes',
                'stablecoin payments API',
              ],
            },
          ]
        : []),
      {
        '@type': 'BreadcrumbList',
        '@id': breadcrumbId,
        itemListElement: breadcrumbs,
      },
    ],
  }
  const innerHTML = JSON.stringify(schema)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')

  return {
    base: false,
    ...canonical,
    link,
    meta: { articleModifiedTime: false as const, ...ogImage },
    script: [{ type: 'application/ld+json', innerHTML }],
  }
}
