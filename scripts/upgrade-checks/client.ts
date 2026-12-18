import { type Address, type Chain, http } from 'viem'
import { createClient } from 'viem/tempo'
import { tempoApiRpcUrl } from '../../e2e/rpc'

/**
 * A Tempo client for the checks. With `apiKey` (`TEMPO_RPC_API_KEY`), RPC goes through the Tempo
 * API's keyed proxy, as the live E2E tests do. Only the header carries the key, so `url` is safe to log.
 */
export function createCheckClient(options: { chain: Chain; token: Address; apiKey?: string }) {
  const { chain, token, apiKey } = options
  const url = apiKey ? tempoApiRpcUrl(chain.id) : chain.rpcUrls.default.http[0]
  const client = createClient({
    chain,
    feeToken: token,
    transport: http(url, {
      fetchOptions: apiKey ? { headers: { authorization: `Bearer ${apiKey}` } } : undefined,
      retryCount: 2,
      timeout: 30_000,
    }),
  })
  return { client, url }
}

export type Client = ReturnType<typeof createCheckClient>['client']
