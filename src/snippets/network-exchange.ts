import { Addresses } from 'viem/tempo'
import { client, ousd, pathUsd } from './network.config'

// [!region quote]
const quote = await client.dex.getSellQuote({
  tokenIn: ousd,
  tokenOut: pathUsd,
  amountIn: 1_000_000n,
})
// [!endregion quote]

// [!region approve]
await client.token.approveSync({
  token: ousd,
  spender: Addresses.stablecoinDex,
  amount: 1_000_000n,
})
// [!endregion approve]

// [!region swap]
const { receipt } = await client.dex.sellSync({
  tokenIn: ousd,
  tokenOut: pathUsd,
  amountIn: 1_000_000n,
  minAmountOut: (quote * 995n) / 1000n,
})
console.log(receipt.transactionHash)
// [!endregion swap]
