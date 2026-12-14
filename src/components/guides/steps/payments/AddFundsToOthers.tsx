'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import * as React from 'react'
import type { Address, Chain, Client, Transport } from 'viem'
import { isAddress, parseUnits } from 'viem'
import { mnemonicToAccount } from 'viem/accounts'
import { Actions } from 'viem/tempo'
import { useBlockNumber, useClient, useConnection } from 'wagmi'
import { Hooks } from 'wagmi/tempo'
import { Button, ExplorerAccountLink, Step } from '../../Demo'
import * as form from '../../form.recipes'
import { paymentToken } from '../../tokens'
import type { DemoStepProps } from '../types'
import * as ui from './AddFundsToOthers.recipes'

export function AddFundsToOthers(props: DemoStepProps) {
  const { stepNumber = 2, last = false } = props
  const { address } = useConnection()
  const queryClient = useQueryClient()
  const [fundAddress, setFundAddress] = React.useState<string | undefined>(undefined)

  // Initialize fundAddress with connected wallet address (only once)
  React.useEffect(() => {
    if (address && fundAddress === undefined) {
      setFundAddress(address)
    }
  }, [address, fundAddress])

  const targetAddress = fundAddress
  const isValidTarget = targetAddress && isAddress(targetAddress)

  const { data: balance, refetch: balanceRefetch } = Hooks.token.useGetBalance({
    account: targetAddress as Address | undefined,
    token: paymentToken,
  })
  const { data: blockNumber } = useBlockNumber({
    query: {
      enabled: Boolean(address && (!balance || balance.amount < 0)),
      refetchInterval: 1_500,
    },
  })
  React.useEffect(() => {
    balanceRefetch()
  }, [blockNumber])
  const client = useClient()
  const fundAccount = useMutation({
    async mutationFn() {
      if (!isValidTarget) throw new Error('valid target address not found')
      if (!client) throw new Error('client not found')

      let receipts = null
      if (import.meta.env.VITE_TEMPO_ENV !== 'localnet')
        receipts = await Actions.faucet.fundSync(client as unknown as Client<Transport, Chain>, {
          account: targetAddress as Address,
        })
      else {
        const result = await Actions.token.transferSync(
          client as unknown as Client<Transport, Chain>,
          {
            account: mnemonicToAccount(
              'test test test test test test test test test test test junk',
            ),
            amount: parseUnits('10000', 6),
            to: targetAddress as Address,
            token: paymentToken,
          },
        )
        receipts = [result.receipt]
      }
      await new Promise((resolve) => setTimeout(resolve, 400))
      queryClient.refetchQueries({ queryKey: ['getBalance'] })
      return receipts
    },
  })

  const active = React.useMemo(() => {
    // If this is the last step, simply has to be logged in
    if (last) return true

    // If this is an intermediate step, also needs to not have succeeded
    return !fundAccount.isSuccess
  }, [fundAccount.isSuccess, last])

  const actions = React.useMemo(() => {
    if (balance && balance.amount > 0n && fundAccount.isSuccess)
      return (
        <Button
          disabled={!isValidTarget || fundAccount.isPending}
          variant="default"
          className={form.actionButton().className}
          onClick={() => fundAccount.mutate()}
          type="button"
        >
          {fundAccount.isPending ? 'Adding funds' : 'Add more funds'}
        </Button>
      )
    return (
      <Button
        disabled={!isValidTarget || fundAccount.isPending}
        variant={isValidTarget ? 'accent' : 'default'}
        className={form.actionButton().className}
        type="button"
        onClick={() => fundAccount.mutate()}
      >
        {fundAccount.isPending ? 'Adding funds' : 'Add funds'}
      </Button>
    )
  }, [
    isValidTarget,
    balance,
    fundAccount.isPending,
    fundAccount.isSuccess,
    fundAccount.mutate,
    fundAccount,
  ])

  return (
    <Step
      testnetOnly
      active={active}
      completed={fundAccount.isSuccess}
      actions={actions}
      error={fundAccount.error}
      number={stepNumber}
      title="Add testnet funds to an address."
    >
      <div {...form.stepBody()}>
        <div {...form.stepRail()}>
          <div {...ui.addFundsToOthersLayout3()}>
            <label {...form.label()} htmlFor="fundAddress">
              Address to fund
            </label>
            <input
              {...ui.addFundsToOthersInput()}
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              id="fundAddress"
              name="fundAddress"
              placeholder="0x..."
              value={fundAddress ?? ''}
              onChange={(event) => setFundAddress(event.target.value)}
              disabled={fundAccount.isPending}
            />
          </div>
          {fundAccount.isSuccess && isValidTarget && (
            <ExplorerAccountLink address={targetAddress} label="View transfers" tab="transfers" />
          )}
        </div>
      </div>
    </Step>
  )
}
