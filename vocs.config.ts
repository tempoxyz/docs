import { Changelog, defineConfig } from 'vocs/config'
import { aiDocsDescription } from './src/lib/ai-docs'
import { resolveBaseUrl } from './src/lib/base-url'
import { blogMigrationRedirects } from './src/lib/blog-migration'
import { cacheChangelog } from './src/lib/changelog-cache'
import { rehypeCompactShikiStyles } from './src/lib/compact-shiki-styles'
import { deployEnvironment } from './src/lib/deploy-environment'
import { docsRetriever } from './src/lib/docs-ai-retriever'
import {
  developerSurfaceRedirects,
  docsRouteDestination,
  proxiedLegacyDocsRoutes,
} from './src/lib/docs-routing'
import { docsSections, docsUtilitySections } from './src/lib/docs-sections'
import { docsStructuredDataHead } from './src/lib/docs-structured-data'
import { createFeedbackAdapter } from './src/lib/feedback-adapter'
import { demoteMarkdownHeadings } from './src/lib/markdown-headings'
import { plainMarkdownComponents } from './src/lib/markdown-output'
import { transformMarkdownOutput } from './src/lib/markdown-output-transform'
import { renderMermaid } from './src/lib/markdown-renderers'
import { collapseRedirectChains } from './src/lib/redirect-chains'
import { annotateRoutesAvailability } from './src/lib/routes-openapi'
import { loadTempoOpenApi } from './src/lib/tempo-openapi'

// Keep the canonical origin for metadata and exported docs. The head config
// omits <base> so navigation stays on the host serving the page.
const baseUrl = resolveBaseUrl()
const openApiSpecUrl = process.env.OPENAPI_SPEC_URL ?? 'https://api.tempo.xyz/openapi.json'

const searchIndexFields = ['title', 'titles', 'subtitle', 'path', 'excerpt']
const searchBoost = { title: 5, subtitle: 3, titles: 2, path: 3, excerpt: 3 }
// Page renders, Markdown exports, and builds share one GitHub request per cache window.
const tempoChangelog = cacheChangelog(
  Changelog.github({ prereleases: true, repo: 'tempoxyz/tempo' }),
  { name: 'tempoxyz/tempo' },
)

// Release notes render as plain Markdown links, outside Waku's router, so production keeps the
// public mount that the router would otherwise add.
const releaseNoteMount = deployEnvironment() === 'production' ? '/developers' : ''

const changelog = Changelog.from({
  ...tempoChangelog,
  async fetch(options = {}) {
    const limit = options.limit ?? 50
    // The repository also publishes package-only tags. Over-fetch, then retain
    // the requested number of network releases for the public changelog. Node releases
    // are tagged vX.Y.Z until v1.16.x and tempo/vX.Y.Z from v1.17.0.
    const releases = await tempoChangelog.fetch({
      ...options,
      limit: Math.min(limit * 5, 100),
    })

    return releases
      .filter((release) => /^(?:tempo\/)?v\d+\.\d+\.\d+(?:[-+].*)?$/.test(release.version))
      .slice(0, limit)
      .map((release) => {
        // GitHub-generated release notes use HTML disclosures. Markdown output cannot retain
        // them, so preserve their content as a heading instead.
        const body = release.body
          .replace(/<details\b[^>]*>/gi, '')
          .replace(/<\/details>/gi, '')
          .replace(/<summary\b[^>]*>([\s\S]*?)<\/summary>/gi, '\n\n#### $1\n\n')
          .replace(/\]\(https:\/\/tempo\.(?:com|xyz)\/developers\//g, `](${releaseNoteMount}/`)
          .replace(
            /<https:\/\/tempo\.(?:com|xyz)\/developers(\/[^>]+)>/g,
            `[$1](${releaseNoteMount}$1)`,
          )
          .replace(
            /(?<![\w/"'(])https:\/\/tempo\.(?:com|xyz)\/developers(\/[^\s<>)\]]+)/g,
            `[$1](${releaseNoteMount}$1)`,
          )

        return {
          ...release,
          // The changelog page owns the only H1. Release titles render as H2, so shift body
          // headings down one level while preserving the release note's relative hierarchy.
          body: demoteMarkdownHeadings(
            Changelog.stripDuplicateTitle({ body, title: release.title }),
          ),
        }
      })
  },
})

function extractSearchField(document: Record<string, unknown>, fieldName: string) {
  if (fieldName === 'path') {
    return String(document.href ?? '')
      .split('#')[0]
      .replace(/^\/docs\//, '/')
      .replaceAll('/', ' ')
  }
  if (fieldName === 'excerpt') {
    return String(document.text ?? '')
      .trim()
      .split(/\s+/)
      .slice(0, 24)
      .join(' ')
  }
  return document[fieldName]
}

function boostSearchDocument(
  _documentId: unknown,
  _term: string,
  storedFields?: Record<string, unknown>,
) {
  const priority = (storedFields?.searchPriority as number | undefined) ?? 1
  const href = storedFields?.href as string | undefined
  const segments = href ? href.split('/').filter(Boolean).length : 1
  const depth = href?.startsWith('/docs/') ? Math.max(segments - 1, 1) : segments
  const docsBoost = href?.startsWith('/docs/') ? 1.5 : 1
  return priority * (1 / Math.max(depth, 1)) * docsBoost
}

// Proposed API reference grouping (IA comp). Product sections are named
// "<Product> API", chain reads sit in Data API, and the Console section follows
// the console.tempo.xyz sidebar.
const apiTagGroups = [
  { name: 'Accounts', tags: ['Balances', 'Activities', 'Transactions', 'Transfers', 'Fee payer'] },
  { name: 'Earn Platform API', tags: ['Earn'] },
  { name: 'Routes API', tags: ['Routes', 'Deposit Addresses', 'Route Transfers', 'Exchange'] },
  { name: 'Zones API', tags: ['Zones'] },
  {
    name: 'Data API',
    tags: [
      'Webhooks',
      'Tokens',
      'Verified Tokens',
      'Blocks',
      'Indexer',
      'RPC',
      'Fee AMM',
      'CoinGecko',
    ],
  },
  {
    name: 'Console',
    tags: [
      'API Keys',
      'Faucet',
      'Projects',
      'Team',
      'Billing',
      'Verified Token Requests',
      'Organization',
      'Authentication',
    ],
  },
  { name: 'MPP', tags: ['MPP'] },
]
// Single-tag sections render their operations directly under the section header,
// so those tags carry the section name as their display name.
const apiFlattenedGroups = ['Earn Platform API', 'Zones API', 'MPP']
const apiTagMerges: Record<string, string> = {
  Members: 'Team',
  Invitations: 'Team',
  'Invite Links': 'Team',
  Usage: 'Billing',
  Organizations: 'Organization',
  Users: 'Organization',
}
// Fee payer usage moves from Usage to its own Console entry.
const apiOperationTags: Record<string, string> = {
  getFeePayerUsage: 'Fee payer',
  getSponsorshipUsage: 'Fee payer',
}
const apiTags: Record<string, { displayName?: string; pagePath?: string }> = {
  Earn: { displayName: 'Earn Platform API', pagePath: 'earn' },
  Zones: { displayName: 'Zones API', pagePath: 'zones' },
  MPP: { displayName: 'MPP', pagePath: 'mpp' },
  Routes: { displayName: 'Supported routes' },
  'Deposit Addresses': { displayName: 'Deposits' },
  'Route Transfers': { displayName: 'Transfers' },
  RPC: { displayName: 'JSON-RPC', pagePath: 'rpc' },
  'Verified Tokens': { displayName: 'Verified tokens', pagePath: 'verified-tokens' },
  'API Keys': { displayName: 'API keys', pagePath: 'api-keys' },
  'Fee payer': { pagePath: 'fee-payer-usage' },
  Billing: { displayName: 'Billing and usage', pagePath: 'billing' },
  'Verified Token Requests': { displayName: 'Token requests', pagePath: 'verified-token-requests' },
  Team: { pagePath: 'team' },
  Organization: { pagePath: 'organizations' },
  Authentication: { displayName: 'Sign-in', pagePath: 'console/authentication' },
}

function regroupApiTags(spec: Record<string, unknown>) {
  const paths = (spec.paths ?? {}) as Record<
    string,
    Record<string, { tags?: string[]; operationId?: string }>
  >
  for (const ops of Object.values(paths))
    for (const op of Object.values(ops)) {
      if (!op || typeof op !== 'object' || !Array.isArray(op.tags)) continue
      const moved = op.operationId ? apiOperationTags[op.operationId] : undefined
      op.tags = moved ? [moved] : op.tags.map((tag) => apiTagMerges[tag] ?? tag)
    }
  const tags = ((spec.tags ?? []) as { name: string; [key: string]: unknown }[]).filter(
    (tag) => !apiTagMerges[tag.name],
  )
  tags.push({ name: 'Fee payer' }, { name: 'Team' }, { name: 'Organization' })
  for (const tag of tags) {
    const meta = apiTags[tag.name]
    if (meta?.displayName) tag['x-displayName'] = meta.displayName
    if (meta?.pagePath && !tag['x-pagePath']) tag['x-pagePath'] = meta.pagePath
  }
  spec.tags = tags
  spec['x-tagGroups'] = apiTagGroups
  return spec
}

export default defineConfig({
  // banner: {
  //   dismissable: false,
  //   backgroundColor: '#5B4CDB',
  //   content: 'Your announcement here. [Learn more.](https://tempo.com) →',
  //   height: '40px',
  //   textColor: 'white',
  // },
  changelog,
  checkDeadlinks: true,
  editLink: {
    link: 'https://github.com/tempoxyz/docs/edit/main/src/pages/:path',
    text: 'Suggest changes to this page',
  },
  title: 'Tempo Docs',
  titleTemplate: (path, { frontmatter, title }) => {
    const pagePath = typeof path === 'string' ? path : '/'
    const seoTitle =
      typeof frontmatter?.seoTitle === 'string' ? frontmatter.seoTitle.trim() : undefined
    if (seoTitle) return seoTitle
    if (pagePath === '/' || /^\/get-started(?:\/|$)/.test(pagePath)) return '%s ⋅ Tempo Docs'
    if (pagePath.startsWith('/docs/')) return '%s ⋅ Tempo Docs'
    if (title?.includes('Tempo')) return undefined
    return '%s ⋅ Tempo'
  },
  description: aiDocsDescription,
  renderStrategy: 'partial-static',
  feedback: createFeedbackAdapter(),
  head: docsStructuredDataHead,
  jsonLd: false,
  ai: {
    // Preview deploys skip the AI search index: they don't need it, and a bad
    // Cloudflare token would otherwise fail every PR preview build.
    retriever:
      process.env.CLOUDFLARE_API_TOKEN && deployEnvironment() !== 'preview'
        ? docsRetriever(
            // Production pages are served behind the tempo.com `/developers`
            // proxy; the default origin-relative endpoint escapes the prefix.
            deployEnvironment() === 'production'
              ? 'https://tempo.com/developers/api/search'
              : undefined,
            process.env.DOCS_DEPLOY_TARGET === 'cloudflare' ? 'int8' : undefined,
          )
        : undefined,
  },
  search: {
    index: {
      fields: searchIndexFields,
      storeFields: ['path', 'excerpt'],
      extractField: extractSearchField,
    },
    query: {
      combineWith: 'OR',
      fuzzy: 0.1,
      prefix: true,
      boost: searchBoost,
      boostDocument: boostSearchDocument,
    },
  },
  sitemap: {
    include: (path) =>
      (path === '/' || /^\/(?:get-started|docs)(?:\/|$)/.test(path)) &&
      !/^\/docs\/?$/.test(path) &&
      !path.split('/').some((segment) => /^\[.*\]$/.test(segment)),
    lastmod: (_path, { filePath, lastmod }) => (/\.mdx?$/.test(filePath) ? lastmod : false),
  },
  markdown: {
    output: {
      validation: 'fail',
      transform: transformMarkdownOutput,
      // These modules depend on browser styles/hooks. Resolve by module + export
      // without importing their React implementations during Markdown generation.
      components: ['MermaidDiagram', 'StaticMermaidDiagram'].map((name) => ({
        module: `./src/components/${name}.tsx`,
        export: name,
        render: renderMermaid,
      })),
    },
    rehypePlugins: [rehypeCompactShikiStyles],
    outputRemarkPlugins: [plainMarkdownComponents],
  },
  baseUrl: baseUrl || undefined,
  trailingSlashRedirect: false,
  // NOTE: this function is serialized to source and re-evaluated at runtime,
  // so it must stay self-contained (no references to module-scope values).
  // src/lib/og-sections.ts mirrors these maps for scripts/probe-og.ts, and
  // src/lib/og-sections.test.ts fails if the two drift.
  ogImageUrl: (path, options = {}) => {
    const urlBase = options.baseUrl?.replace(/\/$/, '') ?? ''
    const docsPath = String(path ?? '').replace(/^\/docs(?=\/|$)/, '') || '/'
    if (docsPath === '/routes/networks')
      return 'https://tempo.com/images/opengraph/tempo-opengraph.png'
    const landingPaths = ['/', '/changelog']
    if (landingPaths.includes(docsPath)) return `${urlBase}/og-docs.png?v=4`

    const sectionMap: Record<string, string> = {
      accounts: 'ACCOUNTS',
      agents: 'MACHINE PAYMENTS',
      api: 'API',
      build: 'BUILD',
      cli: 'CLI',
      'developer-tools': 'DEVELOPER TOOLS',
      development: 'TEMPO EVM',
      earn: 'EARN PLATFORM',
      ecosystem: 'ECOSYSTEM',
      'get-started': 'GET STARTED',
      guide: 'BUILD',
      network: 'NETWORK',
      partners: 'PARTNERS',
      payments: 'PAYMENTS',
      performance: 'PERFORMANCE',
      protocol: 'PROTOCOL',
      quickstart: 'INTEGRATE',
      routes: 'ROUTES',
      sdk: 'SDKs',
      server: 'SERVER',
      tools: 'APIS & SDKS',
      wallet: 'WALLET',
      zones: 'ZONES',
    }

    const subsectionMap: Record<string, string> = {
      blockspace: 'BLOCKSPACE',
      console: 'CONSOLE',
      exchange: 'DEX',
      fees: 'FEES',
      foundry: 'FOUNDRY',
      go: 'GO',
      issuance: 'ISSUANCE',
      'machine-payments': 'MACHINE PAY',
      node: 'NODE',
      payments: 'PAYMENTS',
      'private-zones': 'ZONES',
      python: 'PYTHON',
      rpc: 'RPC',
      rust: 'RUST',
      'stablecoin-dex': 'EXCHANGE',
      'tempo-transaction': 'TRANSACTIONS',
      tip20: 'TIP-20',
      tip403: 'TIP-403',
      tips: 'TIPS',
      transactions: 'TRANSACTIONS',
      typescript: 'TYPESCRIPT',
      upgrades: 'UPGRADES',
      zones: 'ZONES',
    }

    const segments = docsPath.split('/').filter(Boolean)
    const firstSeg = segments[0] || ''
    const secondSeg = segments[1] || ''
    const section = sectionMap[firstSeg] || firstSeg.toUpperCase().replace(/-/g, ' ')
    const subsection =
      segments.length >= 3 && subsectionMap[secondSeg]
        ? subsectionMap[secondSeg]
        : segments.length >= 3
          ? secondSeg.toUpperCase().replace(/-/g, ' ')
          : ''

    const extra = new URLSearchParams({
      section,
      ...(subsection ? { subsection } : {}),
      v: '4',
    }).toString()

    return `${urlBase}/api/og?title=%title&${extra}`
  },
  openapi: [
    {
      path: '/docs/api',
      spec: async () =>
        regroupApiTags(annotateRoutesAvailability(await loadTempoOpenApi(openApiSpecUrl))),
      sidebar: {
        backLink: false,
        collapsed: true,
        introduction: false,
        // Console-internal groups stay in the agent exports but out of the sidebar.
        hide: ['MCP', 'Apps', 'Routes Access Requests', 'Zone Delegations'],
        // Each guide sits inside the endpoint group it explains.
        groupItems: {
          'JSON-RPC': [{ text: 'Guide', link: '/docs/api/json-rpc' }],
          Indexer: [{ text: 'Guide', link: '/docs/api/indexer-api' }],
          'API keys': [{ text: 'Guide', link: '/docs/api/console/api-keys' }],
          Projects: [{ text: 'Guide', link: '/docs/api/console/projects-and-environments' }],
          Team: [{ text: 'Guide', link: '/docs/api/console/team' }],
          'Billing and usage': [{ text: 'Guide', link: '/docs/api/console/usage-and-billing' }],
        },
        tagGroupItems: {
          Accounts: [
            { text: 'Transactions and transfers', link: '/docs/api/transactions-and-transfers' },
          ],
          'Routes API': [{ text: 'Overview', link: '/docs/api/routes' }],
          Console: [{ text: 'About Tempo Console', link: '/docs/api/console' }],
        },
        flatten: apiFlattenedGroups,
        intro: [
          {
            text: 'API reference',
            collapsed: false,
            items: [
              { text: 'Overview', link: '/docs/api' },
              { text: 'Sponsor fees', link: '/docs/api/fee-payer' },
              { text: 'Set up Routes', link: '/docs/routes/api-setup' },
              { text: 'Authentication', link: '/docs/api/authentication' },
              {
                text: 'Conventions',
                collapsed: true,
                items: [
                  { text: 'Overview', link: '/docs/api/conventions' },
                  { text: 'Pagination', link: '/docs/api/pagination' },
                  { text: 'Errors', link: '/docs/api/errors' },
                  { text: 'Rate limits', link: '/docs/api/rate-limits' },
                  { text: 'Versioning policy', link: '/docs/api/versioning-policy' },
                ],
              },
              { text: 'MCP server', link: '/docs/api/mcp' },
              { text: 'All endpoints', link: '/docs/api/reference' },
              { text: 'FAQ', link: '/docs/api/faq' },
            ],
          },
        ],
        tagGroupsCollapsed: true,
      },
    },
  ],
  logoUrl: {
    light:
      'data:image/svg+xml,%3Csvg%20width%3D%22184%22%20height%3D%2241%22%20viewBox%3D%220%200%20184%2041%22%20fill%3D%22none%22%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%3E%0A%3Cpath%20d%3D%22M13.6424%2040.3635H2.80251L12.8492%209.60026H0L2.80251%200.58344H38.6006L35.7981%209.60026H23.6362L13.6424%2040.3635Z%22%20fill%3D%22black%22/%3E%0A%3Cpath%20d%3D%22M53.9809%2040.3635H28.2824L41.1846%200.58344H66.7773L64.3449%208.16818H49.4863L46.7896%2016.7076H61.1723L58.7399%2024.1863H44.3043L41.6076%2032.7788H56.3604L53.9809%2040.3635Z%22%20fill%3D%22black%22/%3E%0A%3Cpath%20d%3D%22M65.6123%2040.3635H56.9933L69.9483%200.58344H84.331L83.8551%2022.0647L97.8676%200.58344H113.625L100.723%2040.3635H89.936L98.5021%2013.6313H98.3435L80.7353%2040.3635H74.3371L74.6015%2013.3131H74.4957L65.6123%2040.3635Z%22%20fill%3D%22black%22/%3E%0A%3Cpath%20d%3D%22M125.758%207.95602L121.581%2020.7917H122.744C125.388%2020.7917%20127.592%2020.1729%20129.354%2018.9353C131.117%2017.6624%20132.262%2015.859%20132.791%2013.5252C133.249%2011.5097%20133.003%2010.0776%20132.051%209.22898C131.099%208.38034%20129.513%207.95602%20127.292%207.95602H125.758ZM115.289%2040.3635H104.449L117.351%200.58344H130.517C133.549%200.58344%20136.158%201.07848%20138.343%202.06856C140.564%203.02328%20142.186%204.40233%20143.208%206.20569C144.266%207.97369%20144.618%2010.0423%20144.266%2012.4114C143.807%2015.5231%20142.609%2018.2635%20140.67%2020.6326C138.731%2023.0017%20136.211%2024.8405%20133.108%2026.1488C130.042%2027.4217%20126.604%2028.0582%20122.797%2028.0582H119.255L115.289%2040.3635Z%22%20fill%3D%22black%22/%3E%0A%3Cpath%20d%3D%22M170.103%2037.8176C166.507%2039.9392%20162.682%2041%20158.628%2041H158.523C154.927%2041%20151.895%2040.2044%20149.428%2038.6132C146.995%2036.9866%20145.25%2034.7943%20144.193%2032.0362C143.171%2029.2781%20142.924%2026.2549%20143.453%2022.9664C144.122%2018.8292%20145.656%2015.0103%20148.053%2011.5097C150.45%208.00906%20153.446%205.21561%20157.042%203.12937C160.638%201.04312%20164.48%200%20168.569%200H168.675C172.412%200%20175.496%200.795602%20177.929%202.38681C180.396%203.97801%20182.106%206.15265%20183.058%208.91074C184.045%2011.6335%20184.256%2014.6921%20183.692%2018.0867C183.023%2022.0824%20181.489%2025.8482%20179.092%2029.3842C176.695%2032.8849%20173.699%2035.696%20170.103%2037.8176ZM155.138%2030.9754C156.09%2032.7788%20157.747%2033.6805%20160.109%2033.6805H160.215C162.154%2033.6805%20163.951%2032.9556%20165.608%2031.5058C167.3%2030.0207%20168.728%2028.0405%20169.891%2025.5653C171.09%2023.0901%20171.971%2020.332%20172.535%2017.2911C173.064%2014.3208%20172.852%2011.934%20171.901%2010.1307C170.949%208.29194%20169.31%207.37257%20166.983%207.37257H166.877C165.079%207.37257%20163.335%208.11514%20161.642%209.60026C159.986%2011.0854%20158.54%2013.0832%20157.306%2015.5938C156.073%2018.1044%20155.174%2020.8271%20154.61%2023.762C154.046%2026.7322%20154.222%2029.1367%20155.138%2030.9754Z%22%20fill%3D%22black%22/%3E%0A%3C/svg%3E',
    dark: 'data:image/svg+xml,%3Csvg%20width%3D%22184%22%20height%3D%2241%22%20viewBox%3D%220%200%20184%2041%22%20fill%3D%22none%22%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%3E%0A%3Cpath%20d%3D%22M13.6424%2040.3635H2.80251L12.8492%209.60026H0L2.80251%200.58344H38.6006L35.7981%209.60026H23.6362L13.6424%2040.3635Z%22%20fill%3D%22white%22/%3E%0A%3Cpath%20d%3D%22M53.9809%2040.3635H28.2824L41.1846%200.58344H66.7773L64.3449%208.16818H49.4863L46.7896%2016.7076H61.1723L58.7399%2024.1863H44.3043L41.6076%2032.7788H56.3604L53.9809%2040.3635Z%22%20fill%3D%22white%22/%3E%0A%3Cpath%20d%3D%22M65.6123%2040.3635H56.9933L69.9483%200.58344H84.331L83.8551%2022.0647L97.8676%200.58344H113.625L100.723%2040.3635H89.936L98.5021%2013.6313H98.3435L80.7353%2040.3635H74.3371L74.6015%2013.3131H74.4957L65.6123%2040.3635Z%22%20fill%3D%22white%22/%3E%0A%3Cpath%20d%3D%22M125.758%207.95602L121.581%2020.7917H122.744C125.388%2020.7917%20127.592%2020.1729%20129.354%2018.9353C131.117%2017.6624%20132.262%2015.859%20132.791%2013.5252C133.249%2011.5097%20133.003%2010.0776%20132.051%209.22898C131.099%208.38034%20129.513%207.95602%20127.292%207.95602H125.758ZM115.289%2040.3635H104.449L117.351%200.58344H130.517C133.549%200.58344%20136.158%201.07848%20138.343%202.06856C140.564%203.02328%20142.186%204.40233%20143.208%206.20569C144.266%207.97369%20144.618%2010.0423%20144.266%2012.4114C143.807%2015.5231%20142.609%2018.2635%20140.67%2020.6326C138.731%2023.0017%20136.211%2024.8405%20133.108%2026.1488C130.042%2027.4217%20126.604%2028.0582%20122.797%2028.0582H119.255L115.289%2040.3635Z%22%20fill%3D%22white%22/%3E%0A%3Cpath%20d%3D%22M170.103%2037.8176C166.507%2039.9392%20162.682%2041%20158.628%2041H158.523C154.927%2041%20151.895%2040.2044%20149.428%2038.6132C146.995%2036.9866%20145.25%2034.7943%20144.193%2032.0362C143.171%2029.2781%20142.924%2026.2549%20143.453%2022.9664C144.122%2018.8292%20145.656%2015.0103%20148.053%2011.5097C150.45%208.00906%20153.446%205.21561%20157.042%203.12937C160.638%201.04312%20164.48%200%20168.569%200H168.675C172.412%200%20175.496%200.795602%20177.929%202.38681C180.396%203.97801%20182.106%206.15265%20183.058%208.91074C184.045%2011.6335%20184.256%2014.6921%20183.692%2018.0867C183.023%2022.0824%20181.489%2025.8482%20179.092%2029.3842C176.695%2032.8849%20173.699%2035.696%20170.103%2037.8176ZM155.138%2030.9754C156.09%2032.7788%20157.747%2033.6805%20160.109%2033.6805H160.215C162.154%2033.6805%20163.951%2032.9556%20165.608%2031.5058C167.3%2030.0207%20168.728%2028.0405%20169.891%2025.5653C171.09%2023.0901%20171.971%2020.332%20172.535%2017.2911C173.064%2014.3208%20172.852%2011.934%20171.901%2010.1307C170.949%208.29194%20169.31%207.37257%20166.983%207.37257H166.877C165.079%207.37257%20163.335%208.11514%20161.642%209.60026C159.986%2011.0854%20158.54%2013.0832%20157.306%2015.5938C156.073%2018.1044%20155.174%2020.8271%20154.61%2023.762C154.046%2026.7322%20154.222%2029.1367%20155.138%2030.9754Z%22%20fill%3D%22white%22/%3E%0A%3C/svg%3E',
  },
  iconUrl: {
    light: '/icon-light.png',
    dark: '/icon-dark.png',
  },
  rootDir: '.',
  socials: [
    {
      icon: 'github',
      link: 'https://github.com/tempoxyz',
    },
    {
      icon: 'x',
      link: 'https://twitter.com/tempo',
    },
  ],
  sidebar: (() => {
    const getStartedSidebar = [
      {
        text: 'Get Started',
        items: [
          { text: 'Start building', link: '/get-started' },
          { text: 'Quickstart', link: '/get-started/quickstart' },
          { text: 'Testnet faucet', link: '/docs/quickstart/faucet' },
          { text: 'Build with AI', link: '/docs/guide/using-tempo-with-ai' },
          { text: 'Stablecoins on Tempo', link: '/get-started/stablecoins' },
          { text: 'Use cases', link: '/get-started/use-cases' },
        ],
      },
      {
        text: 'Tempo CLI',
        items: [
          { text: 'Overview', link: '/docs/cli' },
          { text: 'API', link: '/docs/cli/api' },
          {
            text: 'Wallet',
            collapsed: true,
            items: [
              { text: 'Overview', link: '/docs/cli/wallet' },
              { text: 'Recipes', link: '/docs/wallet/recipes' },
            ],
          },
          { text: 'Request', link: '/docs/cli/request' },
          { text: 'Download', link: '/docs/cli/download' },
          { text: 'Node', link: '/docs/cli/node' },
        ],
      },
      {
        text: 'Tempo SDK',
        items: [
          { text: 'Overview', link: '/docs/sdk' },
          {
            text: 'TypeScript',
            collapsed: true,
            items: [
              { text: 'Overview', link: '/docs/sdk/typescript' },
              { text: 'Tempo API client', link: '/docs/sdk/typescript/api-client' },
              { text: 'Local testing with Prool', link: '/docs/sdk/typescript/prool/setup' },
              { text: 'Viem reference', link: 'https://viem.sh/tempo' },
              { text: 'Wagmi reference', link: 'https://wagmi.sh/tempo' },
            ],
          },
          { text: 'Rust', link: '/docs/sdk/rust' },
          { text: 'Go', link: '/docs/sdk/go' },
          { text: 'Python', link: '/docs/sdk/python' },
          {
            text: 'Foundry',
            collapsed: true,
            items: [
              { text: 'Overview', link: '/docs/sdk/foundry' },
              { text: 'Use MPP with Foundry', link: '/docs/sdk/foundry/mpp' },
              { text: 'Signature verification', link: '/docs/sdk/foundry/signature-verifier' },
            ],
          },
        ],
      },
      {
        text: 'Resources',
        items: [
          {
            text: 'Guides',
            collapsed: true,
            items: [
              { text: 'All guides', link: '/docs/resources/guides' },
              {
                text: 'Use Tempo',
                collapsed: true,
                items: [
                  {
                    text: 'Get stablecoins on Tempo',
                    link: '/docs/resources/guides/get-stablecoins-on-tempo',
                  },
                  {
                    text: 'Add Tempo to MetaMask',
                    link: '/docs/resources/guides/add-tempo-to-metamask',
                  },
                  {
                    text: 'Connect Tempo Wallet',
                    link: '/docs/resources/guides/connect-tempo-wallet-to-an-app',
                  },
                  {
                    text: 'Set an agent spending limit',
                    link: '/docs/resources/guides/set-an-agent-spending-limit',
                  },
                  {
                    text: 'Pay fees in stablecoins',
                    link: '/docs/resources/guides/pay-network-fees-in-stablecoins',
                  },
                  {
                    text: 'Move funds off Tempo',
                    link: '/docs/resources/guides/move-funds-off-tempo',
                  },
                ],
              },
              {
                text: 'Payment infrastructure',
                collapsed: true,
                items: [
                  {
                    text: 'Blockchain payment flows',
                    link: '/docs/resources/guides/blockchain-payments',
                  },
                  {
                    text: 'Plan a payment stack',
                    link: '/docs/resources/guides/stablecoin-payment-infrastructure-enterprise-scale',
                  },
                  {
                    text: 'Stablecoin settlement',
                    link: '/docs/resources/guides/stablecoin-settlement',
                  },
                  { text: 'Estimate payment fees', link: '/docs/resources/guides/stablecoin-fees' },
                ],
              },
              {
                text: 'Payment workflows',
                collapsed: true,
                items: [
                  {
                    text: 'Accept stablecoin payments',
                    link: '/docs/resources/guides/how-to-accept-stablecoin-payments',
                  },
                  { text: 'Create payment links', link: '/docs/resources/guides/payment-links' },
                  { text: 'Handle refunds', link: '/docs/resources/guides/refunds' },
                  {
                    text: 'Reconcile payments',
                    link: '/docs/resources/guides/payment-reconciliation',
                  },
                  { text: 'Plan batch payments', link: '/docs/resources/guides/batch-payments' },
                  { text: 'Global payouts', link: '/docs/resources/guides/global-payouts' },
                  {
                    text: 'Global payroll',
                    link: '/docs/resources/guides/stablecoin-payroll-for-global-teams',
                  },
                  {
                    text: 'Latin America payment routes',
                    link: '/docs/resources/guides/cross-border-payments-latin-america',
                  },
                  { text: 'Remittance operations', link: '/docs/resources/guides/remittances' },
                  {
                    text: 'Recurring payments',
                    link: '/docs/resources/guides/subscriptions-on-tempo',
                  },
                ],
              },
              {
                text: 'Liquidity and issuance',
                collapsed: true,
                items: [
                  { text: 'Corporate treasury', link: '/docs/resources/guides/corporate-treasury' },
                  { text: 'The GENIUS Act', link: '/docs/resources/guides/genius-act' },
                ],
              },
              {
                text: 'Machine payment models',
                collapsed: true,
                items: [
                  {
                    text: 'HTTP 402 payment flows',
                    link: '/docs/resources/guides/402-payment-required',
                  },
                  {
                    text: 'Microtransactions and sessions',
                    link: '/docs/resources/guides/microtransactions',
                  },
                ],
              },
              {
                text: 'Wallets and funding',
                collapsed: true,
                items: [
                  {
                    text: 'Choose embedded wallets',
                    link: '/docs/resources/guides/embedded-wallets',
                  },
                  {
                    text: 'Choose funding and payouts',
                    link: '/docs/resources/guides/funding-and-payouts',
                  },
                ],
              },
              {
                text: 'Compliance and security',
                collapsed: true,
                items: [
                  {
                    text: 'Screen blockchain payments',
                    link: '/docs/resources/guides/payment-screening',
                  },
                  {
                    text: 'Design payment controls',
                    link: '/docs/resources/guides/compliance-controls',
                  },
                ],
              },
            ],
          },
        ],
      },
    ]
    const accountsSidebar = [
      {
        text: 'Getting Started',
        items: [
          { text: 'Introduction', link: '/docs/accounts' },
          { text: 'How It Works', link: '/docs/accounts/how-it-works' },
          { text: 'Use Cases', link: '/docs/accounts/use-cases' },
          { text: 'Security', link: '/docs/accounts/security' },
          { text: 'Create an Account', link: '/docs/accounts/create' },
          { text: 'Add Funds', link: '/docs/accounts/fund' },
        ],
      },
      {
        text: 'Features',
        items: [
          {
            text: 'Signing Methods',
            link: '/docs/accounts/authentication',
            collapsed: true,
            items: [
              { text: 'Passkeys', link: '/docs/accounts/authentication/passkeys' },
              { text: 'Device Keys', link: '/docs/accounts/authentication/device-keys' },
              { text: 'Private Keys', link: '/docs/accounts/authentication/private-keys' },
            ],
          },
          {
            text: 'Account Policies',
            link: '/docs/accounts/policies',
            collapsed: true,
            items: [
              { text: 'Signing Thresholds', link: '/docs/accounts/policies/signing-thresholds' },
              { text: 'Receive Policies', link: '/docs/accounts/policies/receive-policies' },
            ],
          },
          {
            text: 'Access Keys',
            link: '/docs/accounts/access-keys',
            collapsed: true,
            items: [
              { text: 'Spending Limits', link: '/docs/accounts/access-keys/spending-limits' },
              { text: 'Scopes', link: '/docs/accounts/access-keys/scopes' },
              { text: 'Expiry', link: '/docs/accounts/access-keys/expiry' },
              { text: 'Revocation', link: '/docs/accounts/access-keys/revocation' },
            ],
          },
          {
            text: 'Account Configuration',
            link: '/docs/accounts/account-configuration',
            collapsed: true,
            items: [
              {
                text: 'Configuration Updates',
                link: '/docs/accounts/account-configuration/configuration-updates',
              },
              {
                text: 'Account Upgrade',
                link: '/docs/accounts/account-configuration/account-upgrade',
              },
            ],
          },
          {
            text: 'Fee Management',
            link: '/docs/accounts/fees',
            collapsed: true,
            items: [
              { text: 'Fee Tokens', link: '/docs/accounts/fees/fee-tokens' },
              { text: 'Fee Sponsorship', link: '/docs/accounts/fees/fee-sponsorship' },
            ],
          },
          { text: 'Virtual Addresses', link: '/docs/accounts/virtual-addresses' },
        ],
      },
      {
        text: 'Build',
        items: [
          {
            text: 'Apps',
            link: '/docs/accounts/apps',
            collapsed: true,
            items: [
              {
                text: 'Set Up a Self-Custodial Wallet With a Provider',
                link: '/docs/accounts/apps/self-custodial-wallets',
              },
              { text: "Recover a User's Account", link: '/docs/accounts/apps/recover-an-account' },
            ],
          },
          {
            text: 'Automations',
            link: '/docs/accounts/automations',
            collapsed: true,
            items: [
              {
                text: 'Pay Out From a Backend',
                link: '/docs/accounts/automations/pay-out-from-a-backend',
              },
              {
                text: "Pay From a User's Embedded Wallet",
                link: '/docs/accounts/automations/pay-from-an-embedded-wallet',
              },
              {
                text: 'Give an Agent a Wallet',
                link: '/docs/accounts/automations/give-an-agent-a-wallet',
              },
            ],
          },
          {
            text: 'Custodians',
            link: '/docs/accounts/custodians',
            collapsed: true,
            items: [
              {
                text: 'Hold Customer Funds in an Omnibus Account',
                link: '/docs/accounts/custodians/omnibus-accounts',
              },
              {
                text: 'Set Up a Team Multisig',
                link: '/docs/accounts/custodians/team-multisig',
              },
            ],
          },
          {
            text: 'Wallets',
            link: '/docs/accounts/wallets',
            collapsed: true,
            items: [
              {
                text: 'Add Tempo to Your Wallet',
                link: '/docs/accounts/wallets/add-tempo-to-your-wallet',
              },
            ],
          },
        ],
      },
    ]
    const machinePaymentsSidebar = [
      {
        text: 'Machine Payments',
        items: [
          { text: 'Introduction', link: '/docs/agents' },
          { text: 'Pay for an API', link: '/docs/guide/machine-payments/client' },
          { text: 'Accept API payments', link: '/docs/guide/machine-payments/server' },
          { text: 'Tempo x402 facilitator', link: '/docs/guide/machine-payments/x402-facilitator' },
          { text: 'Pay with the CLI', link: '/docs/guide/machine-payments/agent' },
          { text: 'Find services', link: '/docs/guide/machine-payments/discover-services' },
          { text: 'Use Mercator', link: '/docs/guide/mercator' },
        ],
      },
      {
        text: 'Payment flows',
        items: [
          { text: 'How MPP works', link: '/docs/guide/machine-payments' },
          { text: 'One-time payments', link: '/docs/guide/machine-payments/one-time-payments' },
          { text: 'Payment sessions', link: '/docs/guide/machine-payments/pay-as-you-go' },
          { text: 'Streamed payments', link: '/docs/guide/machine-payments/streamed-payments' },
        ],
      },
    ]
    const earnSidebar = [
      {
        text: 'Earn Platform',
        items: [
          { text: 'Introduction', link: '/docs/earn' },
          { text: 'Try a deposit', link: '/docs/earn/test' },
          { text: 'How it works', link: '/docs/earn/how-it-works' },
        ],
      },
      {
        text: 'For platforms',
        items: [
          { text: 'Set up the Earn Platform', link: '/docs/earn/setup' },
          { text: 'Choose a vault', link: '/docs/earn/vaults' },
          { text: 'Deposit', link: '/docs/earn/integrate' },
          { text: 'Balances and earnings', link: '/docs/earn/balances' },
          { text: 'Withdraw', link: '/docs/earn/withdraw' },
          { text: 'Fees and revenue share', link: '/docs/earn/fees' },
          { text: 'Private positions', link: '/docs/earn/private' },
        ],
      },
      {
        text: 'For partners',
        items: [
          { text: 'Partner overview', link: '/docs/earn/providers' },
          { text: 'Deploy a vault', link: '/docs/earn/deploy' },
        ],
      },
      {
        text: 'Examples',
        items: [
          { text: 'Viem example', link: '/docs/earn/example' },
          { text: 'CLI example', link: '/docs/earn/examples/cli' },
        ],
      },
    ]
    const routesSidebar = [
      {
        text: 'Routes',
        items: [
          { text: 'Introduction', link: '/docs/routes' },
          { text: 'Try a route', link: '/docs/routes/test' },
          { text: 'Set up Routes', link: '/docs/routes/api-setup' },
          { text: 'Supported routes', link: '/docs/routes/networks' },
          { text: 'Quotes and fees', link: '/docs/routes/quotes' },
          { text: 'Accept deposits', link: '/docs/routes/deposits' },
          { text: 'Make a transfer', link: '/docs/routes/transfers' },
          { text: 'Track delivery', link: '/docs/routes/delivery' },
        ],
      },
      {
        text: 'FX',
        items: [{ text: 'Swap currencies', link: '/docs/routes/fx' }],
      },
      {
        text: 'cURL examples',
        items: [
          { text: 'Deposit address example', link: '/docs/routes/examples/deposits' },
          { text: 'Transfer example', link: '/docs/routes/examples/transfers' },
          { text: 'FX swap example', link: '/docs/routes/examples/fx' },
        ],
      },
    ]
    const zonesSidebar = [
      {
        text: 'Getting Started',
        items: [
          { text: 'Introduction', link: '/docs/zones' },
          { text: 'Privacy', link: '/docs/zones/privacy' },
          {
            text: 'Testnet Sandbox',
            link: '/docs/guide/private-zones',
            collapsed: true,
            items: [
              {
                text: 'Connect to the Sandbox',
                link: '/docs/guide/private-zones/connect-to-a-zone',
              },
              { text: 'Deposit OUSD', link: '/docs/guide/private-zones/deposit-to-a-zone' },
              {
                text: 'Send Within a Zone',
                link: '/docs/guide/private-zones/send-tokens-within-a-zone',
              },
              {
                text: 'Send Across Zones',
                link: '/docs/guide/private-zones/send-tokens-across-zones',
              },
              { text: 'Swap Across Zones', link: '/docs/guide/private-zones/swap-across-zones' },
              { text: 'Withdraw OUSD', link: '/docs/guide/private-zones/withdraw-from-a-zone' },
            ],
          },
        ],
      },
      {
        text: 'Build',
        items: [
          { text: 'Connect to a Zone', link: '/docs/zones/connect' },
          { text: 'Client Setup', link: '/docs/zones/examples' },
          { text: 'Deposit Into a Zone', link: '/docs/zones/deposit' },
          { text: 'Balances and Activity', link: '/docs/zones/balances' },
          { text: 'Withdraw From a Zone', link: '/docs/zones/withdraw' },
        ],
      },
      {
        text: 'Technical Reference',
        collapsed: true,
        items: [
          { text: 'How Zones Work', link: '/docs/protocol/zones' },
          { text: 'Architecture', link: '/docs/protocol/zones/architecture' },
          { text: 'Accounts and Privacy', link: '/docs/protocol/zones/accounts' },
          { text: 'Bridging', link: '/docs/protocol/zones/bridging' },
          { text: 'RPC Reference', link: '/docs/protocol/zones/rpc' },
          { text: 'Execution and Gas', link: '/docs/protocol/zones/execution' },
          { text: 'Proving and Settlement', link: '/docs/protocol/zones/proving' },
        ],
      },
    ]
    const ecosystemSidebar = [
      {
        text: 'Ecosystem',
        items: [
          { text: 'All partners', link: '/docs/partners' },
          {
            text: 'Stablecoins',
            collapsed: false,
            items: [
              { text: 'Overview', link: '/docs/partners/stablecoins' },
              { text: 'OUSD on Tempo', link: '/docs/guide/ousd' },
            ],
          },
          { text: 'RWAs', link: '/docs/partners/rwas' },
          { text: 'Wallets', link: '/docs/partners/wallets' },
          { text: 'Smart accounts', link: '/docs/partners/smart-accounts' },
          { text: 'Exchanges', link: '/docs/partners/exchanges' },
          { text: 'Bridges', link: '/docs/partners/bridges' },
          { text: 'Payments & ramps', link: '/docs/partners/payments-and-ramps' },
          { text: 'Cards', link: '/docs/partners/cards' },
          { text: 'Partner with Tempo', link: '/docs/partners/join' },
        ],
      },
      {
        text: 'Infrastructure',
        items: [
          { text: 'RPC & nodes', link: '/docs/partners/rpc-and-nodes' },
          { text: 'Data & oracles', link: '/docs/partners/data-and-oracles' },
          { text: 'Explorers & debugging', link: '/docs/partners/explorers-and-debugging' },
          { text: 'Security & compliance', link: '/docs/partners/security-and-compliance' },
        ],
      },
    ]
    const nodeSidebar = {
      text: 'Run a node',
      collapsed: true,
      items: [
        {
          text: 'Overview',
          link: '/docs/guide/node',
        },
        {
          text: 'System requirements',
          link: '/docs/guide/node/system-requirements',
        },
        {
          text: 'Installation',
          link: '/docs/guide/node/installation',
        },
        {
          text: 'Run RPC and standby nodes',
          link: '/docs/guide/node/rpc',
        },
        {
          text: 'Consensus, DKG, and network identity',
          link: '/docs/guide/node/consensus-and-dkg',
        },
        {
          text: 'Run a validator',
          items: [
            {
              text: 'Overview',
              link: '/docs/guide/node/validator',
            },
            {
              text: 'Validator onboarding',
              link: '/docs/guide/node/validator-setup',
            },
            {
              text: 'Validator network topology',
              link: '/docs/guide/node/validator-topology',
            },
            {
              text: 'Checking validator status',
              link: '/docs/guide/node/validator-status',
            },
            {
              text: 'Controlling validator lifecycle',
              link: '/docs/guide/node/validator-lifecycle',
            },
            {
              text: 'Managing validator keys',
              link: '/docs/guide/node/validator-keys',
            },
            {
              text: 'Validator rotation',
              link: '/docs/guide/node/validator-rotation',
            },
            {
              text: 'Validator failover',
              link: '/docs/guide/node/validator-failover',
            },
            {
              text: 'Monitoring a validator',
              link: '/docs/guide/node/validator-monitoring',
            },
            {
              text: 'Troubleshooting and FAQ',
              link: '/docs/guide/node/validator-troubleshooting',
            },
          ],
        },
        {
          text: 'Node security',
          link: '/docs/guide/node/security',
        },
        {
          text: 'Upgrade a node',
          link: '/docs/guide/node/upgrade-cadence',
        },
      ],
    }
    const changelogSidebar = [
      { text: '← Back to Tempo EVM', link: '/docs/development' },
      {
        text: 'Changelog',
        items: [
          { text: 'Overview', link: '/docs/protocol/upgrades' },
          {
            text: 'Network upgrades',
            collapsed: false,
            items: [
              {
                text: 'T15',
                badge: { text: 'Planned', variant: 'note' as const },
                link: '/docs/protocol/upgrades/t15',
              },
              {
                text: 'T14',
                badge: { text: 'Mainnet', variant: 'info' as const },
                link: '/docs/protocol/upgrades/t14',
              },
              {
                text: 'T13',
                link: '/docs/protocol/upgrades/t13',
              },
              {
                text: 'T12',
                link: '/docs/protocol/upgrades/t12',
              },
              {
                text: 'T11',
                link: '/docs/protocol/upgrades/t11',
              },
              {
                text: 'T10',
                link: '/docs/protocol/upgrades/t10',
              },
              {
                text: 'T9',
                link: '/docs/protocol/upgrades/t9',
              },
              {
                text: 'T8',
                link: '/docs/protocol/upgrades/t8',
              },
              {
                text: 'T7',
                link: '/docs/protocol/upgrades/t7',
              },
              {
                text: 'T6',
                link: '/docs/protocol/upgrades/t6',
              },
              {
                text: 'T5',
                link: '/docs/protocol/upgrades/t5',
              },
              {
                text: 'T4',
                link: '/docs/protocol/upgrades/t4',
              },
              {
                text: 'T3',
                link: '/docs/protocol/upgrades/t3',
              },
              {
                text: 'T2',
                link: '/docs/protocol/upgrades/t2',
              },
            ],
          },
          { text: 'Node releases', link: '/docs/changelog' },
          { text: 'Operator updates', link: '/docs/guide/node/network-upgrades' },
        ],
      },
    ]
    const developerToolsSidebar = [
      {
        text: 'SDKs & CLI',
        items: [
          {
            text: 'Overview',
            link: '/docs/sdk',
          },
          {
            text: 'SDKs',
            collapsed: false,
            items: [
              { text: 'Overview', link: '/docs/sdk' },
              {
                text: 'TypeScript',
                collapsed: false,
                items: [
                  { text: 'Overview', link: '/docs/sdk/typescript' },
                  { text: 'Local testing with Prool', link: '/docs/sdk/typescript/prool/setup' },
                  { text: 'Viem reference', link: 'https://viem.sh/tempo' },
                  { text: 'Wagmi reference', link: 'https://wagmi.sh/tempo' },
                ],
              },
              { text: 'Rust', link: '/docs/sdk/rust' },
              { text: 'Go', link: '/docs/sdk/go' },
              { text: 'Python', link: '/docs/sdk/python' },
              {
                text: 'Foundry',
                collapsed: false,
                items: [
                  { text: 'Overview', link: '/docs/sdk/foundry' },
                  { text: 'Use MPP with Foundry', link: '/docs/sdk/foundry/mpp' },
                  { text: 'Signature verification', link: '/docs/sdk/foundry/signature-verifier' },
                ],
              },
            ],
          },
          {
            text: 'CLI',
            collapsed: false,
            items: [
              { text: 'Overview', link: '/docs/cli' },
              { text: 'Wallet', link: '/docs/cli/wallet' },
              { text: 'Wallet recipes', link: '/docs/wallet/recipes' },
              { text: 'Request', link: '/docs/cli/request' },
              { text: 'Download', link: '/docs/cli/download' },
              { text: 'Node', link: '/docs/cli/node' },
            ],
          },
          { text: 'Explorer', link: 'https://explore.tempo.xyz' },
        ],
      },
    ]

    // Keep guides and specifications in one chapter per topic. Group controls
    // disclose pages; Vocs opens the active chapter without replacing the tree.
    const developersSidebar = [
      {
        text: 'Tempo EVM',
        items: [
          { text: 'Introduction', link: '/docs/development' },
          {
            text: 'Accounts and keys',
            collapsed: true,
            items: [
              { text: 'Account model', link: '/docs/accounts/keys' },
              { text: 'Single-key accounts', link: '/docs/development/single-key-accounts' },
              { text: 'Configurable accounts', link: '/docs/development/configurable-accounts' },
              { text: 'Account Keychain', link: '/docs/development/account-keychain' },
              { text: 'Integrate a wallet', link: '/docs/quickstart/wallet-developers' },
              {
                text: 'Keychain specification',
                link: '/docs/protocol/transactions/AccountKeychain',
              },
            ],
          },
          {
            text: 'Payments',
            collapsed: true,
            items: [
              { text: 'Payment integration', link: '/docs/guide/payments' },
              { text: 'Sponsor fees', link: '/docs/api/fee-payer' },
              {
                text: 'Choose a fee token',
                link: '/docs/guide/payments/pay-fees-in-any-stablecoin',
              },
              { text: 'Fund an account', link: '/docs/guide/getting-funds' },
              {
                text: 'Send payments',
                link: '/docs/guide/payments/send-a-payment',
                collapsed: true,
                items: [
                  { text: 'Browser payments', link: '/docs/guide/payments/send-a-payment/browser' },
                  {
                    text: 'Parallel payments',
                    link: '/docs/guide/payments/send-parallel-transactions',
                  },
                  {
                    text: 'Payment examples',
                    link: '/docs/guide/payments/send-a-payment/examples',
                  },
                ],
              },
              {
                text: 'Receive payments',
                link: '/docs/guide/payments/accept-a-payment',
                collapsed: true,
                items: [
                  {
                    text: 'Customer deposit addresses',
                    link: '/docs/guide/payments/virtual-addresses',
                  },
                  { text: 'Payment references', link: '/docs/guide/payments/transfer-memos' },
                  {
                    text: 'Verify payments',
                    link: '/docs/guide/payments/accept-a-payment/examples',
                  },
                  {
                    text: 'Deposit address reference',
                    link: '/docs/protocol/tip20/virtual-addresses',
                  },
                  {
                    text: 'Receive policy reference',
                    link: '/docs/protocol/tip403/receive-policies',
                  },
                ],
              },
            ],
          },
          {
            text: 'Transactions',
            collapsed: true,
            items: [
              { text: 'Send a transaction', link: '/docs/network/transactions' },
              { text: 'Transaction features', link: '/docs/guide/tempo-transaction' },
              { text: 'Client setup', link: '/docs/network/examples' },
              { text: 'How transactions work', link: '/docs/protocol/transactions' },
              {
                text: 'Transaction specification',
                link: '/docs/protocol/transactions/spec-tempo-transaction',
              },
              { text: 'EIP-4337 comparison', link: '/docs/protocol/transactions/eip-4337' },
              { text: 'EIP-7702 comparison', link: '/docs/protocol/transactions/eip-7702' },
            ],
          },
          {
            text: 'Fees',
            collapsed: true,
            items: [
              { text: 'Pay fees', link: '/docs/network/fees' },
              {
                text: 'Provide fee liquidity',
                link: '/docs/guide/stablecoin-dex/managing-fee-liquidity',
              },
              { text: 'How fees work', link: '/docs/protocol/fees' },
              { text: 'Fee specification', link: '/docs/protocol/fees/spec-fee' },
              { text: 'Fee AMM', link: '/docs/protocol/fees/fee-amm' },
              { text: 'Fee AMM specification', link: '/docs/protocol/fees/spec-fee-amm' },
            ],
          },
          {
            text: 'TIP-20 Tokens',
            collapsed: true,
            items: [
              { text: 'Introduction', link: '/docs/network/tokens' },
              { text: 'Token lists', link: '/docs/quickstart/tokenlist' },
              { text: 'Create a token', link: '/docs/guide/issuance/create-a-stablecoin' },
              { text: 'Mint and burn', link: '/docs/guide/issuance/mint-stablecoins' },
              { text: 'Manage tokens', link: '/docs/guide/issuance/manage-stablecoin' },
              { text: 'Migrate from ERC-20', link: '/docs/guide/issuance/migrate-erc20-to-tip20' },
              { text: 'Use for fees', link: '/docs/guide/issuance/use-for-fees' },
              { text: 'Issuance guide', link: '/docs/guide/issuance' },
              { text: 'Token behavior', link: '/docs/protocol/tip20/overview' },
              { text: 'TIP-20 Specification', link: '/docs/protocol/tip20/spec' },
            ],
          },
          {
            text: 'Policies',
            collapsed: true,
            items: [
              { text: 'Transfer policies', link: '/docs/protocol/tip403/overview' },
              { text: 'TIP-403 specification', link: '/docs/protocol/tip403/spec' },
            ],
          },
          {
            text: 'Smart contracts',
            collapsed: true,
            items: [
              { text: 'Deploy a contract', link: '/docs/network/contracts' },
              { text: 'Verify contracts', link: '/docs/quickstart/verify-contracts' },
              { text: 'System contracts', link: '/docs/quickstart/predeployed-contracts' },
            ],
          },
          {
            text: 'Stablecoin DEX',
            collapsed: true,
            items: [
              { text: 'Introduction', link: '/docs/guide/stablecoin-dex' },
              { text: 'Swap walkthrough', link: '/docs/guide/stablecoin-dex/executing-swaps' },
              { text: 'Provide liquidity', link: '/docs/guide/stablecoin-dex/providing-liquidity' },
              { text: 'How the DEX works', link: '/docs/protocol/exchange' },
              { text: 'Quote tokens', link: '/docs/protocol/exchange/quote-tokens' },
              { text: 'Swap reference', link: '/docs/protocol/exchange/executing-swaps' },
              { text: 'Order reference', link: '/docs/protocol/exchange/providing-liquidity' },
              { text: 'DEX balances', link: '/docs/protocol/exchange/exchange-balance' },
              { text: 'DEX specification', link: '/docs/protocol/exchange/spec' },
            ],
          },
          {
            text: 'Network',
            collapsed: true,
            items: [
              { text: 'Introduction', link: '/docs/network' },
              { text: 'Connection details', link: '/docs/quickstart/connection-details' },
              { text: 'EVM differences', link: '/docs/quickstart/evm-compatibility' },
              { text: 'Integrate an existing app', link: '/docs/quickstart/integrate-tempo' },
              { text: 'JSON-RPC reference', link: '/docs/protocol/rpc' },
              { text: 'Blockspace', link: '/docs/protocol/blockspace/overview' },
              {
                text: 'Payment lanes',
                link: '/docs/protocol/blockspace/payment-lane-specification',
              },
              { text: 'Consensus and finality', link: '/docs/protocol/blockspace/consensus' },
              { text: 'TIPs', link: 'https://tips.sh/' },
            ],
          },
          {
            text: 'Run a node',
            collapsed: true,
            items: nodeSidebar.items.map((item) => ({
              ...item,
              ...(item.text === 'Overview' ? { text: 'Introduction' } : {}),
              ...(item.items ? { collapsed: true } : {}),
            })),
          },
          { text: 'All specifications', link: '/docs/protocol' },
          { ...changelogSidebar[1], collapsed: true },
        ],
      },
    ]
    const toolsSidebar = developerToolsSidebar
    const partnerResourcesSidebar = [...ecosystemSidebar]
    const productSidebars = {
      overview: getStartedSidebar,
      accounts: accountsSidebar,
      earn: earnSidebar,
      routes: routesSidebar,
      zones: zonesSidebar,
      developers: developersSidebar,
      'machine-payments': machinePaymentsSidebar,
      api: [{ text: 'API reference', items: [{ text: 'Introduction', link: '/docs/api' }] }],
      tools: toolsSidebar,
      ecosystem: partnerResourcesSidebar,
    }

    return {
      '/docs': getStartedSidebar,
      ...Object.fromEntries(
        [...docsSections, ...docsUtilitySections].flatMap((section) =>
          section.matches.map((path) => [path, productSidebars[section.id]]),
        ),
      ),
      '/docs/guide/private-zones': zonesSidebar,
      '/docs/partners': partnerResourcesSidebar,
      '/docs/partners/join': partnerResourcesSidebar,
      '/docs/guide/ousd': partnerResourcesSidebar,
      '/docs/guide/bridge-layerzero': partnerResourcesSidebar,
      '/docs/guide/bridge-bungee': partnerResourcesSidebar,
      '/docs/guide/bridge-relay': partnerResourcesSidebar,
    }
  })(),
  topNav: [
    {
      text: 'Docs',
      link: '/',
    },
  ],
  redirects: collapseRedirectChains([
    { source: '/resources', destination: '/docs/resources/guides', status: 301 },
    { source: '/docs/resources', destination: '/docs/resources/guides', status: 301 },
    ...blogMigrationRedirects.map((redirect) => ({ ...redirect, status: 301 as const })),
    {
      source: '/docs/resources/partners.md',
      destination: '/docs/resources/guides.md',
      status: 301,
    },
    {
      source: '/assets/md/docs/resources/partners.md',
      destination: '/assets/md/docs/resources/guides.md',
      status: 301,
    },
    {
      source: '/docs/resources/partners/privy.md',
      destination: '/docs/resources/guides/embedded-wallets.md#privy',
      status: 301,
    },
    {
      source: '/assets/md/docs/resources/partners/privy.md',
      destination: '/assets/md/docs/resources/guides/embedded-wallets.md#privy',
      status: 301,
    },
    {
      source: '/docs/resources/partners/dynamic.md',
      destination: '/docs/resources/guides/embedded-wallets.md#dynamic',
      status: 301,
    },
    {
      source: '/assets/md/docs/resources/partners/dynamic.md',
      destination: '/assets/md/docs/resources/guides/embedded-wallets.md#dynamic',
      status: 301,
    },
    {
      source: '/docs/resources/partners/turnkey.md',
      destination: '/docs/resources/guides/embedded-wallets.md#turnkey',
      status: 301,
    },
    {
      source: '/assets/md/docs/resources/partners/turnkey.md',
      destination: '/assets/md/docs/resources/guides/embedded-wallets.md#turnkey',
      status: 301,
    },
    {
      source: '/docs/resources/partners/fireblocks.md',
      destination: '/docs/resources/guides/embedded-wallets.md#fireblocks',
      status: 301,
    },
    {
      source: '/assets/md/docs/resources/partners/fireblocks.md',
      destination: '/assets/md/docs/resources/guides/embedded-wallets.md#fireblocks',
      status: 301,
    },
    {
      source: '/docs/resources/partners/bridge.md',
      destination: '/docs/resources/guides/funding-and-payouts.md#bridge',
      status: 301,
    },
    {
      source: '/assets/md/docs/resources/partners/bridge.md',
      destination: '/assets/md/docs/resources/guides/funding-and-payouts.md#bridge',
      status: 301,
    },
    {
      source: '/docs/resources/partners/alchemy.md',
      destination: '/docs/partners/rpc-and-nodes.md#alchemy',
      status: 301,
    },
    {
      source: '/assets/md/docs/resources/partners/alchemy.md',
      destination: '/assets/md/docs/partners/rpc-and-nodes.md#alchemy',
      status: 301,
    },
    {
      source: '/docs/resources/partners/quicknode.md',
      destination: '/docs/partners/rpc-and-nodes.md#quicknode',
      status: 301,
    },
    {
      source: '/assets/md/docs/resources/partners/quicknode.md',
      destination: '/assets/md/docs/partners/rpc-and-nodes.md#quicknode',
      status: 301,
    },
    {
      source: '/docs/resources/partners/allium.md',
      destination: '/docs/resources/guides/payment-reconciliation.md#allium',
      status: 301,
    },
    {
      source: '/assets/md/docs/resources/partners/allium.md',
      destination: '/assets/md/docs/resources/guides/payment-reconciliation.md#allium',
      status: 301,
    },
    {
      source: '/docs/resources/partners/goldsky.md',
      destination: '/docs/resources/guides/payment-reconciliation.md#goldsky',
      status: 301,
    },
    {
      source: '/assets/md/docs/resources/partners/goldsky.md',
      destination: '/assets/md/docs/resources/guides/payment-reconciliation.md#goldsky',
      status: 301,
    },
    {
      source: '/docs/resources/partners/trm.md',
      destination: '/docs/resources/guides/payment-screening.md#trm',
      status: 301,
    },
    {
      source: '/assets/md/docs/resources/partners/trm.md',
      destination: '/assets/md/docs/resources/guides/payment-screening.md#trm',
      status: 301,
    },
    {
      source: '/docs/resources/partners/chainalysis.md',
      destination: '/docs/resources/guides/payment-screening.md#chainalysis',
      status: 301,
    },
    {
      source: '/assets/md/docs/resources/partners/chainalysis.md',
      destination: '/assets/md/docs/resources/guides/payment-screening.md#chainalysis',
      status: 301,
    },
    {
      source: '/docs/resources/partners/elliptic.md',
      destination: '/docs/resources/guides/payment-screening.md#elliptic',
      status: 301,
    },
    {
      source: '/assets/md/docs/resources/partners/elliptic.md',
      destination: '/assets/md/docs/resources/guides/payment-screening.md#elliptic',
      status: 301,
    },
    {
      source: '/docs/resources/partners/blockaid.md',
      destination: '/docs/resources/guides/payment-screening.md#blockaid',
      status: 301,
    },
    {
      source: '/assets/md/docs/resources/partners/blockaid.md',
      destination: '/assets/md/docs/resources/guides/payment-screening.md#blockaid',
      status: 301,
    },
    { source: '/docs/resources/partners', destination: '/docs/resources/guides', status: 301 },
    {
      source: '/docs/resources/partners/privy',
      destination: '/docs/resources/guides/embedded-wallets#privy',
      status: 301,
    },
    {
      source: '/docs/resources/partners/dynamic',
      destination: '/docs/resources/guides/embedded-wallets#dynamic',
      status: 301,
    },
    {
      source: '/docs/resources/partners/turnkey',
      destination: '/docs/resources/guides/embedded-wallets#turnkey',
      status: 301,
    },
    {
      source: '/docs/resources/partners/fireblocks',
      destination: '/docs/resources/guides/embedded-wallets#fireblocks',
      status: 301,
    },
    {
      source: '/docs/resources/partners/bridge',
      destination: '/docs/resources/guides/funding-and-payouts#bridge',
      status: 301,
    },
    {
      source: '/docs/resources/partners/alchemy',
      destination: '/docs/partners/rpc-and-nodes#alchemy',
      status: 301,
    },
    {
      source: '/docs/resources/partners/quicknode',
      destination: '/docs/partners/rpc-and-nodes#quicknode',
      status: 301,
    },
    {
      source: '/docs/resources/partners/allium',
      destination: '/docs/resources/guides/payment-reconciliation#allium',
      status: 301,
    },
    {
      source: '/docs/resources/partners/goldsky',
      destination: '/docs/resources/guides/payment-reconciliation#goldsky',
      status: 301,
    },
    {
      source: '/docs/resources/partners/trm',
      destination: '/docs/resources/guides/payment-screening#trm',
      status: 301,
    },
    {
      source: '/docs/resources/partners/chainalysis',
      destination: '/docs/resources/guides/payment-screening#chainalysis',
      status: 301,
    },
    {
      source: '/docs/resources/partners/elliptic',
      destination: '/docs/resources/guides/payment-screening#elliptic',
      status: 301,
    },
    {
      source: '/docs/resources/partners/blockaid',
      destination: '/docs/resources/guides/payment-screening#blockaid',
      status: 301,
    },
    { source: '/docs/ecosystem/assets', destination: '/docs/partners/stablecoins', status: 301 },
    { source: '/docs/partners/assets', destination: '/docs/partners/stablecoins', status: 301 },
    { source: '/docs/ecosystem/wallets', destination: '/docs/partners/wallets', status: 301 },
    {
      source: '/docs/ecosystem/smart-contract-libraries',
      destination: '/docs/partners/smart-accounts',
      status: 301,
    },
    { source: '/docs/ecosystem/exchanges', destination: '/docs/partners/exchanges', status: 301 },
    { source: '/docs/ecosystem/bridges', destination: '/docs/partners/bridges', status: 301 },
    {
      source: '/docs/ecosystem/orchestration',
      destination: '/docs/partners/payments-and-ramps',
      status: 301,
    },
    {
      source: '/docs/ecosystem/node-infrastructure',
      destination: '/docs/partners/rpc-and-nodes',
      status: 301,
    },
    {
      source: '/docs/ecosystem/data-analytics',
      destination: '/docs/partners/data-and-oracles',
      status: 301,
    },
    {
      source: '/docs/ecosystem/block-explorers',
      destination: '/docs/partners/explorers-and-debugging',
      status: 301,
    },
    {
      source: '/docs/ecosystem/security-compliance',
      destination: '/docs/partners/security-and-compliance',
      status: 301,
    },
    {
      source: '/docs/ecosystem/developer-tools',
      destination: '/docs/partners/developer-tools',
      status: 301,
    },
    { source: '/docs/ecosystem', destination: '/docs/partners', status: 301 },

    {
      source: '/docs/guide/machine-payments/use-cases/:path*',
      destination: '/docs/guide/machine-payments',
      status: 301,
    },
    ...developerSurfaceRedirects,
    // Vercel mirrors these at `/developers` because the static router runs before
    // Vocs at that proxy mount. The route contract and tests keep them aligned.
    ...proxiedLegacyDocsRoutes,
    {
      source: '/docs/documentation/protocol/:path*',
      destination: '/docs/protocol/:path*',
    },
    {
      source: '/docs/stablecoin-exchange/:path*',
      destination: '/docs/guide/stablecoin-dex/:path*',
      status: 301,
    },
    {
      source: '/docs/guide/ai-support',
      destination: '/docs/guide/using-tempo-with-ai',
    },
    {
      source: '/docs/guide/building-with-ai',
      destination: '/docs/guide/using-tempo-with-ai',
    },
    {
      source: '/docs/guide',
      destination: '/docs/quickstart/integrate-tempo',
    },
    {
      source: '/docs/quickstart',
      destination: '/docs/quickstart/integrate-tempo',
    },
    {
      source: '/docs/protocol/blockspace',
      destination: '/docs/protocol/blockspace/overview',
    },
    {
      source: '/docs/protocol/tip20',
      destination: '/docs/protocol/tip20/overview',
    },
    {
      source: '/docs/protocol/tip20-rewards',
      destination: '/docs/protocol/upgrades/t7#deprecate-tip-20-rewards',
    },
    {
      source: '/docs/protocol/tip20-rewards/:path*',
      destination: '/docs/protocol/upgrades/t7#deprecate-tip-20-rewards',
    },
    {
      source: '/docs/guide/issuance/distribute-rewards',
      destination: '/docs/protocol/upgrades/t7#deprecate-tip-20-rewards',
    },
    {
      source: '/docs/protocol/tip403',
      destination: '/docs/protocol/tip403/overview',
    },
    {
      source: '/docs/learn/partners',
      destination: '/docs/partners/join',
      status: 301,
    },
    {
      source: '/learn/partners',
      destination: '/docs/partners/join',
      status: 301,
    },
    {
      source: '/docs/guide/using-tempo-with-ai/partners',
      destination: '/docs/partners/join',
      status: 301,
    },
    {
      source: '/build/partners',
      destination: '/docs/partners/join',
      status: 301,
    },
    {
      source: '/docs/sdk/typescript/prool',
      destination: '/docs/sdk/typescript/prool/setup',
    },
    {
      source: '/docs/cli/reference',
      destination: '/docs/cli/wallet',
      status: 301,
    },
    {
      source: '/docs/quickstart/tip20',
      destination: '/docs/protocol/tip20/overview',
      status: 301,
    },
    {
      source: '/docs/protocol/exchange/pathUSD',
      destination: '/docs/protocol/exchange/quote-tokens#pathusd',
      status: 301,
    },
    {
      source: '/docs/api/members',
      destination: '/docs/api/team',
      status: 301,
    },
    {
      source: '/docs/api/invitations',
      destination: '/docs/api/team',
      status: 301,
    },
    {
      source: '/docs/api/invite-links',
      destination: '/docs/api/team',
      status: 301,
    },
    {
      source: '/docs/api/usage',
      destination: '/docs/api/billing',
      status: 301,
    },
    {
      source: '/docs/api/users',
      destination: '/docs/api/organizations',
      status: 301,
    },
    {
      source: '/docs/guide/payments/sponsor-user-fees',
      destination: '/docs/api/fee-payer',
      status: 301,
    },
    {
      source: '/docs/api/typed-client',
      destination: '/docs/sdk/typescript/api-client',
      status: 301,
    },
    {
      source: '/docs/tools',
      destination: '/docs/sdk',
      status: 301,
    },
    {
      source: '/docs/wallet',
      destination: '/docs/cli/wallet',
      status: 301,
    },
    {
      source: '/docs/wallet/use-with-agents',
      destination: '/docs/wallet/recipes#let-an-agent-pay-for-services',
      status: 301,
    },
    {
      source: '/docs/wallet/reference',
      destination: '/docs/cli/wallet#tempo-wallet-cli-command-reference',
      status: 301,
    },
    {
      source: '/wallet',
      destination: '/docs/cli/wallet',
      status: 301,
    },
    {
      source: '/wallet/reference',
      destination: '/docs/cli/wallet',
      status: 301,
    },
    {
      source: '/wallet/:path*',
      destination: '/docs/cli/wallet',
      status: 301,
    },
    {
      source: '/cli/reference',
      destination: '/docs/cli/wallet',
      status: 301,
    },
    {
      source: '/cli/wallet',
      destination: '/docs/cli/wallet',
      status: 301,
    },
    {
      source: '/cli/:path*',
      destination: '/docs/cli/:path*',
      status: 301,
    },
    {
      source: '/sdk/typescript/prool',
      destination: '/docs/sdk/typescript/prool/setup',
      status: 301,
    },
    {
      source: '/docs/accounts/sandbox',
      destination: '/docs/accounts/create',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/new-device',
      destination: '/docs/accounts/authentication/device-keys',
      status: 301,
    },
    {
      source: '/docs/accounts/admin-keys',
      destination: '/docs/accounts/access-keys',
      status: 301,
    },
    {
      source: '/docs/accounts/access-keys/admin-access-keys',
      destination: '/docs/accounts/access-keys',
      status: 301,
    },
    {
      source: '/docs/accounts/create/legacy-accounts',
      destination: '/docs/accounts/wallets',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/identity-provider',
      destination: '/docs/accounts/apps/self-custodial-wallets',
      status: 301,
    },
    {
      source: '/docs/accounts/advanced/relay',
      destination: '/docs/accounts/authentication',
      status: 301,
    },
    {
      source: '/docs/accounts/authentication/p256-keys',
      destination: '/docs/accounts/authentication/device-keys',
      status: 301,
    },
    {
      source: '/docs/accounts/authentication/email-otp',
      destination: '/docs/accounts/authentication',
      status: 301,
    },
    {
      source: '/docs/accounts/authentication/privy',
      destination: '/docs/accounts/apps/self-custodial-wallets#build-with-privy',
      status: 301,
    },
    {
      source: '/docs/accounts/authentication/login-services',
      destination: '/docs/accounts/authentication',
      status: 301,
    },
    {
      source: '/docs/accounts/authentication/relays',
      destination: '/docs/accounts/authentication',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/add-signers',
      destination: '/docs/accounts/apps/self-custodial-wallets',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/multi-factor',
      destination: '/docs/accounts/apps/self-custodial-wallets',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/rotate-keys',
      destination: '/docs/accounts/custodians/team-multisig#rotate-an-approvers-key',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/replace-keys',
      destination: '/docs/accounts/apps/self-custodial-wallets',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/change-email',
      destination: '/docs/accounts/account-configuration/configuration-updates#remove-a-signer',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/revoke-keys',
      destination: '/docs/accounts/access-keys#revoke-an-access-key',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/export',
      destination: '/docs/accounts/apps/self-custodial-wallets',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/recover',
      destination: '/docs/accounts/apps/self-custodial-wallets',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/upgrade',
      destination: '/docs/accounts/account-configuration/account-upgrade',
      status: 301,
    },
    {
      source: '/docs/accounts/advanced/verify-approvals',
      destination: '/docs/accounts/policies/signing-thresholds',
      status: 301,
    },
    {
      source: '/docs/accounts/advanced/team-accounts',
      destination: '/docs/accounts/custodians/team-multisig#give-a-team-a-budget',
      status: 301,
    },
    {
      source: '/docs/accounts/advanced/approval-rules',
      destination: '/docs/accounts/policies',
      status: 301,
    },
    {
      source: '/docs/accounts/integration',
      destination: '/docs/accounts/use-cases',
      status: 301,
    },
    {
      source: '/docs/accounts/agents',
      destination: '/docs/accounts/automations/give-an-agent-a-wallet',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/backend-automation',
      destination: '/docs/accounts/automations/pay-out-from-a-backend',
      status: 301,
    },
    {
      source: '/docs/accounts/security-policies',
      destination: '/docs/accounts/policies/signing-thresholds',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/wallet-provider',
      destination: '/docs/accounts/apps/self-custodial-wallets',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/enterprise-sso',
      destination: '/docs/accounts/apps/self-custodial-wallets',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/self-custody',
      destination: '/docs/accounts/apps/self-custodial-wallets',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/automate-backend',
      destination: '/docs/accounts/automations/pay-out-from-a-backend',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/spending-account',
      destination: '/docs/accounts/automations/pay-from-an-embedded-wallet',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/agent-wallet',
      destination: '/docs/accounts/automations/give-an-agent-a-wallet',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/company-treasury',
      destination: '/docs/accounts/custodians/team-multisig',
      status: 301,
    },
    {
      source: '/docs/accounts/key-rotation',
      destination: '/docs/accounts/account-configuration',
      status: 301,
    },
    {
      source: '/docs/accounts/key-rotation/signer-rotation',
      destination: '/docs/accounts/account-configuration/configuration-updates#remove-a-signer',
      status: 301,
    },
    {
      source: '/docs/accounts/key-rotation/signer-recovery',
      destination: '/docs/accounts/account-configuration/configuration-updates#remove-a-signer',
      status: 301,
    },
    {
      source: '/docs/accounts/key-rotation/account-upgrade',
      destination: '/docs/accounts/account-configuration/account-upgrade',
      status: 301,
    },
    {
      source: '/docs/accounts/authentication/oidc',
      destination: '/docs/accounts/authentication',
      status: 301,
    },
    {
      source: '/docs/accounts/guides/users/sign-in-with-your-login',
      destination: '/docs/accounts/apps',
      status: 301,
    },
    {
      source: '/docs/accounts/policies/escalation-rules',
      destination: '/docs/accounts/policies',
      status: 301,
    },
    {
      source: '/docs/accounts/policies/private-policies',
      destination: '/docs/accounts/policies',
      status: 301,
    },
    {
      source: '/docs/accounts/recovery',
      destination: '/docs/accounts/account-configuration',
      status: 301,
    },
    {
      source: '/docs/guide/payments/configure-receive-policies',
      destination: '/docs/accounts/policies/receive-policies',
      status: 301,
    },
    {
      source: '/docs/accounts/approvals',
      destination: '/docs/accounts/policies/signing-thresholds',
      status: 301,
    },
    {
      source: '/docs/accounts/team-budgets',
      destination: '/docs/accounts/custodians/team-multisig#give-a-team-a-budget',
      status: 301,
    },
    {
      source: '/docs/accounts/advanced/private-policies',
      destination: '/docs/accounts/policies',
      status: 301,
    },
    {
      source: '/docs/accounts/advanced/verified-facts',
      destination: '/docs/accounts/policies',
      status: 301,
    },
    {
      source: '/docs/accounts/integrate',
      destination: '/docs/accounts/wallets#connect-a-wallet-to-your-app',
      status: 301,
    },
    {
      source: '/docs/accounts/balances',
      destination: '/docs/accounts/fund#check-the-balance',
      status: 301,
    },
    {
      source: '/docs/accounts/examples',
      destination: '/docs/guide/payments/send-a-payment/examples#payment-client-setup',
      status: 301,
    },
    {
      source: '/docs/accounts/providers',
      destination: '/docs/accounts/apps/self-custodial-wallets',
      status: 301,
    },
    {
      source: '/guide/use-accounts/fee-sponsorship',
      destination: '/docs/api/fee-payer',
      status: 301,
    },
    {
      source: '/quickstart/tip20',
      destination: '/docs/protocol/tip20/overview',
      status: 301,
    },
    {
      source: '/protocol/exchange/pathUSD',
      destination: '/docs/protocol/exchange/quote-tokens#pathusd',
      status: 301,
    },
    {
      source: '/protocol/zones/overview',
      destination: '/docs/protocol/zones',
      status: 301,
    },
    {
      source: '/docs/resources/guides/fbo-accounts',
      destination: 'https://tempo.com/learn/fbo-accounts/',
    },
    {
      source: '/docs/resources/guides/fbo-accounts.md',
      destination: 'https://tempo.com/learn/fbo-accounts.md',
    },
    {
      source: '/assets/md/docs/resources/guides/fbo-accounts.md',
      destination: 'https://tempo.com/learn/fbo-accounts.md',
    },
    {
      source: '/docs/resources/guides/nostro-vostro-accounts',
      destination: 'https://tempo.com/learn/nostro-vostro-accounts/',
    },
    {
      source: '/docs/resources/guides/nostro-vostro-accounts.md',
      destination: 'https://tempo.com/learn/nostro-vostro-accounts.md',
    },
    {
      source: '/assets/md/docs/resources/guides/nostro-vostro-accounts.md',
      destination: 'https://tempo.com/learn/nostro-vostro-accounts.md',
    },
    {
      source: '/docs/resources/guides/prefunding',
      destination: 'https://tempo.com/learn/prefunding/',
    },
    {
      source: '/docs/resources/guides/prefunding.md',
      destination: 'https://tempo.com/learn/prefunding.md',
    },
    {
      source: '/assets/md/docs/resources/guides/prefunding.md',
      destination: 'https://tempo.com/learn/prefunding.md',
    },
    {
      source: '/docs/resources/guides/stablecoins-for-business',
      destination: 'https://tempo.com/learn/stablecoins-for-business/',
    },
    {
      source: '/docs/resources/guides/stablecoins-for-business.md',
      destination: 'https://tempo.com/learn/stablecoins-for-business.md',
    },
    {
      source: '/assets/md/docs/resources/guides/stablecoins-for-business.md',
      destination: 'https://tempo.com/learn/stablecoins-for-business.md',
    },
    {
      source: '/docs/resources/guides/payment-rails',
      destination: 'https://tempo.com/learn/payment-rails/',
    },
    {
      source: '/docs/resources/guides/payment-rails.md',
      destination: 'https://tempo.com/learn/payment-rails.md',
    },
    {
      source: '/assets/md/docs/resources/guides/payment-rails.md',
      destination: 'https://tempo.com/learn/payment-rails.md',
    },
    {
      source: '/docs/resources/guides/cross-border-payments',
      destination: 'https://tempo.com/learn/cross-border-payments/',
    },
    {
      source: '/docs/resources/guides/cross-border-payments.md',
      destination: 'https://tempo.com/learn/cross-border-payments.md',
    },
    {
      source: '/assets/md/docs/resources/guides/cross-border-payments.md',
      destination: 'https://tempo.com/learn/cross-border-payments.md',
    },
  ])
    // Each retired route answers with its final page, named at the public mount in production.
    .map((redirect) => ({
      ...redirect,
      destination: docsRouteDestination(redirect.destination),
      status: 301 as const,
    })),
  codeHighlight: {
    engine: 'highlights',
    langAlias: {
      sol: 'solidity',
    },
  },
  twoslash: {
    twoslashOptions: {
      compilerOptions: {
        // ModuleResolutionKind.Bundler = 100
        moduleResolution: 100,
      },
    },
  },
})
