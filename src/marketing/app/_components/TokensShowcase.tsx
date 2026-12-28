'use client'

import { Fragment, useState } from 'react'
import { cx as composeStyles } from 'zyzz'
import FeatureDiagram from '../diagrams/_components/FeatureDiagram'
import type { FeatureDiagramSpec } from '../diagrams/_lib/featureDiagram'
import Button from './Button'
import CodeWindow, { type CodeVariant } from './CodeWindow'
import EdgeMarkers from './EdgeMarkers'
import ModeToggle, { type ShowcaseMode } from './ModeToggle'
import { panelFadeClass } from './panelFade'
import Reveal from './Reveal'
import * as ui from './TokensShowcase.recipes'

const VISUAL_HEIGHT = 'lg:h-[424px]'
const CODE_HEIGHT = 'max-h-[390px]'
const DIAGRAM_CONTAINER = ui.tokensShowcaseStateState().className
const SHOWCASE_HEIGHT = 'lg:min-h-[560px]'

type Row = {
  title: string
  desc: string
  href: string
  spec: FeatureDiagramSpec
  panelTitle: string
  variants: CodeVariant[]
}

const rows: Row[] = [
  {
    title: 'Plugged into liquidity by default',
    desc: 'TIP-20 tokens are tradable on an enshrined DEX with efficient liquidity.',
    href: '/docs/guide/stablecoin-dex/executing-swaps',
    spec: {
      kind: 'dex',
      input: { accent: 1, label: 'USDC', detail: '' },
      resolver: { accent: 2, label: 'pathUSD', detail: 'QUOTE TOKEN' },
      output: { accent: 2, label: 'USDT', detail: '' },
      asks: [0.45, 0.7, 0.95],
      bids: [0.9, 0.65, 0.4],
      bookLabel: 'ENSHRINED DEX',
      caption: '',
    },
    panelTitle: 'stablecoin-swap',
    variants: [
      {
        lang: 'TypeScript',
        code: [
          'import { parseUnits } from "viem";',
          'import { client } from "./viem.config";',
          '',
          'const ousd = "0x20c0000000000000000000006a37DA5C996874BE";',
          'const pathUsd = "0x20c0000000000000000000000000000000000000";',
          'const amountIn = parseUnits("100", 6);',
          'const minAmountOut = parseUnits("99.50", 6);',
          '',
          'const { receipt } = await client.dex.sellSync({',
          '  tokenIn: ousd,',
          '  tokenOut: pathUsd,',
          '  amountIn,',
          '  minAmountOut,',
          '});',
        ],
        highlight: ['client.dex.sellSync'],
      },
      {
        lang: 'Solidity',
        code: [
          'IStablecoinDex dex = IStablecoinDex(',
          '    0xdec0000000000000000000000000000000000000',
          ');',
          '',
          'uint128 amountIn = 100e6;',
          'uint128 quote = dex.quoteSwapExactAmountIn(',
          '    OUSD,',
          '    PATH_USD,',
          '    amountIn',
          ');',
          '',
          'uint128 minOut = (quote * 995) / 1000;',
          'uint128 amountOut = dex.swapExactAmountIn(',
          '    OUSD,',
          '    PATH_USD,',
          '    amountIn,',
          '    minOut',
          ');',
        ],
        highlight: ['quoteSwapExactAmountIn', 'swapExactAmountIn'],
      },
      {
        lang: 'CLI',
        code: [
          'DEX=0xdec0000000000000000000000000000000000000',
          'AMOUNT_IN=100000000',
          'MIN_PATH_USD_OUT=99500000',
          '',
          'cast send "$DEX" \\',
          '  "swapExactAmountIn(address,address,uint128,uint128)(uint128)" \\',
          '  "$OUSD" "$PATH_USD" "$AMOUNT_IN" "$MIN_PATH_USD_OUT" \\',
          '  --tempo.fee-token "$OUSD" \\',
          '  --rpc-url "$TEMPO_RPC_URL" \\',
          '  --private-key "$PRIVATE_KEY"',
        ],
        highlight: ['swapExactAmountIn', '--tempo.fee-token'],
      },
    ],
  },
  {
    title: 'Policies enforce compliance',
    desc: 'Policies can enforce sender, recipient, and token rules for compliance.',
    href: '/docs/guide/issuance/manage-stablecoin#configure-transfer-policies',
    spec: {
      kind: 'gate',
      dest: 1,
      destLabel: 'demoUSD',
      destSub: 'TIP-403 POLICY',
      sources: [
        { accent: 0, label: 'ALLOWED SENDER', detail: 'ON WHITELIST' },
        { accent: 2, label: 'APPROVED PAYEE', detail: 'POLICY OK' },
        { accent: 3, label: 'BLOCKED ADDRESS', detail: 'ON BLACKLIST', blocked: true },
      ],
    },
    panelTitle: 'policy',
    variants: [
      {
        lang: 'TypeScript',
        code: [
          'import { client } from "./tempo";',
          '',
          '// One registry entry, enforced on every transfer',
          'const { policyId } = await client.policy.createSync({',
          '  type: "blacklist",',
          '  addresses: [blocked],',
          '});',
          '',
          'await client.token.changeTransferPolicySync({',
          '  token: demoUsd,',
          '  policyId,',
          '});',
        ],
        highlight: ['client.policy.createSync', 'changeTransferPolicySync'],
      },
      {
        lang: 'Rust',
        code: [
          'use tempo_alloy::contracts::precompiles::{ITIP20, ITIP403Registry};',
          '',
          'let registry = ITIP403Registry::new(TIP403_REGISTRY, provider);',
          'let policy_id = registry',
          '    .createPolicyWithAccounts(admin, PolicyType::BLACKLIST, vec![blocked])',
          '    .send()',
          '    .await?;',
          '',
          'let token = ITIP20::new(demo_usd, provider);',
          'token.changeTransferPolicyId(policy_id).send().await?;',
        ],
        highlight: ['createPolicyWithAccounts', 'changeTransferPolicyId'],
      },
      {
        lang: 'CLI',
        code: [
          'cast send 0x403c000000000000000000000000000000000000 \\',
          '  "createPolicyWithAccounts(address,uint8,address[])" \\',
          '  "$ADMIN" 1 "[$BLOCKED]" \\',
          '  --tempo.fee-token 0x20c0000000000000000000006a37DA5C996874BE \\',
          '  --rpc-url "$TEMPO_RPC_URL" \\',
          '  --private-key "$PRIVATE_KEY"',
          '',
          'cast send "$DEMO_USD" "changeTransferPolicyId(uint64)" "$POLICY_ID" \\',
          '  --tempo.fee-token 0x20c0000000000000000000006a37DA5C996874BE \\',
          '  --rpc-url "$TEMPO_RPC_URL" \\',
          '  --private-key "$PRIVATE_KEY"',
        ],
        highlight: ['createPolicyWithAccounts', 'changeTransferPolicyId'],
      },
    ],
  },
  {
    title: 'Optional memos for reconciliation',
    desc: 'Attach invoice IDs to transfers and reconcile payments onchain.',
    href: '/docs/guide/payments/transfer-memos',
    spec: {
      kind: 'memo',
      paymentLabel: 'PAYMENT',
      amount: '125.00 demoUSD',
      amountAccent: 2,
      memoLabel: 'MEMO',
      memoValue: 'INV-12345',
      memoAccent: 0,
      explorerLabel: 'EXPLORER',
      fields: [
        { label: 'TX', barW: 92 },
        { label: 'FROM / TO', barW: 64 },
        { label: 'AMOUNT', value: '125.00' },
        { label: 'MEMO', value: 'INV-12345', highlight: true },
      ],
      caption: 'RECONCILE BY REFERENCE ONCHAIN',
    },
    panelTitle: 'memo',
    variants: [
      {
        lang: 'TypeScript',
        code: [
          'import { parseUnits, stringToHex, pad } from "viem";',
          'import { client } from "./tempo";',
          '',
          '// A 32-byte reference travels with the transfer',
          'const memo = pad(stringToHex("INV-12345"), { size: 32 });',
          '',
          'const { receipt } = await client.token.transferSync({',
          '  token: demoUsd,',
          '  to: merchant,',
          '  amount: parseUnits("125", 6),',
          '  memo,',
          '});',
        ],
        highlight: ['memo,'],
      },
      {
        lang: 'Rust',
        code: [
          'use alloy::primitives::{B256, U256};',
          'use tempo_alloy::contracts::precompiles::ITIP20;',
          '',
          'let memo = B256::right_padding_from(b"INV-12345");',
          'let token = ITIP20::new(demo_usd, provider);',
          '',
          'token',
          '    .transferWithMemo(merchant, U256::from(125_000_000), memo)',
          '    .send()',
          '    .await?;',
        ],
        highlight: ['transferWithMemo', 'memo'],
      },
      {
        lang: 'CLI',
        code: [
          'MEMO=$(cast format-bytes32-string "INV-12345")',
          '',
          'cast send "$DEMO_USD" \\',
          '  "transferWithMemo(address,uint256,bytes32)" \\',
          '  "$MERCHANT" 125000000 "$MEMO" \\',
          '  --rpc-url "$TEMPO_RPC_URL" \\',
          '  --private-key "$PRIVATE_KEY"',
        ],
        highlight: ['transferWithMemo', 'MEMO'],
      },
    ],
  },
] satisfies Row[]

function VisualMock({ active }: { active: Row }) {
  return (
    // Bleed over the visual column padding so the diagram sets the full frame.
    <div className={`${VISUAL_HEIGHT} ${ui.visualMockLayout().className} `}>
      <FeatureDiagram spec={active.spec} containerClassName={DIAGRAM_CONTAINER} />
    </div>
  )
}

export default function TokensShowcase() {
  const [active, setActive] = useState(0)
  const [mode, setMode] = useState<ShowcaseMode>('visual')
  const selectRow = (index: number) => {
    if (index !== active) {
      setActive(index)
    }
  }

  return (
    <section>
      {/* Mirror of TransactionsShowcase: content column first in the DOM so
          mobile stacks heading-first, reversed on desktop so the visual sits
          on the left. */}
      <Reveal className={` ${ui.reveal().className} ${SHOWCASE_HEIGHT} ${ui.reveal2().className} `}>
        <EdgeMarkers wideOnly />
        <div {...ui.tokensShowcaseLayout()}>
          <h2 {...ui.tokensShowcaseHeading()}>Stablecoin-native tokens.</h2>
          <div {...ui.tokensShowcaseLayout2()}>
            {rows.map((row, i) => (
              <button
                key={row.title}
                type="button"
                onMouseEnter={() => selectRow(i)}
                onFocus={() => selectRow(i)}
                onClick={() => selectRow(i)}
                aria-pressed={active === i}
                {...composeStyles(
                  ui.tokensShowcaseButton({ className: 'group' }),
                  !!(active === i) && ui.tokensShowcaseButton2(),
                  !(active === i) && ui.tokensShowcaseButton3(),
                )}
              >
                <span>
                  <span {...ui.tokensShowcaseText()}>{row.title}</span>
                  <span {...ui.tokensShowcaseText2()}>{row.desc}</span>
                </span>
                <span
                  aria-hidden="true"
                  {...composeStyles(
                    ui.tokensShowcaseText3(),
                    !!(active === i) && ui.tokensShowcaseText4(),
                    !(active === i) && ui.tokensShowcaseText5(),
                  )}
                />
              </button>
            ))}
          </div>
          <div {...ui.tokensShowcaseLayout3()}>
            <Button href="/docs/protocol/tip20/overview" variant="primary">
              Explore TIP-20
            </Button>
            <Button href="/developers/docs/guide/issuance/create-a-stablecoin" arrow>
              Create a stablecoin
            </Button>
          </div>
        </div>

        <div {...ui.tokensShowcaseLayout4()}>
          <div {...ui.tokensShowcaseLayout5()}>
            <ModeToggle mode={mode} setMode={setMode} />
          </div>
          <div {...ui.tokensShowcaseLayout6()}>
            {rows.map((row, i) => (
              <Fragment key={row.title}>
                <div
                  inert={!(i === active && mode === 'visual')}
                  className={panelFadeClass(i === active && mode === 'visual')}
                >
                  <VisualMock active={row} />
                </div>
                <div
                  inert={!(i === active && mode === 'code')}
                  className={`${panelFadeClass(i === active && mode === 'code')} ${ui.tokensShowcaseLayout7().className} `}
                >
                  <CodeWindow
                    title={row.panelTitle}
                    variants={row.variants}
                    heightClassName={CODE_HEIGHT}
                  />
                </div>
              </Fragment>
            ))}
          </div>
        </div>
      </Reveal>
    </section>
  )
}
