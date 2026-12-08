import { describe, expect, it } from 'vitest'
import {
  canSubsidize,
  demoMethods,
  directorySchema,
  linkedRoute,
  quickRoutes,
  quoteFee,
  routeChoices,
  routeDemoHref,
  routeQuoteRequest,
  routeTestRequest,
  subsidizedDelivery,
  type TestRoute,
  toBaseUnits,
} from './routes-test'

const route: TestRoute = {
  id: 'test-route',
  sourceChain: { id: 'eip155:1', name: 'Ethereum', addressFormat: 'hex' },
  destinationChain: { id: 'eip155:4217', name: 'Tempo', addressFormat: 'hex' },
  sourceToken: { tokenKey: 'eip155:1/erc20:source', symbol: 'USDC', decimals: 6 },
  destinationToken: { tokenKey: 'eip155:4217/erc20:destination', symbol: 'USDY', decimals: 18 },
  capabilities: { depositAddress: true, transfer: { modes: ['exactSource'] } },
}
const input = {
  method: 'transfer' as const,
  mode: 'exactSource' as const,
  amount: '1.234567',
  sender: `0x${'1'.repeat(40)}`,
  recipient: `0x${'2'.repeat(40)}`,
  refundAddress: `0x${'3'.repeat(40)}`,
}

describe('route test requests', () => {
  it('converts high-precision amounts without floating point or rounding', () => {
    expect(toBaseUnits('9007199254740993.000001', 6)).toBe('9007199254740993000001')
    expect(toBaseUnits('0.000000000000000001', 18)).toBe('1')
    for (const amount of ['0', '-1', '1e6', '1.0000001', 'NaN']) {
      expect(() => toBaseUnits(amount, 6)).toThrow()
    }
  })
  it('uses destination precision only for an advertised exact-destination transfer', () => {
    expect(() => routeTestRequest(route, { ...input, mode: 'exactDestination' })).toThrow(
      'advertise',
    )
    const supported = {
      ...route,
      capabilities: { transfer: { modes: ['exactDestination' as const] } },
    }
    expect(routeTestRequest(supported, { ...input, mode: 'exactDestination' }).amount).toBe(
      '1234567000000000000',
    )
  })
  it('supports omitted capabilities without inventing transfer support', () => {
    const depositOnly = directorySchema.parse({
      data: [{ ...route, capabilities: { depositAddress: true } }],
      nextCursor: null,
    }).data[0]
    expect(() => routeTestRequest(depositOnly, input)).toThrow('advertise')
    const request = routeTestRequest(depositOnly, { ...input, method: 'depositAddress' })
    expect(request).toMatchObject({
      amount: '1234567',
      refundAddress: input.refundAddress,
      subsidize: false,
    })
    expect(request).not.toHaveProperty('sender')
    expect(request).not.toHaveProperty('mode')
    expect(request).not.toHaveProperty('destinationChain')
  })
  it('rejects incomplete hex addresses and control characters', () => {
    expect(() => routeTestRequest(route, { ...input, recipient: '0x123' })).toThrow('20-byte')
    expect(() => routeTestRequest(route, { ...input, sender: 'a\nb' })).toThrow('sender')
  })
  it('requests 1:1 delivery only where the directory advertises a subsidy', () => {
    const subsidized = { ...route, subsidies: { transfer: true, depositAddress: false } }
    expect(canSubsidize(subsidized, 'transfer', 'exactSource')).toBe(true)
    expect(canSubsidize(subsidized, 'transfer', 'exactDestination')).toBe(false)
    expect(canSubsidize(subsidized, 'depositAddress', 'exactSource')).toBe(false)
    expect(canSubsidize(route, 'transfer', 'exactSource')).toBe(false)
    expect(routeTestRequest(subsidized, { ...input, subsidize: true }).subsidize).toBe(true)
    expect(() =>
      routeTestRequest(subsidized, { ...input, method: 'depositAddress', subsidize: true }),
    ).toThrow('1:1')
    expect(() => routeTestRequest(route, { ...input, subsidize: true })).toThrow('1:1')
  })
  it('sends a speed priority on transfers only, without 1:1 delivery', () => {
    expect(routeTestRequest(route, input)).not.toHaveProperty('priority')
    expect(routeTestRequest(route, { ...input, priority: 'price' })).not.toHaveProperty('priority')
    expect(routeQuoteRequest(route, { ...input, priority: 'speed' })).toMatchObject({
      priority: 'speed',
      subsidize: false,
    })
    const subsidized = { ...route, subsidies: { transfer: true, depositAddress: false } }
    expect(() =>
      routeTestRequest(subsidized, { ...input, priority: 'speed', subsidize: true }),
    ).toThrow('Speed')
    expect(() =>
      routeTestRequest(route, { ...input, method: 'depositAddress', priority: 'speed' }),
    ).toThrow('transfers')
  })
  it('requires Stellar account addresses on Stellar sources', () => {
    const stellar = { id: 'stellar:pubnet', name: 'Stellar', addressFormat: 'strkey' }
    const fromStellar = { ...route, sourceChain: stellar }
    const account = 'GCFIRY65OQE7DFP5KLNS2PF2LVZMUZYJX4OZIEQ36N2IQANUB5XVYOJR'
    expect(routeTestRequest(fromStellar, { ...input, sender: account })).toMatchObject({
      sender: account,
    })
    expect(() => routeTestRequest(fromStellar, input)).toThrow(
      'sender must be a classic Stellar account address (G…).',
    )
    const muxed = 'MCFIRY65OQE7DFP5KLNS2PF2LVZMUZYJX4OZIEQ36N2IQANUB5XVYAAAAAAAAAAAACE3C'
    expect(() => routeTestRequest(fromStellar, { ...input, sender: muxed })).toThrow(
      'sender must be a classic Stellar account address (G…).',
    )
  })
  it('cascades network and asset choices and fills single options', () => {
    const tempo = { id: 'eip155:4217', name: 'Tempo', addressFormat: 'hex' }
    const tron = { id: 'tron:0x2b6653dc', name: 'Tron', addressFormat: 'base58check' }
    const base = { id: 'eip155:8453', name: 'Base', addressFormat: 'hex' }
    const usdt0 = { tokenKey: 'tempo/usdt0', symbol: 'USDT0', decimals: 6 }
    const toTron = {
      ...route,
      id: 'to-tron',
      sourceChain: tempo,
      sourceToken: usdt0,
      destinationChain: tron,
      destinationToken: { tokenKey: 'tron/usdt', symbol: 'USDT', decimals: 6 },
    }
    const toBase = { ...route, id: 'to-base', destinationChain: base }
    const empty = { sourceChain: '', sourceToken: '', destinationChain: '', destinationToken: '' }
    const all = [route, toBase, toTron]
    expect(routeChoices(all, empty).options.sourceChains.map((o) => o.label)).toEqual([
      'Ethereum',
      'Tempo',
    ])
    const fromTempo = routeChoices(all, { ...empty, sourceChain: tempo.id })
    expect(fromTempo.pick).toEqual({
      sourceChain: tempo.id,
      sourceToken: usdt0.tokenKey,
      destinationChain: tron.id,
      destinationToken: 'tron/usdt',
    })
    expect(fromTempo.route?.id).toBe('to-tron')
    const fromEthereum = routeChoices(all, { ...empty, sourceChain: 'eip155:1' })
    expect(fromEthereum.options.destinationChains.map((o) => o.label)).toEqual(['Tempo', 'Base'])
    expect(fromEthereum.route).toBeUndefined()
  })
  it('defaults a Tempo destination to OUSD until the reader picks another asset', () => {
    const ousd = {
      ...route,
      id: 'to-ousd',
      destinationToken: { tokenKey: 'tempo/ousd', symbol: 'OUSD', decimals: 6 },
    }
    const pick = {
      sourceChain: 'eip155:1',
      sourceToken: route.sourceToken.tokenKey,
      destinationChain: 'eip155:4217',
      destinationToken: '',
    }
    expect(routeChoices([route, ousd], pick).route?.id).toBe('to-ousd')
    expect(
      routeChoices([route, ousd], { ...pick, destinationToken: route.destinationToken.tokenKey })
        .route?.id,
    ).toBe('test-route')
    const elsewhere = {
      ...ousd,
      destinationChain: { id: 'eip155:8453', name: 'Base', addressFormat: 'hex' },
    }
    const base = { ...route, id: 'to-base-usdy', destinationChain: elsewhere.destinationChain }
    expect(
      routeChoices([base, elsewhere], { ...pick, destinationChain: 'eip155:8453' }).route,
    ).toBeUndefined()
  })
  it('reads the 1:1 amount a subsidy guarantees and what Tempo covers', () => {
    const deposit = {
      subsidize: true,
      sourceAmount: { baseUnits: '1000000', decimals: 6, formatted: '1' },
      destinationAmount: { baseUnits: '959100', decimals: 6, formatted: '0.9591' },
      destinationAmountMin: { baseUnits: '959100', decimals: 6, formatted: '0.9591' },
    }
    expect(subsidizedDelivery(deposit, 6)).toEqual({ guaranteed: 1_000_000n, covered: 40_900n })
    const transfer = {
      ...deposit,
      sourceAmount: { baseUnits: '1000000000000000000', decimals: 18 },
      destinationAmountRequired: { baseUnits: '999000', decimals: 6 },
    }
    expect(subsidizedDelivery(transfer, 6)).toEqual({ guaranteed: 999_000n, covered: 39_900n })
    expect(subsidizedDelivery({ sourceAmount: { baseUnits: '5', decimals: 18 } }, 6)).toEqual({
      guaranteed: 0n,
      covered: 0n,
    })
  })
  it('shows no fee for a 1:1 quote and the whole gap otherwise', () => {
    const usd = (baseUnits: string, decimals = 6) => ({ baseUnits, decimals, currency: 'USD' })
    const listed = [{ amount: { formatted: '2.810008' }, token: { symbol: 'USDT' } }]
    // Live Tron USDT to OUSD: 10000 sent, 9985.605531 arrives, and the API lists only 2.81.
    const tron = {
      sourceAmount: usd('10000000000'),
      destinationAmount: usd('9985605531'),
      fees: listed,
    }
    expect(quoteFee({ ...tron, subsidize: true }, 'USDT')).toBeUndefined()
    expect(quoteFee({ ...tron, subsidize: false }, 'USDT')).toBe('14.394469 USDT')
    // Amounts in different decimals compare at the finer one.
    expect(
      quoteFee(
        { sourceAmount: usd('1000000000000000000', 18), destinationAmount: usd('999000') },
        'USDC',
      ),
    ).toBe('0.001 USDC')
    expect(quoteFee({ sourceAmount: usd('1000000'), destinationAmount: usd('1000000') })).toBe(
      'None',
    )
    // Between currencies the gap is a rate, so the listed fees show instead.
    const eur = { ...usd('920000'), currency: 'EUR' }
    expect(quoteFee({ sourceAmount: usd('1000000'), destinationAmount: eur, fees: listed })).toBe(
      '2.81 USDT',
    )
    expect(quoteFee({ fees: [] })).toBe('None')
    expect(quoteFee({})).toBe('None')
  })
  it('offers wallet transfers for EVM, Tron, and Stellar sources, and deposits everywhere', () => {
    expect(demoMethods(route)).toEqual(['transfer', 'depositAddress'])
    const tron = { id: 'tron:0x2b6653dc', name: 'Tron', addressFormat: 'base58check' }
    expect(demoMethods({ ...route, sourceChain: tron })).toEqual(['transfer', 'depositAddress'])
    const stellar = { id: 'stellar:pubnet', name: 'Stellar', addressFormat: 'strkey' }
    expect(demoMethods({ ...route, sourceChain: stellar })).toEqual(['transfer', 'depositAddress'])
    // Routes has no signed action for Solana sources, so they fund through deposit addresses.
    const solana = {
      id: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
      name: 'Solana',
      addressFormat: 'base58',
    }
    expect(demoMethods({ ...route, sourceChain: solana })).toEqual(['depositAddress'])
    expect(
      demoMethods({
        ...route,
        sourceChain: solana,
        capabilities: { transfer: { modes: ['exactSource'] } },
      }),
    ).toEqual([])
  })
  it('quotes a deposit address with the recipient and refund address it is created with', () => {
    const deposit = { ...input, method: 'depositAddress' as const }
    expect(routeQuoteRequest(route, deposit)).toEqual({
      amount: '1234567',
      sourceChain: route.sourceChain.id,
      sourceToken: route.sourceToken.tokenKey,
      destinationToken: route.destinationToken.tokenKey,
      recipient: input.recipient,
      refundAddress: input.refundAddress,
      subsidize: false,
    })
    // Several deposit routes only quote with both addresses, so the quote needs them too.
    expect(() => routeQuoteRequest(route, { ...deposit, recipient: '' })).toThrow('recipient')
    expect(() => routeQuoteRequest(route, { ...deposit, refundAddress: '' })).toThrow('refund')
    expect(routeQuoteRequest(route, deposit)).toEqual(routeTestRequest(route, deposit))
    // Transfer quotes need the same sender and recipient as creation.
    expect(() => routeQuoteRequest(route, { ...input, sender: '' })).toThrow('sender')
    expect(routeQuoteRequest(route, input)).toEqual(routeTestRequest(route, input))
  })
  it('links a route to the demo by ID and selects it only while the directory lists it', () => {
    const odd = { ...route, id: 'a&b=c' }
    expect(routeDemoHref(route)).toBe('/docs/routes/test?route=test-route')
    expect(
      linkedRoute([route, odd], new URL(routeDemoHref(odd), 'https://docs.tempo.xyz').search),
    ).toBe(odd)
    expect(linkedRoute([route], '?route=missing')).toBeUndefined()
    expect(linkedRoute([route], '')).toBeUndefined()
  })
})

describe('quickRoutes', () => {
  const make = (id: string, source: string, destination: string, symbol = 'USDC'): TestRoute => ({
    ...route,
    id,
    sourceChain: { id: source, name: source, addressFormat: 'hex' },
    sourceToken: { tokenKey: `${source}/erc20:${symbol}`, symbol, decimals: 6 },
    destinationChain: { id: destination, name: destination, addressFormat: 'hex' },
    destinationToken: { tokenKey: `${destination}/erc20:usdce`, symbol: 'USDC.e', decimals: 6 },
  })
  it('puts Base USDC to Tempo USDC.e first, then routes into Tempo from other networks', () => {
    const routes = [
      make('tempo-to-eth', 'eip155:4217', 'eip155:1'),
      make('eth-usdt', 'eip155:1', 'eip155:4217', 'USDT'),
      make('eth-usdc', 'eip155:1', 'eip155:4217'),
      make('arb', 'eip155:42161', 'eip155:4217'),
      make('base', 'eip155:8453', 'eip155:4217'),
    ]
    expect(quickRoutes(routes).map((r) => r.id)).toEqual(['base', 'eth-usdt', 'arb'])
  })
  it('puts Solana USDC, then Ethereum USDC, to Tempo OUSD after Base', () => {
    const ousd = (id: string, source: string) => ({
      ...make(id, source, 'eip155:4217'),
      destinationToken: { tokenKey: 'eip155:4217/erc20:ousd', symbol: 'OUSD', decimals: 6 },
    })
    const routes = [
      make('eth-usdt', 'eip155:1', 'eip155:4217', 'USDT'),
      make('op', 'eip155:10', 'eip155:4217'),
      make('base', 'eip155:8453', 'eip155:4217'),
      make('solana-usdce', 'solana:mainnet', 'eip155:4217'),
      ousd('solana-ousd', 'solana:mainnet'),
      ousd('eth-ousd', 'eip155:1'),
    ]
    expect(quickRoutes(routes).map((r) => r.id)).toEqual(['base', 'solana-ousd', 'eth-ousd'])
  })
  it('skips routes the demo cannot run and fills from the rest of the directory', () => {
    const solanaTransferOnly = {
      ...make('solana', 'solana:mainnet', 'eip155:4217'),
      capabilities: { transfer: { modes: ['exactSource' as const] } },
    }
    const routes = [solanaTransferOnly, make('out', 'eip155:4217', 'eip155:1')]
    expect(quickRoutes(routes).map((r) => r.id)).toEqual(['out'])
  })
})
