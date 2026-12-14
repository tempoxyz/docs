'use client'

import * as React from 'react'
import { parseUnits } from 'viem'
import { useConnection, useConnectionEffect } from 'wagmi'
import { Hooks } from 'wagmi/tempo'
import { Step } from '../../Demo'
import * as form from '../../form.recipes'
import { ousd, pathUsd } from '../../tokens'
import type { DemoStepProps } from '../types'
import { BuySwap } from './BuySwap'
import * as ui from './MakeSwaps.recipes'
import { SellSwap } from './SellSwap'

export function MakeSwaps({ stepNumber, last = false }: DemoStepProps) {
  const { address } = useConnection()
  const [buyCompleted, setBuyCompleted] = React.useState(false)
  const [sellCompleted, setSellCompleted] = React.useState(false)

  const { data: ousdMetadata } = Hooks.token.useGetMetadata({
    token: ousd,
  })
  const { data: pathUsdMetadata } = Hooks.token.useGetMetadata({
    token: pathUsd,
  })
  const { data: ousdBalance } = Hooks.token.useGetBalance({
    account: address,
    token: ousd,
  })
  const { data: pathUsdBalance } = Hooks.token.useGetBalance({
    account: address,
    token: pathUsd,
  })

  const active = React.useMemo(() => {
    return (
      !!address &&
      (ousdBalance?.amount ?? 0n) > parseUnits('11', ousdMetadata?.decimals || 6) &&
      (pathUsdBalance?.amount ?? 0n) > parseUnits('11', pathUsdMetadata?.decimals || 6)
    )
  }, [address, ousdBalance, pathUsdBalance, ousdMetadata?.decimals, pathUsdMetadata?.decimals])

  const completed = buyCompleted && sellCompleted

  useConnectionEffect({
    onDisconnect() {
      setBuyCompleted(false)
      setSellCompleted(false)
    },
  })

  return (
    <Step
      testnetOnly
      active={active && (last ? true : !completed)}
      completed={completed}
      number={stepNumber}
      title="Make Swaps"
    >
      {(active || completed) && (
        <div {...form.stepBody()}>
          <div {...form.stepRail()}>
            <div {...ui.makeSwapsLayout3()}>
              <BuySwap onSuccess={() => setBuyCompleted(true)} />
              <SellSwap onSuccess={() => setSellCompleted(true)} />
            </div>
          </div>
        </div>
      )}
    </Step>
  )
}
