export const TEMPO_ORIGIN = 'https://tempo.com'
export const TEMPO_DEVELOPERS_ORIGIN = `${TEMPO_ORIGIN}/developers`
export const TEMPO_ORGANIZATION_ID = `${TEMPO_ORIGIN}/#organization`
export const TEMPO_WEBSITE_ID = `${TEMPO_ORIGIN}/#website`

// The organization as tempo.com describes it (its src/lib/seo.ts), which
// shares this @id. docsStructuredDataHead keeps its own copy, because Vocs
// serializes that function; its test checks the two match.
export const TEMPO_ENTITY_DESCRIPTION =
  'Tempo is a purpose-built blockchain for stablecoin financial products, including global payments, stablecoin accounts, institutional settlement, and agentic payments.'

export const TEMPO_SAME_AS = [
  'https://x.com/tempo',
  'https://twitter.com/tempo',
  'https://github.com/tempoxyz',
  'https://www.linkedin.com/company/tempo',
  'https://www.youtube.com/@tempo',
  'https://www.crunchbase.com/organization/tempo-24b7',
  'https://www.wikidata.org/wiki/Q140472934',
]

export const TEMPO_KNOWS_ABOUT = [
  'stablecoin payments',
  'cross-border payments',
  'global payouts',
  'agentic payments',
  'machine payments',
  'enterprise settlement',
  'payment blockchains',
  'Layer 1 blockchain',
  'stablecoin infrastructure',
]

export function canonicalDevelopersUrl(path = '/') {
  const pathname = path.startsWith('/') ? path : `/${path}`
  return pathname === '/' ? `${TEMPO_DEVELOPERS_ORIGIN}/` : `${TEMPO_DEVELOPERS_ORIGIN}${pathname}`
}

export function tempoOrganizationSchema() {
  return {
    '@type': 'Corporation',
    '@id': TEMPO_ORGANIZATION_ID,
    name: 'Tempo',
    legalName: 'Tempo Labs Inc.',
    alternateName: ['Tempo Labs', 'Tempo blockchain'],
    url: TEMPO_ORIGIN,
    foundingDate: '2025',
    description: TEMPO_ENTITY_DESCRIPTION,
    disambiguatingDescription: 'Payments blockchain incubated by Stripe and Paradigm',
    logo: {
      '@type': 'ImageObject',
      '@id': `${TEMPO_ORIGIN}/#logo`,
      url: `${TEMPO_ORIGIN}/android-chrome-512x512.png`,
      contentUrl: `${TEMPO_ORIGIN}/android-chrome-512x512.png`,
      width: 512,
      height: 512,
    },
    sameAs: TEMPO_SAME_AS,
    knowsAbout: TEMPO_KNOWS_ABOUT,
    contactPoint: [
      {
        '@type': 'ContactPoint',
        contactType: 'customer support',
        email: 'support@tempo.xyz',
        url: `${TEMPO_ORIGIN}/contact/`,
        availableLanguage: 'en',
      },
      {
        '@type': 'ContactPoint',
        contactType: 'press',
        email: 'press@tempo.xyz',
        availableLanguage: 'en',
      },
      {
        '@type': 'ContactPoint',
        contactType: 'partnerships',
        email: 'partners@tempo.xyz',
        availableLanguage: 'en',
      },
    ],
  }
}

export function tempoWebsiteSchema() {
  return {
    '@type': 'WebSite',
    '@id': TEMPO_WEBSITE_ID,
    name: 'Tempo',
    url: TEMPO_ORIGIN,
    description: TEMPO_ENTITY_DESCRIPTION,
    publisher: { '@id': TEMPO_ORGANIZATION_ID },
  }
}

export function serializeJsonLd(schema: unknown) {
  return JSON.stringify(schema)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
}
