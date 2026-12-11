import type { Address, Chain, Hex } from 'viem'
import type { Client } from './client'

export type Network = 'testnet' | 'mainnet'
/** `pre` runs before activation and expects the new behavior to be rejected. `post` expects it to work. */
export type Mode = 'pre' | 'post'
export type Status = 'pass' | 'fail' | 'blocked'

export type { Client }

/** A transaction a case sent, with the explorer link the runner adds. */
export type Tx = { label: string; hash: Hex; url?: string }

export type CaseOutcome = { status: Status; detail: string; txs?: Tx[] }

export type Context = {
  network: Network
  mode: Mode
  chain: Chain
  client: Client
  /** The stablecoin that pays fees and test payments. */
  token: Address
  /** The upgrade's activation time on this network, in Unix seconds. */
  activation: number
  /** Sends `address` enough of `token` for a few test payments and their fees. */
  fund(address: Address): Promise<Tx | undefined>
  /** Values one case leaves for the cases that depend on it. */
  state: Map<string, unknown>
  log(message: string): void
}

export type Case = {
  id: string
  name: string
  /** The feature the case covers, such as `configurable accounts` or `access keys`. */
  area: string
  /** Whether the case sends transactions, so it needs a funded account. */
  needsFunds: boolean
  /** Modes the case runs in. Defaults to both. */
  modes?: readonly Mode[]
  /** Cases that must pass first, such as the one that registers the account this case uses. */
  dependsOn?: readonly string[]
  run(ctx: Context): Promise<CaseOutcome>
}

export type Upgrade = {
  name: string
  /** Activation time per network, in Unix seconds. */
  activation: Record<Network, number>
  cases: readonly Case[]
}
