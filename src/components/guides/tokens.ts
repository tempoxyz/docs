export const pathUsd = '0x20c0000000000000000000000000000000000000'
export const ousd = '0x20c0000000000000000000006a37da5c996874be'

const tempoEnv = import.meta.env.VITE_TEMPO_ENV

/** Testnet (Moderato) has OUSD. Devnet has no OUSD, so devnet and localnet builds use pathUSD, which every Tempo network has. */
export const isModerato = tempoEnv !== 'localnet' && tempoEnv !== 'devnet'

/** The stablecoin the guide demos send and pay fees in: OUSD on testnet, pathUSD on devnet and localnet. */
export const paymentToken = isModerato ? ousd : pathUsd

export const paymentTokenSymbol = isModerato ? 'OUSD' : 'pathUSD'
