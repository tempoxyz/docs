import { createClient, http, parseUnits } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { tempoModerato } from 'viem/chains'
import { Actions } from 'viem/tempo'
import { expectDemoSuccess } from './helpers'
import { expect, test } from './live'

const ousd = '0x20c0000000000000000000006a37da5c996874be'

// The demo buys 10 OUSD from the testnet orderbook, which can run out of sell orders.
// Place one from a new faucet-funded account so the swap has liquidity.
async function placeOusdSellOrder() {
  const key = process.env.TEMPO_RPC_API_KEY?.trim()
  const client = createClient({
    account: privateKeyToAccount(generatePrivateKey()),
    chain: tempoModerato,
    // Same authenticated endpoint as installAuthenticatedRpc, to avoid the anonymous per-IP limit.
    transport: key
      ? http(`https://api.tempo.xyz/rpc/${tempoModerato.id}`, {
          fetchOptions: { headers: { authorization: `Bearer ${key}` } },
        })
      : http(),
  })
  await Actions.faucet.fundSync(client, { account: client.account })
  await Actions.dex.placeSync(client, {
    amount: parseUnits('100', 6),
    tick: 0,
    token: ousd,
    type: 'sell',
  })
}

test('executing swaps', async ({ page }) => {
  test.setTimeout(180000)

  await page.goto('/docs/guide/stablecoin-dex/executing-swaps')

  // Step 1: Sign in
  const signUpButton = page.getByRole('button', { name: 'Sign in' }).first()
  await expect(signUpButton).toBeVisible({ timeout: 90000 })
  await signUpButton.click()

  await expect(page.getByRole('button', { name: 'Sign out' }).first()).toBeVisible({
    timeout: 30000,
  })

  // Step 2: Add funds
  const addFundsButton = page.getByRole('button', { name: 'Add funds' }).first()
  await expect(addFundsButton).toBeVisible()
  await addFundsButton.click()

  await expectDemoSuccess(page, page.getByRole('button', { name: 'Add more funds' }).first())

  // Step 3: Execute a swap (Buy OUSD with pathUSD)
  await placeOusdSellOrder()

  const buyButton = page.getByRole('button', { name: 'Buy' }).first()
  await expect(buyButton).toBeVisible()
  await buyButton.click()

  // Wait for swap receipt
  await expectDemoSuccess(page, page.getByRole('link', { name: 'View receipt' }))
})
