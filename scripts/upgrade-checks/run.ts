/**
 * Runs a network upgrade's feature checks against testnet or mainnet and writes a machine-readable
 * result, so a workflow can run them right after activation and report what works.
 *
 *   pnpm upgrade-checks --upgrade t14 --network testnet [--mode post|pre] [--out <FILE>]
 *
 * - `post` (the default) expects the upgrade's behavior to work. `pre` runs before activation and
 *   expects it to be rejected.
 * - Read-only cases always run. Cases that send transactions fund fresh accounts from the testnet
 *   faucet, or on mainnet from `UPGRADE_CHECKS_PRIVATE_KEY`. Without that key they report blocked.
 * - `TEMPO_RPC_API_KEY` sends RPC through the Tempo API's keyed proxy, as the live E2E tests do.
 * - Writes `upgrade-checks-result.json`, adds a Markdown table to `$GITHUB_STEP_SUMMARY` when set,
 *   and exits 1 when any case fails. Blocked cases don't fail the run.
 */
import { appendFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { type Address, type Chain, isAddress, parseUnits } from 'viem'
import { tempo, tempoModerato } from 'viem/chains'
import { Account, Addresses } from 'viem/tempo'
import { createCheckClient } from './client'
import { t14 } from './t14'
import type { Case, CaseOutcome, Context, Mode, Network, Status, Tx, Upgrade } from './types'

const upgrades: Record<string, Upgrade> = { t14 }

const chains: Record<Network, Chain> = { testnet: tempoModerato, mainnet: tempo }

/** AlphaUSD on testnet, which the faucet sends. pathUSD on mainnet. */
const defaultTokens: Record<Network, Address> = {
  testnet: '0x20c0000000000000000000000000000000000001',
  mainnet: Addresses.pathUsd,
}

const caseTimeoutMs = 180_000

type CaseResult = {
  id: string
  name: string
  area: string
  needsFunds: boolean
  status: Status
  detail: string
  txs: Tx[]
  durationMs: number
}

const { values } = parseArgs({
  options: {
    upgrade: { type: 'string', default: 't14' },
    network: { type: 'string', default: 'testnet' },
    mode: { type: 'string', default: 'post' },
    out: { type: 'string', default: 'upgrade-checks-result.json' },
    only: { type: 'string' },
  },
})

const upgrade = upgrades[values.upgrade.toLowerCase()]
if (!upgrade)
  fatal(`Unknown upgrade "${values.upgrade}". Known: ${Object.keys(upgrades).join(', ')}.`)
if (values.network !== 'testnet' && values.network !== 'mainnet')
  fatal('--network must be testnet or mainnet.')
if (values.mode !== 'pre' && values.mode !== 'post') fatal('--mode must be pre or post.')

const network = values.network as Network
const mode = values.mode as Mode
const chain = chains[network]
const token = (process.env.UPGRADE_CHECKS_TOKEN || defaultTokens[network]) as Address
if (!isAddress(token)) fatal('UPGRADE_CHECKS_TOKEN must be a token address.')

const { client, url: rpcUrl } = createCheckClient({
  chain,
  token,
  apiKey: process.env.TEMPO_RPC_API_KEY || undefined,
})

const explorer = chain.blockExplorers?.default.url
const txUrl = (tx: Tx): Tx => ({ ...tx, url: explorer ? `${explorer}/tx/${tx.hash}` : undefined })

const fund = fundingFor(network)
const ctx: Context = {
  network,
  mode,
  chain,
  client,
  token,
  activation: upgrade.activation[network],
  fund: fund ?? (async () => undefined),
  state: new Map(),
  log: (message) => console.log(`  ${message}`),
}

const startedAt = new Date().toISOString()
const block = await client.getBlockNumber().catch(() => undefined)
const only = values.only?.split(',')
const results: CaseResult[] = []

console.log(
  `${upgrade.name} checks · ${network} (${chain.id}) · ${mode} · block ${block ?? 'unknown'} · ${rpcUrl}`,
)
for (const item of upgrade.cases) {
  if (only && !only.includes(item.id)) continue
  console.log(`\n${item.id}: ${item.name}`)
  const started = Date.now()
  const outcome = await runCase(item)
  const result: CaseResult = {
    id: item.id,
    name: item.name,
    area: item.area,
    needsFunds: item.needsFunds,
    status: outcome.status,
    detail: outcome.detail,
    txs: (outcome.txs ?? []).map(txUrl),
    durationMs: Date.now() - started,
  }
  results.push(result)
  console.log(`  → ${result.status.toUpperCase()}: ${result.detail}`)
  for (const tx of result.txs) console.log(`    ${tx.label}: ${tx.url ?? tx.hash}`)
}

const summary = { pass: 0, fail: 0, blocked: 0 }
for (const result of results) summary[result.status]++
const report = {
  upgrade: upgrade.name,
  network,
  chainId: chain.id,
  mode,
  rpc: rpcUrl,
  block: block === undefined ? null : Number(block),
  startedAt,
  finishedAt: new Date().toISOString(),
  cases: results,
  summary,
}
writeFileSync(values.out, `${JSON.stringify(report, null, 2)}\n`)
console.log(
  `\n${summary.pass} passed, ${summary.fail} failed, ${summary.blocked} blocked · wrote ${values.out}`,
)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown())
process.exit(summary.fail > 0 ? 1 : 0)

async function runCase(item: Case): Promise<CaseOutcome> {
  if (item.modes && !item.modes.includes(mode))
    return { status: 'blocked', detail: `Runs in ${item.modes.join(' and ')} mode only.` }
  if (item.needsFunds && !fund)
    return { status: 'blocked', detail: 'No funded mainnet key: set UPGRADE_CHECKS_PRIVATE_KEY.' }
  const missing = (item.dependsOn ?? []).filter(
    (id) => results.find((result) => result.id === id)?.status !== 'pass',
  )
  if (missing.length > 0)
    return { status: 'blocked', detail: `Needs ${missing.join(', ')} to pass.` }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      item.run(ctx),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Timed out after ${caseTimeoutMs / 1000}s.`)),
          caseTimeoutMs,
        )
      }),
    ])
  } catch (error) {
    return { status: 'fail', detail: errorSummary(error) }
  } finally {
    clearTimeout(timer)
  }
}

/** How funded cases get stablecoins: the testnet faucet, or a transfer from the mainnet key. */
function fundingFor(network: Network): Context['fund'] | undefined {
  if (network === 'testnet')
    return async (address) => {
      const receipts = await client.faucet.fundSync({ account: address })
      const receipt =
        receipts.find((item) =>
          item.logs.some((log) => log.address.toLowerCase() === token.toLowerCase()),
        ) ?? receipts[0]
      return receipt ? { label: 'Faucet', hash: receipt.transactionHash } : undefined
    }
  const privateKey = process.env.UPGRADE_CHECKS_PRIVATE_KEY
  if (!privateKey) return undefined
  const funder = Account.fromSecp256k1(privateKey as `0x${string}`)
  const amount = parseUnits(process.env.UPGRADE_CHECKS_FUND_AMOUNT || '0.2', 6)
  return async (address) => {
    const { receipt } = await client.token.transferSync({
      account: funder,
      amount,
      to: address,
      token,
    })
    return { label: 'Funding', hash: receipt.transactionHash }
  }
}

function errorSummary(error: unknown) {
  if (!(error instanceof Error)) return String(error).slice(0, 400)
  const { shortMessage, details } = error as Error & { shortMessage?: string; details?: string }
  const text = [shortMessage ?? error.message, details].filter(Boolean).join(' · ')
  return text.replace(/\s+/g, ' ').slice(0, 400)
}

function markdown() {
  const icon: Record<Status, string> = { pass: '✅', fail: '❌', blocked: '⏸️' }
  const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ')
  const rows = results.map((result) => {
    const links = result.txs
      .map((tx) => (tx.url ? `[${tx.label}](${tx.url})` : tx.label))
      .join(', ')
    return `| ${icon[result.status]} ${result.status} | ${cell(result.name)} | ${result.area} | ${cell(result.detail)} | ${links} |`
  })
  return [
    `## ${upgrade.name} checks on ${network} (${mode})`,
    '',
    `${summary.pass} passed, ${summary.fail} failed, ${summary.blocked} blocked at block ${block ?? 'unknown'}.`,
    '',
    '| Result | Case | Area | Detail | Transactions |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n')
}

function fatal(message: string): never {
  console.error(message)
  process.exit(2)
}
