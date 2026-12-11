/**
 * T14 feature checks: configurable accounts (TIP-1107, TIP-1113), configurable access keys
 * (TIP-1111), and admin access key removal (TIP-1137). Each case follows the Accounts docs and
 * demos, such as `src/components/guides/account-sandbox-testnet.ts`.
 */
import {
  type Address,
  erc20Abi,
  formatUnits,
  type Hex,
  isAddressEqual,
  keccak256,
  parseUnits,
  toHex,
  zeroHash,
} from 'viem'
import { generatePrivateKey, privateKeyToAddress } from 'viem/accounts'
import { Abis, Account, AccountConfig, Actions, Addresses, Expiry, P256 } from 'viem/tempo'
import type { Client } from './client'
import type { Case, CaseOutcome, Context, Tx, Upgrade } from './types'

type RootAccount = ReturnType<typeof Account.fromSecp256k1>
type AccessKeyAccount = ReturnType<typeof Account.fromP256>

/** A configurable account and the keys of its signers, as an app would keep them. */
type Team = {
  address: Address
  config: AccountConfig.Config
  keys: Record<string, RootAccount>
}

const usd = (value: string) => parseUnits(value, 6)
const newKey = () => Account.fromSecp256k1(generatePrivateKey())
const randomAddress = () => privateKeyToAddress(generatePrivateKey())
const tx = (label: string, hash: Hex): Tx => ({ label, hash })
const pass = (detail: string, txs?: Tx[]): CaseOutcome => ({ status: 'pass', detail, txs })
const fail = (detail: string, txs?: Tx[]): CaseOutcome => ({ status: 'fail', detail, txs })

/** Rebuild the account from its saved configuration with `approvers` attached, as the docs' `openAccount` does. */
function open(team: Team, approvers: readonly RootAccount[]) {
  const { config } = team
  const owners = config.owners.map(({ owner, weight }) => ({
    owner: approvers.find((key) => isAddressEqual(key.address, owner)) ?? owner,
    weight,
  }))
  if (config.version === 0n)
    return Account.fromConfig({
      address: 'infer',
      owners,
      salt: config.salt,
      threshold: config.threshold,
    })
  return Account.fromConfig({
    address: team.address,
    owners,
    salt: config.salt,
    threshold: config.threshold,
    version: config.version,
  })
}

/** Errors that mean the check couldn't reach the chain, not that the chain rejected it. */
const transportError =
  /fetch failed|HTTP request failed|timed? ?out|ECONNRESET|socket hang up|429|rate limit/i

/** Precompile errors Viem reports only by selector. */
const errorSelectors: Record<string, string> = {
  '0xaa4bc69a': 'UnknownFunctionSelector',
}

/** Wrapper messages that say a call failed without saying why. */
const genericError =
  /^(Missing or invalid parameters|Invalid parameters were provided|Transaction creation failed|An internal error|RPC Request failed|Execution reverted for an unknown reason|Encoded error signature|The contract function "\w+" reverted\.|execution reverted$)/i

/** The messages along an error's cause chain, outermost first. */
function errorParts(error: unknown) {
  const parts: string[] = []
  const seen = new Set<unknown>()
  let cause = error
  while (cause instanceof Error && !seen.has(cause)) {
    seen.add(cause)
    const { shortMessage, details } = cause as Error & { shortMessage?: string; details?: string }
    for (const part of [shortMessage, details])
      if (part && !parts.includes(part)) parts.push(part.replace(/\s+/g, ' '))
    cause = cause.cause
  }
  if (parts.length === 0) parts.push(String(error))
  return parts
}

function errorText(error: unknown) {
  return errorParts(error).join(' · ')
}

/** The most specific reason for a rejection, for a report. */
function reason(error: unknown) {
  const parts = errorParts(error)
  const text = parts.join(' · ')
  const selector = Object.keys(errorSelectors).find((item) => text.includes(item))
  if (selector) return `${errorSelectors[selector]} (${selector})`
  // A node's error details name the rule, such as "multisig signature weight below threshold".
  const specific = parts.find((part) => !genericError.test(part))
  return (specific ?? parts[0] ?? '').slice(0, 240)
}

/**
 * Runs `send` and reports whether Tempo rejected it. A transport failure rethrows, so it fails the
 * case instead of counting as a rejection. With `pattern`, only a matching rejection counts.
 */
async function rejection<T>(send: () => Promise<T>, pattern?: RegExp) {
  try {
    const value = await send()
    return { rejected: false as const, value }
  } catch (error) {
    const text = errorText(error)
    if (process.env.UPGRADE_CHECKS_DEBUG) console.log(`  rejected: ${text}`)
    if (transportError.test(text) && !pattern?.test(text)) throw error
    return { rejected: true as const, matched: pattern ? pattern.test(text) : true, text, error }
  }
}

async function commitmentOf(client: Client, account: Address) {
  return (await client.accounts.getConfigCommitment({ account })).toLowerCase()
}

/** The balance in base units. */
async function balanceOf(ctx: Context, account: Address) {
  return ctx.client.readContract({
    address: ctx.token,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [account],
  })
}

/**
 * Prepares a 0.01 payment from the account with no keys attached, so signers can approve it on
 * separate devices ([Signing Thresholds](/docs/accounts/policies/signing-thresholds)).
 */
async function prepareTransfer(ctx: Context, team: Team, recipient: Address) {
  // Viem's types don't accept `calls` with a configurable account here, though the request works.
  const request = await ctx.client.prepareTransactionRequest({
    account: open(team, []),
    calls: [Actions.token.transfer.call({ amount: usd('0.01'), to: recipient, token: ctx.token })],
  } as never)
  return request as Record<string, unknown>
}

/** Funds an address and returns the funding transaction for the report. */
async function funded(ctx: Context, address: Address, txs: Tx[]) {
  const funding = await ctx.fund(address)
  if (funding) txs.push(funding)
  if ((await balanceOf(ctx, address)) === 0n) throw new Error(`Funding left ${address} empty.`)
}

const cases: Case[] = [
  {
    id: 'chain-head',
    name: 'Chain head is past activation',
    area: 'network',
    needsFunds: false,
    async run(ctx) {
      const [chainId, block] = await Promise.all([ctx.client.getChainId(), ctx.client.getBlock()])
      if (chainId !== ctx.chain.id)
        return fail(`RPC answers chain ${chainId}, not ${ctx.chain.id}.`)
      const seconds = Number(block.timestamp) - ctx.activation
      const when = `Block ${block.number} at ${new Date(Number(block.timestamp) * 1000).toISOString()}`
      const offset = `${Math.round(Math.abs(seconds) / 60)} min ${seconds >= 0 ? 'after' : 'before'} activation (${ctx.activation})`
      if (ctx.mode === 'post')
        return seconds >= 0
          ? pass(`${when}, ${offset}.`)
          : fail(`${when} is ${offset}. Run post checks after activation.`)
      return seconds < 0
        ? pass(`${when}, ${offset}.`)
        : fail(`${when} is ${offset}. Pre checks expect a chain before activation.`)
    },
  },
  {
    id: 'precompiles',
    name: 'Account precompiles answer',
    area: 'configurable accounts',
    needsFunds: false,
    async run(ctx) {
      const targets = {
        configurableAccount: Addresses.configurableAccount,
        signatureVerifier: Addresses.signatureVerifier,
        accountKeychain: Addresses.accountKeychain,
      }
      const codes = await Promise.all(
        (Object.entries(targets) as [string, Address][]).map(async ([name, address]) => {
          const code = await ctx.client.getCode({ address })
          return [name, Boolean(code && code !== '0x')] as const
        }),
      )
      const detail = codes
        .map(([name, has]) => `${name} ${has ? 'has code' : 'no code'}`)
        .join(', ')
      // The configurable account precompile answers getConfigCommitment only once T14 is active.
      const call = await rejection(() =>
        ctx.client.readContract({
          address: Addresses.configurableAccount,
          abi: Abis.configurableAccount,
          functionName: 'getConfigCommitment',
          args: [randomAddress()],
        }),
      )
      const answers = !call.rejected && call.value === zeroHash
      const summary = `${detail}. getConfigCommitment ${answers ? 'answers' : `doesn't answer (${call.rejected ? reason(call.error) : String(call.value)})`}.`
      if (ctx.mode === 'post') return answers ? pass(summary) : fail(summary)
      return answers ? fail(`${summary} Expected no answer before activation.`) : pass(summary)
    },
  },
  {
    id: 'verify-signature',
    name: 'Signature verifier checks a 2-of-3 approval',
    area: 'configurable accounts',
    needsFunds: false,
    async run(ctx) {
      // An account that hasn't sent a transaction yet verifies against its first signers.
      const [a, b, c] = [newKey(), newKey(), newKey()]
      const account = Account.fromConfig({
        address: 'infer',
        owners: [
          { owner: a, weight: 1 },
          { owner: b, weight: 1 },
          { owner: c.address, weight: 1 },
        ],
        threshold: 2,
      })
      const hash = keccak256(toHex(`tempo upgrade checks ${Date.now()}`))
      const signature = await account.sign({ hash })
      const verify = (address: Address) =>
        rejection(() => ctx.client.accounts.verifyHash({ account: address, hash, signature }))
      const own = await verify(account.address)
      if (ctx.mode === 'pre')
        return own.rejected
          ? pass(`verifyConfigurableAccount is unavailable: ${reason(own.error)}`)
          : fail(`verifyConfigurableAccount answered ${own.value} before activation.`)
      if (own.rejected) return fail(`verifyConfigurableAccount reverted: ${reason(own.error)}`)
      if (own.value !== true)
        return fail('verifyConfigurableAccount returned false for its own signers.')
      const other = await verify(
        Account.fromConfig({ address: 'infer', owners: [newKey()], threshold: 1 }).address,
      )
      if (!other.rejected && other.value === true)
        return fail('verifyConfigurableAccount accepted the approval for another account.')
      return pass(
        `Returns true for ${account.address} (2 of 3 approvals) and ${other.rejected ? 'reverts' : 'false'} for another account.`,
      )
    },
  },
  {
    id: 'create-2of3',
    name: 'Create and register a 2-of-3 configurable account',
    area: 'configurable accounts',
    needsFunds: true,
    async run(ctx) {
      const [a, b, c] = [newKey(), newKey(), newKey()]
      const initial = Account.fromConfig({
        address: 'infer',
        owners: [a, b, c].map((key) => ({ owner: key.address, weight: 1 })),
        threshold: 2,
      })
      const team: Team = { address: initial.address, config: initial.config, keys: { a, b, c } }
      const txs: Tx[] = []
      await funded(ctx, team.address, txs)
      const recipient = randomAddress()
      // The first transaction registers the account. Signers A and B approve it.
      const send = await rejection(() =>
        ctx.client.token.transferSync({
          account: open(team, [a, b]),
          amount: usd('0.01'),
          to: recipient,
          token: ctx.token,
        }),
      )
      if (ctx.mode === 'pre')
        return send.rejected
          ? pass(
              `Tempo rejected the configurable account's first transaction: ${reason(send.error)}`,
              txs,
            )
          : fail('A configurable account transaction succeeded before activation.', [
              ...txs,
              tx('Payment', send.value.receipt.transactionHash),
            ])
      if (send.rejected) return fail(`First payment failed: ${reason(send.error)}`, txs)
      txs.push(tx('Register and pay (A + B)', send.value.receipt.transactionHash))
      const commitment = await commitmentOf(ctx.client, team.address)
      if (commitment !== AccountConfig.getCommitment(team.config).toLowerCase())
        return fail(
          `Stored commitment ${commitment} doesn't match the account's configuration.`,
          txs,
        )
      ctx.state.set('team', team)
      return pass(
        `Registered ${team.address} (3 signers, threshold 2). Its commitment matches the configuration.`,
        txs,
      )
    },
  },
  {
    id: 'approve-2-of-2',
    name: 'Payment approved by 2 signers on separate devices succeeds',
    area: 'configurable accounts',
    needsFunds: true,
    modes: ['post'],
    dependsOn: ['create-2of3'],
    async run(ctx) {
      const team = ctx.state.get('team') as Team
      const { b, c } = team.keys
      const recipient = randomAddress()
      // The app prepares the payment with no keys attached. B and C approve it separately.
      const request = await prepareTransfer(ctx, team, recipient)
      const approvals = [
        await ctx.client.signTransaction({ ...request, account: b } as never),
        await ctx.client.signTransaction({ ...request, account: c } as never),
      ]
      const receipt = await ctx.client.sendTransactionSync({
        ...request,
        signatures: approvals,
      } as never)
      const balance = await balanceOf(ctx, recipient)
      if (balance !== usd('0.01')) return fail(`Recipient holds ${balance} base units, not 10000.`)
      return pass('B and C approved on separate devices. The recipient got 0.01.', [
        tx('Payment (B + C)', receipt.transactionHash),
      ])
    },
  },
  {
    id: 'below-threshold',
    name: 'One approval below the threshold is rejected',
    area: 'configurable accounts',
    needsFunds: true,
    modes: ['post'],
    dependsOn: ['create-2of3'],
    async run(ctx) {
      const team = ctx.state.get('team') as Team
      const recipient = randomAddress()
      const request = await prepareTransfer(ctx, team, recipient)
      const approval = await ctx.client.signTransaction({
        ...request,
        account: team.keys.a,
      } as never)
      const send = await rejection(
        () => ctx.client.sendTransactionSync({ ...request, signatures: [approval] } as never),
        // Testnet's RPC reports it as "invalid transaction signature"; the B + C case shows the same
        // flow passes with enough approvals.
        /below threshold|weight|invalid transaction signature/i,
      )
      if (!send.rejected)
        return fail('Tempo accepted a payment with 1 of 2 approvals.', [
          tx('Payment (A only)', (send.value as { transactionHash: Hex }).transactionHash),
        ])
      if (!send.matched) return fail(`Rejected for another reason: ${reason(send.error)}`)
      if ((await balanceOf(ctx, recipient)) !== 0n) return fail('The recipient received funds.')
      return pass(`Tempo rejected 1 of 2 approvals: ${reason(send.error)}`)
    },
  },
  {
    id: 'replace-signer',
    name: 'Replace a signer at the same address',
    area: 'configurable accounts',
    needsFunds: true,
    modes: ['post'],
    dependsOn: ['create-2of3'],
    async run(ctx) {
      const team = ctx.state.get('team') as Team
      const { a, b, c } = team.keys
      const d = newKey()
      const nextConfig = {
        owners: team.config.owners.map((entry) =>
          isAddressEqual(entry.owner, c.address)
            ? { owner: d.address, weight: entry.weight }
            : entry,
        ),
        threshold: team.config.threshold,
      }
      const receipt = await ctx.client.writeContractSync({
        account: open(team, [a, b]),
        ...Actions.accounts.updateConfig.call({ currentConfig: team.config, nextConfig }),
        throwOnReceiptRevert: true,
      } as never)
      const txs = [tx('Replace C with D (A + B)', receipt.transactionHash)]
      const updated: Team = {
        address: team.address,
        config: AccountConfig.update(team.config, nextConfig),
        keys: { a, b, d },
      }
      const commitment = await commitmentOf(ctx.client, team.address)
      if (commitment !== AccountConfig.getCommitment(updated.config).toLowerCase())
        return fail(`Stored commitment ${commitment} doesn't match the updated configuration.`, txs)
      const pay = await ctx.client.token.transferSync({
        account: open(updated, [a, d]),
        amount: usd('0.01'),
        to: randomAddress(),
        token: ctx.token,
      })
      if (!isAddressEqual(pay.receipt.from, team.address))
        return fail(`The payment came from ${pay.receipt.from}, not the same address.`, txs)
      txs.push(tx('Payment (A + new signer D)', pay.receipt.transactionHash))
      // The replaced signer, with the configuration from before the update, can't approve any more.
      const stale = await rejection(() =>
        ctx.client.token.transferSync({
          account: open(team, [a, c]),
          amount: usd('0.01'),
          to: randomAddress(),
          token: ctx.token,
        }),
      )
      if (!stale.rejected) {
        txs.push(tx('Payment (A + removed C)', stale.value.receipt.transactionHash))
        return fail('The removed signer still approved a payment.', txs)
      }
      ctx.state.set('team', updated)
      return pass(
        `D replaced C at ${team.address} (version ${updated.config.version}). A + D paid. A + removed C was rejected: ${reason(stale.error)}`,
        txs,
      )
    },
  },
  {
    id: 'upgrade-in-place',
    name: 'Upgrade a single-key account in place',
    area: 'account upgrade',
    needsFunds: true,
    async run(ctx) {
      const original = newKey()
      const backup = randomAddress()
      const txs: Tx[] = []
      await funded(ctx, original.address, txs)
      const owners = [
        { owner: original.address, weight: 1 },
        { owner: backup, weight: 1 },
      ]
      // A Tempo transaction with a fee token: without one the upgrade reverts with PrimitiveRootRequired.
      const receipt = await ctx.client.writeContractSync({
        account: original,
        ...Actions.accounts.upgrade.call({ owners, threshold: 1 }),
        feeToken: ctx.token,
        throwOnReceiptRevert: true,
      } as never)
      txs.push(tx('upgradeAccount', receipt.transactionHash))
      const expected = AccountConfig.fromUpgrade(original.address, { owners, threshold: 1 })
      const commitment = await commitmentOf(ctx.client, original.address)
      const direct = await rejection(
        () =>
          ctx.client.token.transferSync({
            account: original,
            amount: usd('0.01'),
            to: randomAddress(),
            token: ctx.token,
          }),
        /RootKeyRetired|root key retired|root key of 0x[0-9a-f]+ is retired/i,
      )
      if (!direct.rejected)
        txs.push(tx('Payment (original key)', direct.value.receipt.transactionHash))
      if (ctx.mode === 'pre') {
        if (BigInt(commitment) !== 0n)
          return fail('The upgrade recorded a configuration before activation.', txs)
        if (direct.rejected) return fail(`The original key can't pay: ${reason(direct.error)}`, txs)
        return pass(
          'The upgrade transaction left the account unchanged. The original key still pays.',
          txs,
        )
      }
      if (commitment !== AccountConfig.getCommitment(expected).toLowerCase())
        return fail(`Stored commitment ${commitment} doesn't match the upgrade configuration.`, txs)
      if (!direct.rejected)
        return fail('The original key still signs directly after the upgrade.', txs)
      if (!direct.matched)
        return fail(`Original key rejected for another reason: ${reason(direct.error)}`, txs)
      const upgraded = Account.fromConfig({
        address: original.address,
        owners: [original, backup],
        salt: expected.salt,
        threshold: 1,
        version: expected.version,
      })
      const pay = await ctx.client.token.transferSync({
        account: upgraded,
        amount: usd('0.01'),
        to: randomAddress(),
        token: ctx.token,
      })
      txs.push(tx('Payment (as configurable account)', pay.receipt.transactionHash))
      return pass(
        `${original.address} upgraded in place. The original key alone was rejected (${reason(direct.error)}). The same key approving as a signer paid.`,
        txs,
      )
    },
  },
  {
    id: 'access-key-within-limit',
    name: 'Authorize a scoped access key and spend within its limit',
    area: 'access keys',
    needsFunds: true,
    modes: ['post'],
    dependsOn: ['replace-signer'],
    async run(ctx) {
      const team = ctx.state.get('team') as Team
      const account = open(team, [team.keys.a, team.keys.b])
      const accessKey = Account.fromP256(P256.randomPrivateKey(), { access: account })
      const recipient = randomAddress()
      // The configurable account's signers authorize the key. Its first payment carries the authorization.
      const keyAuthorization = await ctx.client.accessKey.signAuthorization({
        account,
        accessKey,
        expiry: Expiry.hours(1),
        limits: [{ token: ctx.token, limit: usd('0.05'), period: 0 }],
        scopes: [
          { address: ctx.token, recipients: [recipient], selector: 'transfer(address,uint256)' },
        ],
      } as never)
      const { receipt } = await ctx.client.token.transferSync({
        account: accessKey,
        amount: usd('0.02'),
        keyAuthorization,
        to: recipient,
        token: ctx.token,
      } as never)
      const txs = [tx('Authorize key and pay 0.02', receipt.transactionHash)]
      const { remaining } = await ctx.client.accessKey.getRemainingLimit({
        account: team.address,
        accessKey,
        token: ctx.token,
      })
      // The key pays its network fee in the same stablecoin, which also counts against the limit.
      const fee = usd('0.03') - remaining
      if (fee < 0n || fee > usd('0.01'))
        return fail(`Remaining limit is ${remaining} base units, expected 0.03 less the fee.`, txs)
      if ((await balanceOf(ctx, recipient)) !== usd('0.02'))
        return fail('The recipient did not receive 0.02.', txs)
      ctx.state.set('accessKey', { accessKey, recipient, remaining })
      return pass(
        `The key paid 0.02 of its 0.05 limit to its allowed recipient. ${formatUnits(remaining, 6)} remains after its ${formatUnits(fee, 6)} fee.`,
        txs,
      )
    },
  },
  {
    id: 'access-key-over-limit',
    name: 'Access key spend above its limit is rejected',
    area: 'access keys',
    needsFunds: true,
    modes: ['post'],
    dependsOn: ['access-key-within-limit'],
    async run(ctx) {
      const team = ctx.state.get('team') as Team
      const {
        accessKey,
        recipient,
        remaining: before,
      } = ctx.state.get('accessKey') as {
        accessKey: AccessKeyAccount
        recipient: Address
        remaining: bigint
      }
      const send = await rejection(
        () =>
          ctx.client.token.transferSync({
            account: accessKey,
            amount: usd('0.04'),
            to: recipient,
            token: ctx.token,
          }),
        /SpendingLimitExceeded|spending limit/i,
      )
      if (!send.rejected)
        return fail(`The key spent 0.04 with ${formatUnits(before, 6)} left.`, [
          tx('Payment over limit', send.value.receipt.transactionHash),
        ])
      if (!send.matched) return fail(`Rejected for another reason: ${reason(send.error)}`)
      const { remaining } = await ctx.client.accessKey.getRemainingLimit({
        account: team.address,
        accessKey,
        token: ctx.token,
      })
      if (remaining !== before)
        return fail(`Remaining limit changed from ${before} to ${remaining}.`)
      return pass(`Tempo rejected 0.04 with ${formatUnits(before, 6)} left: ${reason(send.error)}`)
    },
  },
  {
    id: 'admin-key-rejected',
    name: 'New admin access key is rejected',
    area: 'admin access keys',
    needsFunds: true,
    async run(ctx) {
      const owner = newKey()
      const keyId = randomAddress()
      const txs: Tx[] = []
      await funded(ctx, owner.address, txs)
      const send = await rejection(() =>
        ctx.client.writeContractSync({
          account: owner,
          address: Addresses.accountKeychain,
          abi: Abis.accountKeychain,
          functionName: 'authorizeAdminKey',
          args: [keyId, 0, zeroHash],
          throwOnReceiptRevert: true,
        } as never),
      )
      if (!send.rejected)
        txs.push(tx('authorizeAdminKey', (send.value as { transactionHash: Hex }).transactionHash))
      const isAdmin = await ctx.client.readContract({
        address: Addresses.accountKeychain,
        abi: Abis.accountKeychain,
        functionName: 'isAdminKey',
        args: [owner.address, keyId],
      })
      if (ctx.mode === 'pre')
        return !send.rejected && isAdmin
          ? pass('authorizeAdminKey still works before activation.', txs)
          : fail(
              `authorizeAdminKey failed before activation: ${send.rejected ? reason(send.error) : 'not recorded'}`,
              txs,
            )
      if (!send.rejected) return fail('Tempo accepted a new admin access key.', txs)
      if (isAdmin) return fail('isAdminKey reports the key as an admin key.', txs)
      return pass(`Tempo rejected authorizeAdminKey: ${reason(send.error)}`, txs)
    },
  },
]

export const t14: Upgrade = {
  name: 'T14',
  activation: { testnet: 1_795_532_400, mainnet: 1_796_742_000 },
  cases,
}
