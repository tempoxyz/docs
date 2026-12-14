// [!region setup]
import { tempoModerato } from 'viem/chains'
import { createConfig, http } from 'wagmi'
import { tempoWallet } from 'wagmi/connectors'

export const ousd = '0x20c0000000000000000000006a37DA5C996874BE'
export const pathUsd = '0x20c0000000000000000000000000000000000000'
const chain = tempoModerato.extend({ feeToken: ousd })
export const config = createConfig({
  chains: [chain],
  connectors: [tempoWallet({ feePayer: 'https://sponsor.moderato.tempo.xyz' })],
  transports: { [chain.id]: http() },
})
// [!endregion setup]
