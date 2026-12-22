import { deployEnvironment } from './deploy-environment'

export type DocsRouteContract = {
  source: string
  destination: string
}

export const canonicalDevelopersOrigin = 'https://tempo.com/developers'

// The developer site serves documentation. Retired marketing and blog pages
// have permanent redirects to their canonical destinations.
export const developerSurfaceRedirects = [
  { source: '/docs', destination: '/' },
  { source: '/build', destination: '/docs/build' },
  { source: '/build/tip20-tokens', destination: '/docs/protocol/tip20/overview' },
  { source: '/build/tempo-transactions', destination: '/docs/protocol/transactions' },
  { source: '/performance', destination: '/docs/protocol/blockspace/overview' },
] as const satisfies readonly DocsRouteContract[]

// The public site proxies `/developers/*` here with the mount stripped and passes `Location`
// through unchanged, so a root-relative destination would leave the mount and take the public
// site's own redirect back into it. Production names the canonical URL so each retired route
// lands in one hop; previews serve the docs at their own root.
export function docsRouteDestination(destination: string, environment = deployEnvironment()) {
  if (environment !== 'production' || !destination.startsWith('/')) return destination
  return `${canonicalDevelopersOrigin}${destination === '/' ? '' : destination}`
}

// These routes are evaluated in three places: Vocs for native route traffic,
// Vercel before the `/developers` proxy mount reaches Vocs, and the legacy docs
// host. Keep the mappings here so tests and deployed smoke checks share one
// contract.
export const proxiedLegacyDocsRoutes = [
  { source: '/docs.md', destination: '/index.md' },
  { source: '/assets/md/docs.md', destination: '/assets/md/index.md' },
  { source: '/docs/developer-tools', destination: '/docs/partners' },
  { source: '/docs/developer-tools/fee-payer', destination: '/docs/api/fee-payer' },
  { source: '/docs/developer-tools/indexer', destination: '/docs/api/indexer-api' },
  { source: '/docs/hosted-services', destination: '/docs/api' },
  { source: '/docs/hosted-services/:path*', destination: '/docs/api' },
  { source: '/docs/api/funding/:path*', destination: '/docs/api/routes/:path*' },
  { source: '/docs/api/routes/chains', destination: '/docs/api/conventions#chain-identifiers' },
  { source: '/docs/api/routes/providers', destination: '/docs/api/reference' },
  {
    source: '/docs/api/routes/quotes',
    destination: '/docs/api/routes/transfers#quoteroutestransfer',
  },
  { source: '/docs/guide/use-accounts', destination: '/docs/accounts' },
  {
    source: '/docs/guide/use-accounts/embed-passkeys',
    destination: '/docs/accounts/authentication/passkeys',
  },
  {
    source: '/docs/guide/use-accounts/add-funds',
    destination: '/docs/guide/getting-funds',
  },
  {
    source: '/docs/guide/use-accounts/authorize-access-keys',
    destination: '/docs/guide/tempo-transaction#access-keys',
  },
  {
    source: '/docs/guide/use-accounts/batch-transactions',
    destination: '/docs/guide/tempo-transaction#batch-calls',
  },
  {
    source: '/docs/guide/use-accounts/fee-sponsorship',
    destination: '/docs/api/fee-payer',
  },
  {
    source: '/docs/guide/use-accounts/scheduled-transactions',
    destination: '/docs/guide/tempo-transaction#scheduled-transactions',
  },
  {
    source: '/docs/guide/use-accounts/webauthn-p256-signatures',
    destination: '/docs/protocol/transactions/spec-tempo-transaction#signature-types',
  },
  { source: '/docs/server', destination: '/docs/api/fee-payer' },
  { source: '/docs/server/relay-handler', destination: '/docs/api/fee-payer' },
  { source: '/docs/sdk/typescript/server', destination: '/docs/api/fee-payer' },
  { source: '/docs/sdk/typescript/server/handlers', destination: '/docs/api/fee-payer' },
  {
    source: '/docs/sdk/typescript/server/handler.feePayer',
    destination: '/docs/api/fee-payer',
  },
  {
    source: '/docs/sdk/typescript/server/handler.compose',
    destination: '/docs/accounts/fees/fee-sponsorship',
  },
  {
    source: '/docs/sdk/typescript/server/handler.keyManager',
    destination: '/docs/accounts/authentication/passkeys',
  },
  { source: '/accounts/server', destination: '/docs/api/fee-payer' },
  {
    source: '/accounts/server/handler.feePayer',
    destination: '/docs/api/fee-payer',
  },
  {
    source: '/accounts/server/handler.relay',
    destination: '/docs/api/fee-payer',
  },
  {
    source: '/learn/tempo/receive-policies',
    destination: '/docs/accounts/policies/receive-policies',
  },
  {
    source: '/docs/learn/tempo/receive-policies',
    destination: '/docs/accounts/policies/receive-policies',
  },
  {
    source: '/learn/use-cases/agentic-commerce',
    destination: 'https://tempo.com/learn/blockchain-payments/',
  },
  {
    source: '/learn/use-cases/embedded-finance',
    destination: 'https://tempo.com/learn/stablecoin-payments/',
  },
  {
    source: '/learn/use-cases/global-payouts',
    destination: 'https://tempo.com/learn/global-payouts/',
  },
  {
    source: '/learn/use-cases/microtransactions',
    destination: 'https://tempo.com/learn/microtransactions/',
  },
  {
    source: '/learn/use-cases/payroll',
    destination: 'https://tempo.com/learn/stablecoin-payroll/',
  },
  {
    source: '/learn/use-cases/remittances',
    destination: 'https://tempo.com/learn/cross-border-payments/',
  },
  {
    source: '/learn/use-cases/tokenized-deposits',
    destination: 'https://tempo.com/learn/tokenized-deposits/',
  },
  {
    source: '/docs/protocol/tips',
    destination: 'https://tips.sh/',
  },
  {
    source: '/docs/protocols/tips',
    destination: 'https://tips.sh/',
  },
  {
    source: '/docs/protocol/tips/tip-0000',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-0000.md',
  },
  {
    source: '/docs/protocol/tips/tip-1000',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1000.md',
  },
  {
    source: '/docs/protocol/tips/tip-1001',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1001.md',
  },
  {
    source: '/docs/protocol/tips/tip-1002',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1002.md',
  },
  {
    source: '/docs/protocol/tips/tip-1003',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1003.md',
  },
  {
    source: '/docs/protocol/tips/tip-1004',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1004.md',
  },
  {
    source: '/docs/protocol/tips/tip-1005',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1005.md',
  },
  {
    source: '/docs/protocol/tips/tip-1006',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1006.md',
  },
  {
    source: '/docs/protocol/tips/tip-1007',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1007.md',
  },
  {
    source: '/docs/protocol/tips/tip-1009',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1009.md',
  },
  {
    source: '/docs/protocol/tips/tip-1010',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1010.md',
  },
  {
    source: '/docs/protocol/tips/tip-1011',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1011.md',
  },
  {
    source: '/docs/protocol/tips/tip-1015',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1015.md',
  },
  {
    source: '/docs/protocol/tips/tip-1016',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1016.md',
  },
  {
    source: '/docs/protocol/tips/tip-1017',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1017.md',
  },
  {
    source: '/docs/protocol/tips/tip-1020',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1020.md',
  },
  {
    source: '/docs/protocol/tips/tip-1022',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1022.md',
  },
  {
    source: '/docs/protocol/tips/tip-1030',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1030.md',
  },
  {
    source: '/docs/protocol/tips/tip-1031',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1031.md',
  },
  {
    source: '/docs/protocol/tips/tip-1036',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1036.md',
  },
  {
    source: '/docs/protocol/tips/tip-1038',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1038.md',
  },
  {
    source: '/docs/protocol/tips/tip-1047',
    destination: 'https://github.com/tempoxyz/tempo/blob/main/tips/tip-1047.md',
  },
  {
    source: '/docs/protocol/tips/tip-1028',
    destination: 'https://tips.sh/1028',
  },
] as const satisfies readonly DocsRouteContract[]

export const legacyDocsHostRoutes = [
  { source: '/docs.md', destination: `${canonicalDevelopersOrigin}/index.md` },
  {
    source: '/assets/md/docs.md',
    destination: `${canonicalDevelopersOrigin}/assets/md/index.md`,
  },
  {
    source: '/guide/bridge-usdc-stargate',
    destination: `${canonicalDevelopersOrigin}/docs/guide/bridge-layerzero`,
  },
  {
    source: '/guide/bridge-usdc-relay',
    destination: `${canonicalDevelopersOrigin}/docs/guide/bridge-relay`,
  },
  {
    source: '/guide/node/validator-config-v2',
    destination: `${canonicalDevelopersOrigin}/docs/guide/node/network-upgrades`,
  },
  {
    source: '/AccountKeychain',
    destination: `${canonicalDevelopersOrigin}/docs/protocol/transactions/AccountKeychain`,
  },
  { source: '/developer-tools', destination: `${canonicalDevelopersOrigin}/docs/partners` },
  {
    source: '/developer-tools/fee-payer',
    destination: `${canonicalDevelopersOrigin}/docs/api/fee-payer`,
  },
  {
    source: '/developer-tools/indexer',
    destination: `${canonicalDevelopersOrigin}/docs/api/indexer-api`,
  },
  { source: '/hosted-services', destination: `${canonicalDevelopersOrigin}/docs/api` },
  { source: '/hosted-services/:path*', destination: `${canonicalDevelopersOrigin}/docs/api` },
  { source: '/learn/partners', destination: `${canonicalDevelopersOrigin}/docs/partners/join` },
  {
    source: '/docs/learn/partners',
    destination: `${canonicalDevelopersOrigin}/docs/partners/join`,
  },
  {
    source: '/docs/guide/using-tempo-with-ai/partners',
    destination: `${canonicalDevelopersOrigin}/docs/partners/join`,
  },
  { source: '/build/partners', destination: `${canonicalDevelopersOrigin}/docs/partners/join` },
  {
    source: '/network-upgrades',
    destination: `${canonicalDevelopersOrigin}/docs/guide/node/network-upgrades`,
  },
  { source: '/guide/use-accounts', destination: `${canonicalDevelopersOrigin}/docs/accounts` },
  {
    source: '/guide/use-accounts/embed-passkeys',
    destination: `${canonicalDevelopersOrigin}/docs/accounts/authentication/passkeys`,
  },
  {
    source: '/guide/use-accounts/add-funds',
    destination: `${canonicalDevelopersOrigin}/docs/guide/getting-funds`,
  },
  {
    source: '/guide/use-accounts/authorize-access-keys',
    destination: `${canonicalDevelopersOrigin}/docs/guide/tempo-transaction#access-keys`,
  },
  {
    source: '/guide/use-accounts/batch-transactions',
    destination: `${canonicalDevelopersOrigin}/docs/guide/tempo-transaction#batch-calls`,
  },
  {
    source: '/guide/use-accounts/fee-sponsorship',
    destination: `${canonicalDevelopersOrigin}/docs/api/fee-payer`,
  },
  {
    source: '/guide/use-accounts/scheduled-transactions',
    destination: `${canonicalDevelopersOrigin}/docs/guide/tempo-transaction#scheduled-transactions`,
  },
  {
    source: '/guide/use-accounts/webauthn-p256-signatures',
    destination: `${canonicalDevelopersOrigin}/docs/protocol/transactions/spec-tempo-transaction#signature-types`,
  },
  {
    source: '/sdk/typescript/server',
    destination: `${canonicalDevelopersOrigin}/docs/api/fee-payer`,
  },
  {
    source: '/sdk/typescript/server/handlers',
    destination: `${canonicalDevelopersOrigin}/docs/api/fee-payer`,
  },
  {
    source: '/sdk/typescript/server/handler.feePayer',
    destination: `${canonicalDevelopersOrigin}/docs/api/fee-payer`,
  },
  {
    source: '/sdk/typescript/server/handler.compose',
    destination: `${canonicalDevelopersOrigin}/docs/accounts/fees/fee-sponsorship`,
  },
  {
    source: '/sdk/typescript/server/handler.keyManager',
    destination: `${canonicalDevelopersOrigin}/docs/accounts/authentication/passkeys`,
  },
  { source: '/accounts/server', destination: `${canonicalDevelopersOrigin}/docs/api/fee-payer` },
  {
    source: '/accounts/server/handler.feePayer',
    destination: `${canonicalDevelopersOrigin}/docs/api/fee-payer`,
  },
  {
    source: '/accounts/server/handler.relay',
    destination: `${canonicalDevelopersOrigin}/docs/api/fee-payer`,
  },
  {
    source: '/learn/tempo/receive-policies',
    destination: `${canonicalDevelopersOrigin}/docs/accounts/policies/receive-policies`,
  },
  {
    source: '/docs/learn/tempo/receive-policies',
    destination: `${canonicalDevelopersOrigin}/docs/accounts/policies/receive-policies`,
  },
  {
    source: '/learn/use-cases/agentic-commerce',
    destination: 'https://tempo.com/learn/blockchain-payments/',
  },
  {
    source: '/learn/use-cases/embedded-finance',
    destination: 'https://tempo.com/learn/stablecoin-payments/',
  },
  {
    source: '/learn/use-cases/global-payouts',
    destination: 'https://tempo.com/learn/global-payouts/',
  },
  {
    source: '/learn/use-cases/microtransactions',
    destination: 'https://tempo.com/learn/microtransactions/',
  },
  {
    source: '/learn/use-cases/payroll',
    destination: 'https://tempo.com/learn/stablecoin-payroll/',
  },
  {
    source: '/learn/use-cases/remittances',
    destination: 'https://tempo.com/learn/cross-border-payments/',
  },
  {
    source: '/learn/use-cases/tokenized-deposits',
    destination: 'https://tempo.com/learn/tokenized-deposits/',
  },
  {
    source: '/protocol/tips/tip-1028',
    destination: 'https://tips.sh/1028',
  },
] as const satisfies readonly DocsRouteContract[]

export const routingSmokeCases = {
  canonical: [
    {
      path: '/developers',
      expectedStatus: 200,
    },
    { path: '/developers/get-started', expectedStatus: 200 },
    {
      path: '/developers/docs',
      expectedLocation: canonicalDevelopersOrigin,
      expectedFinalStatus: 200,
    },
    { path: '/developers/docs/quickstart/integrate-tempo', expectedStatus: 200 },
    { path: '/developers/docs/quickstart/developer-tools', expectedStatus: 200 },
    {
      path: '/developers/docs/hosted-services',
      expectedLocation: `${canonicalDevelopersOrigin}/docs/api`,
      expectedFinalStatus: 200,
    },
    {
      path: '/developers/docs/guide/use-accounts/batch-transactions',
      expectedLocation: `${canonicalDevelopersOrigin}/docs/guide/tempo-transaction#batch-calls`,
      expectedFinalStatus: 200,
    },
    {
      path: '/developers/accounts/server/handler.relay',
      expectedLocation: `${canonicalDevelopersOrigin}/docs/api/fee-payer`,
      expectedFinalStatus: 200,
    },
    {
      path: '/developers/learn/use-cases/payroll',
      expectedLocation: 'https://tempo.com/learn/stablecoin-payroll/',
      expectedFinalStatus: 200,
    },
    { path: '/developers/api/og', expectedNonRedirect: true },
  ],
  legacy: [
    { path: '/', expectedLocation: canonicalDevelopersOrigin, expectedFinalStatus: 200 },
    { path: '/docs', expectedLocation: canonicalDevelopersOrigin, expectedFinalStatus: 200 },
    {
      path: '/guide/bridge-usdc-stargate',
      expectedLocation: `${canonicalDevelopersOrigin}/docs/guide/bridge-layerzero`,
      expectedFinalStatus: 200,
    },
    {
      path: '/developer-tools/fee-payer',
      expectedLocation: `${canonicalDevelopersOrigin}/docs/api/fee-payer`,
      expectedFinalStatus: 200,
    },
    {
      path: '/docs/quickstart/integrate-tempo',
      expectedLocation: `${canonicalDevelopersOrigin}/docs/quickstart/integrate-tempo`,
      expectedFinalStatus: 200,
    },
    {
      path: '/guide/use-accounts/batch-transactions',
      expectedLocation: `${canonicalDevelopersOrigin}/docs/guide/tempo-transaction#batch-calls`,
      expectedFinalStatus: 200,
    },
    {
      path: '/accounts/server/handler.relay',
      expectedLocation: `${canonicalDevelopersOrigin}/docs/api/fee-payer`,
      expectedFinalStatus: 200,
    },
    {
      path: '/guide/use-accounts/embed-passkeys',
      expectedLocation: `${canonicalDevelopersOrigin}/docs/accounts/authentication/passkeys`,
      expectedFinalStatus: 200,
    },
    {
      path: '/zones/connect',
      expectedLocation: `${canonicalDevelopersOrigin}/docs/zones/connect`,
      expectedFinalStatus: 200,
    },
    {
      path: '/earn',
      expectedLocation: `${canonicalDevelopersOrigin}/docs/earn`,
      expectedFinalStatus: 200,
    },
    {
      path: '/learn/use-cases/payroll',
      expectedLocation: 'https://tempo.com/learn/stablecoin-payroll/',
      expectedFinalStatus: 200,
    },
  ],
} as const
