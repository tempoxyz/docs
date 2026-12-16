import { z } from 'zod'

const chain = z.object({
  id: z.string().min(1),
  name: z.string(),
  addressFormat: z.string(),
})
const token = z.object({
  tokenKey: z.string().min(1),
  symbol: z.string(),
  decimals: z.number().int().min(0).max(36),
})
export const routeSchema = z.object({
  id: z.string().min(1),
  sourceChain: chain,
  destinationChain: chain,
  sourceToken: token,
  destinationToken: token,
  capabilities: z.object({
    depositAddress: z.boolean().optional(),
    transfer: z.object({ modes: z.array(z.enum(['exactSource', 'exactDestination'])) }).nullish(),
  }),
  subsidies: z
    .object({ depositAddress: z.boolean().optional(), transfer: z.boolean().optional() })
    .nullish(),
})
export const directorySchema = z.object({
  data: z.array(routeSchema),
  nextCursor: z.string().nullable(),
})
export type TestRoute = z.infer<typeof routeSchema>
export type TestMethod = 'transfer' | 'depositAddress'
export type TestMode = 'exactSource' | 'exactDestination'
/** What a transfer quote optimizes for: the best guaranteed amount, or a faster route at near-best terms. */
export type TestPriority = 'price' | 'speed'

export type RoutePick = {
  sourceChain: string
  sourceToken: string
  destinationChain: string
  destinationToken: string
}
type Option = { value: string; label: string }
const unique = (options: Option[]) => [...new Map(options.map((o) => [o.value, o])).values()]
const only = (options: Option[]) => (options.length === 1 ? options[0].value : '')
const isTempo = (chainId: string) => /^eip155:(4217|42431)$/.test(chainId)
/** On Tempo, OUSD is the default destination asset when the route offers it. */
const preferred = (chainId: string, options: Option[]) =>
  (isTempo(chainId) && options.find((o) => o.label === 'OUSD')?.value) || ''

/**
 * Cascade source network → asset → destination network → asset, filling single-option steps and
 * defaulting a Tempo destination to OUSD until the reader picks another asset.
 */
export function routeChoices(routes: TestRoute[], pick: RoutePick) {
  const sourceChains = unique(
    routes.map((r) => ({ value: r.sourceChain.id, label: r.sourceChain.name })),
  )
  const sourceChain = pick.sourceChain || only(sourceChains)
  const fromChain = routes.filter((r) => r.sourceChain.id === sourceChain)
  const sourceTokens = unique(
    fromChain.map((r) => ({ value: r.sourceToken.tokenKey, label: r.sourceToken.symbol })),
  )
  const sourceToken = pick.sourceToken || only(sourceTokens)
  const fromToken = fromChain.filter((r) => r.sourceToken.tokenKey === sourceToken)
  const destinationChains = unique(
    fromToken.map((r) => ({ value: r.destinationChain.id, label: r.destinationChain.name })),
  )
  const destinationChain = pick.destinationChain || only(destinationChains)
  const toChain = fromToken.filter((r) => r.destinationChain.id === destinationChain)
  const destinationTokens = unique(
    toChain.map((r) => ({ value: r.destinationToken.tokenKey, label: r.destinationToken.symbol })),
  )
  const destinationToken =
    pick.destinationToken ||
    only(destinationTokens) ||
    preferred(destinationChain, destinationTokens)
  return {
    options: { sourceChains, sourceTokens, destinationChains, destinationTokens },
    pick: { sourceChain, sourceToken, destinationChain, destinationToken },
    route: toChain.find((r) => r.destinationToken.tokenKey === destinationToken),
  }
}

type Quantity = { baseUnits?: string; decimals?: number }
const inDecimals = (value: unknown, decimals: number) => {
  const { baseUnits, decimals: from = decimals } = (value ?? {}) as Quantity
  if (!baseUnits) return undefined
  const units = BigInt(baseUnits)
  return from >= decimals
    ? units / 10n ** BigInt(from - decimals)
    : units * 10n ** BigInt(decimals - from)
}
/**
 * The amount a subsidized quote guarantees, in destination base units. Transfer quotes state it as
 * `destinationAmountRequired`; deposit quotes do not, and normalized 1:1 means the source amount.
 */
export function subsidizedDelivery(data: Record<string, unknown>, decimals: number) {
  const guaranteed =
    inDecimals(data.destinationAmountRequired, decimals) ?? inDecimals(data.sourceAmount, decimals)
  if (guaranteed === undefined) return undefined
  const routed = inDecimals(data.destinationAmount, decimals)
  return {
    guaranteed,
    covered: routed !== undefined && guaranteed > routed ? guaranteed - routed : 0n,
  }
}

type QuoteFee = {
  amount?: { baseUnits?: string; decimals?: number; formatted?: string }
  token?: { symbol?: string }
}
const feeDigits = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 })
const feeValue = ({ baseUnits, decimals, formatted }: NonNullable<QuoteFee['amount']>) =>
  formatted !== undefined
    ? Number(formatted)
    : baseUnits !== undefined && decimals !== undefined
      ? Number(baseUnits) / 10 ** decimals
      : undefined

type Amount = { baseUnits?: string; decimals?: number; currency?: string }
const exact = (units: bigint, decimals: number) => {
  const digits = units.toString().padStart(decimals + 1, '0')
  const fraction = digits.slice(digits.length - decimals).replace(/0+$/, '')
  return fraction
    ? `${digits.slice(0, digits.length - decimals)}.${fraction}`
    : digits.slice(0, -decimals || undefined)
}

/**
 * The quote's one fee line. A subsidized quote delivers 1:1, so it shows none. Otherwise the fee is
 * the whole gap between what is sent and what arrives, so the lines add up: the API's `fees` list
 * leaves out deductions already taken from `destinationAmount`, such as conversion. Routes between
 * currencies have no such gap, so they show the listed fees instead.
 */
export function quoteFee(data: Record<string, unknown>, sourceSymbol?: string) {
  if (data.subsidize === true) return undefined
  const sent = (data.sourceAmount ?? {}) as Amount
  const received = (data.destinationAmount ?? {}) as Amount
  if (
    sent.baseUnits &&
    received.baseUnits &&
    sent.decimals !== undefined &&
    received.decimals !== undefined &&
    sent.currency &&
    sent.currency === received.currency
  ) {
    const decimals = Math.max(sent.decimals, received.decimals)
    const scale = (amount: Amount) =>
      BigInt(amount.baseUnits as string) * 10n ** BigInt(decimals - (amount.decimals as number))
    const gap = scale(sent) - scale(received)
    if (gap <= 0n) return 'None'
    return [exact(gap, decimals), sourceSymbol].filter(Boolean).join(' ')
  }
  return listedFees(data)
}

/** The fees the API lists, added up per token, such as `0.0001006 ETH`. */
function listedFees(data: Record<string, unknown>) {
  const fees = Array.isArray(data.fees) ? (data.fees as QuoteFee[]) : []
  const totals = new Map<string, number | undefined>()
  for (const fee of fees) {
    const symbol = fee.token?.symbol ?? ''
    const value = fee.amount ? feeValue(fee.amount) : undefined
    const total = totals.has(symbol) ? totals.get(symbol) : 0
    totals.set(symbol, total === undefined || value === undefined ? undefined : total + value)
  }
  if (totals.size === 0) return 'None'
  return [...totals]
    .map(([symbol, total]) =>
      [total === undefined ? '—' : feeDigits.format(total), symbol].filter(Boolean).join(' '),
    )
    .join(' + ')
}

export function toBaseUnits(amount: string, decimals: number): string {
  if (!/^\d+(\.\d+)?$/.test(amount)) throw new Error('Enter a positive decimal amount.')
  const [whole, fraction = ''] = amount.split('.')
  if (fraction.length > decimals)
    throw new Error(`This token supports at most ${decimals} decimals.`)
  const units = BigInt(whole + fraction.padEnd(decimals, '0'))
  if (units <= 0n) throw new Error('The amount must be greater than zero.')
  return units.toString()
}

function address(value: string, format: string, label: string) {
  const trimmed = value.trim()
  // biome-ignore lint/suspicious/noControlCharactersInRegex: reject control bytes in generated requests.
  if (!trimmed || /[\s\x00-\x1f]/.test(trimmed)) throw new Error(`Enter a ${label} address.`)
  if (format === 'hex' && !/^0x[\da-fA-F]{40}$/.test(trimmed)) {
    throw new Error(`${label} must be a 0x-prefixed, 20-byte address.`)
  }
  if (format === 'base58check' && !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(trimmed)) {
    throw new Error(`${label} must be a Tron Base58Check address.`)
  }
  if (format === 'base58' && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) {
    throw new Error(`${label} must be a source-network Base58 address.`)
  }
  // Routes takes classic Stellar accounts for senders and refunds, never muxed (M…) addresses.
  if (format === 'strkey' && !/^G[A-Z2-7]{55}$/.test(trimmed)) {
    throw new Error(`${label} must be a classic Stellar account address (G…).`)
  }
  return trimmed
}

/** Funding methods the demo can run: wallet transfers need a source network it can sign on. */
export function demoMethods(route: TestRoute): TestMethod[] {
  const methods: TestMethod[] = []
  // The demo signs transfers on EVM networks, Tron, and Stellar; Solana funds through deposit addresses.
  if (
    route.capabilities.transfer?.modes.length &&
    /^(eip155|tron|stellar):/.test(route.sourceChain.id)
  )
    methods.push('transfer')
  if (route.capabilities.depositAddress) methods.push('depositAddress')
  return methods
}

/** A link that opens the demo with this route selected. Only the route ID goes in the URL. */
export function routeDemoHref(route: TestRoute) {
  return `/docs/routes/test?${new URLSearchParams({ route: route.id })}`
}

/** The route a demo link selects, if the directory still lists it. */
export function linkedRoute(routes: TestRoute[], search: string) {
  const id = new URLSearchParams(search).get('route')
  return id ? routes.find((route) => route.id === id) : undefined
}

/** Subsidized 1:1 delivery applies to deposit addresses and exact-source transfers only. */
export function canSubsidize(route: TestRoute, method: TestMethod, mode: TestMode) {
  return method === 'transfer'
    ? mode === 'exactSource' && !!route.subsidies?.transfer
    : !!route.subsidies?.depositAddress
}

type RouteInput = {
  method: TestMethod
  mode: TestMode
  amount: string
  sender: string
  recipient: string
  refundAddress: string
  subsidize?: boolean
  priority?: TestPriority
}

/** Fields every quote and creation shares, after checking the route supports the request. */
function pricing(route: TestRoute, input: RouteInput) {
  const { method, mode } = input
  if (input.subsidize && !canSubsidize(route, method, mode)) {
    throw new Error('This route does not offer 1:1 delivery for that funding method.')
  }
  if (input.priority === 'speed' && method !== 'transfer') {
    throw new Error('Only transfers can prioritize speed.')
  }
  if (input.priority === 'speed' && input.subsidize) {
    throw new Error('Speed priority cannot be combined with 1:1 delivery.')
  }
  if (method === 'depositAddress' && !route.capabilities.depositAddress) {
    throw new Error('This route does not support deposit addresses.')
  }
  if (method === 'transfer' && !route.capabilities.transfer?.modes.includes(mode)) {
    throw new Error('This route does not advertise that transfer mode.')
  }
  const fixedToken =
    method === 'transfer' && mode === 'exactDestination'
      ? route.destinationToken
      : route.sourceToken
  return {
    amount: toBaseUnits(input.amount, fixedToken.decimals),
    sourceChain: route.sourceChain.id,
    sourceToken: route.sourceToken.tokenKey,
    destinationToken: route.destinationToken.tokenKey,
    subsidize: !!input.subsidize,
  }
}

/**
 * Quote parameters. Transfer quotes need the sender and recipient; deposit-address quotes price
 * the route alone, so their recipient and refund address are only asked for at creation.
 */
/**
 * Quotes use the creation inputs. The API lists a deposit quote's recipient and refund address as
 * optional, but several deposit routes (Ethereum, Polygon, BNB, Tron) only quote with them.
 */
export function routeQuoteRequest(route: TestRoute, input: RouteInput) {
  return routeTestRequest(route, input)
}

/** The creation request body. */
export function routeTestRequest(route: TestRoute, input: RouteInput) {
  const common = {
    ...pricing(route, input),
    recipient: address(input.recipient, route.destinationChain.addressFormat, 'recipient'),
  }
  return input.method === 'transfer'
    ? {
        ...common,
        destinationChain: route.destinationChain.id,
        mode: input.mode,
        // Price is the API default, so only a speed choice is sent.
        ...(input.priority === 'speed' && { priority: input.priority }),
        sender: address(input.sender, route.sourceChain.addressFormat, 'sender'),
      }
    : {
        ...common,
        refundAddress: address(input.refundAddress, route.sourceChain.addressFormat, 'refund'),
      }
}

/**
 * Up to `limit` routes the demo can run, offered as one-click starts: Base USDC to Tempo USDC.e
 * first, then Solana USDC and Ethereum USDC to Tempo OUSD, then other routes into Tempo, one per
 * source network where possible.
 */
export function quickRoutes(routes: TestRoute[], limit = 3) {
  const rank = (route: TestRoute) => {
    if (!isTempo(route.destinationChain.id)) return 4
    if (route.sourceToken.symbol !== 'USDC') return 3
    const [source, destination] = [route.sourceChain.id, route.destinationToken.symbol]
    if (source === 'eip155:8453' && destination === 'USDC.e') return 0
    if (source.startsWith('solana:') && destination === 'OUSD') return 1
    return source === 'eip155:1' && destination === 'OUSD' ? 2 : 3
  }
  const ranked = routes
    .filter((route) => demoMethods(route).length > 0)
    .map((route, index) => ({ route, index }))
    .sort((a, b) => rank(a.route) - rank(b.route) || a.index - b.index)
    .map(({ route }) => route)
  const sources = new Set<string>()
  const varied = ranked.filter((route) => {
    if (sources.has(route.sourceChain.id)) return false
    sources.add(route.sourceChain.id)
    return true
  })
  return [...varied, ...ranked.filter((route) => !varied.includes(route))].slice(0, limit)
}
