'use client'

import { Button, Dialog, Qr, Separator, Spinner } from '@tempoxyz/ds'
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { type Connector, useConfig, useConnectors } from 'wagmi'
import { cx } from 'zyzz'
import LucideCopy from '~icons/lucide/copy'
import LucideDownload from '~icons/lucide/download'
import SimpleWalletConnect from '~icons/simple-icons/walletconnect'
import CoinbaseIcon from '~icons/token-branded/coinbase-background'
import MetaMaskIcon from '~icons/token-branded/metamask'
import PhantomIcon from '~icons/token-branded/phantom-background'
import RabbyIcon from '~icons/token-branded/rabby-background'
import RainbowIcon from '~icons/token-branded/rainbow-background'
import TrustIcon from '~icons/token-branded/trust-background'
import { connectEvmAccount, isDocsConnector } from '../lib/evm-wallets'
import { style, vars as tokens } from '../styles/theme'

// The Routes demo's EVM connect dialog. MetaMask and Coinbase Wallet connect through their own
// wagmi connectors, Phantom and up to two other browser wallets through EIP-6963, and any other
// wallet through a WalletConnect QR code. Without the Phantom extension, its row shows a QR code
// that opens this page in Phantom's in-app browser.

const metaMaskId = 'metaMaskSDK'
const coinbaseId = 'coinbaseWalletSDK'
const walletConnectId = 'walletConnect'
const phantomRdns = 'app.phantom'
/** EIP-6963 wallets listed after Phantom, beyond MetaMask and Coinbase Wallet. */
const maxDiscovered = 2

type Wallet = {
  id: string
  name: string
  icon: ReactNode
  /** Absent for Phantom without its extension, whose row shows a link into Phantom instead. */
  connector?: Connector | undefined
  /** The download page shown under a QR code. */
  download?: string | undefined
  /** The logo in the middle of its QR code, when it differs from the row's icon. */
  arena?: ReactNode | undefined
}
type View =
  | { type: 'list' }
  | { type: 'connecting'; wallet: Wallet }
  | { type: 'qr'; wallet: Wallet; uri?: string | undefined }
  | { type: 'error'; wallet: Wallet; message: string }

export type ConnectedWallet = { connector: Connector; address: string }

/** Opens with 'open' and reports the connected wallet and account, or closes with nothing. */
export function ConnectWalletDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConnect: (wallet: ConnectedWallet) => void
}) {
  const { open, onOpenChange, onConnect } = props
  const config = useConfig()
  const wallets = useDialogWallets()
  const [view, setView] = useState<View>({ type: 'list' })
  // Each attempt has a number, so a connection that resolves after Back or Close is ignored.
  const attempt = useRef(0)

  // Load the SDKs as the dialog opens, so a wallet's popup opens within the click that asked
  // for it and the WalletConnect QR code shows without waiting for its relay.
  useEffect(() => {
    if (!open) return
    for (const connector of wallets.preload) void connector.getProvider().catch(() => {})
  }, [open, wallets.preload])

  useEffect(() => {
    if (open) return
    attempt.current++
    setView({ type: 'list' })
  }, [open])

  const connect = async (wallet: Wallet) => {
    const connector = wallet.connector
    if (!connector) return setView({ type: 'qr', wallet, uri: wallets.phantomLink() })
    const current = ++attempt.current
    setView(
      connector.id === walletConnectId ? { type: 'qr', wallet } : { type: 'connecting', wallet },
    )
    // MetaMask without its extension, and WalletConnect, hand over a URI for a mobile wallet.
    const onMessage = ({ type, data }: { type: string; data?: unknown }) => {
      if (type === 'display_uri' && current === attempt.current && typeof data === 'string')
        setView({ type: 'qr', wallet, uri: data })
    }
    connector.emitter.on('message', onMessage)
    try {
      const address = await connectEvmAccount(config, connector)
      if (current !== attempt.current) return
      onConnect({ connector, address })
      onOpenChange(false)
    } catch (e) {
      if (current !== attempt.current) return
      const error = e as { code?: number; shortMessage?: string; message?: string }
      setView({
        type: 'error',
        wallet,
        message:
          error.code === 4001
            ? 'You declined the request.'
            : (error.shortMessage ?? error.message ?? 'The wallet did not connect.'),
      })
    } finally {
      connector.emitter.off('message', onMessage)
    }
  }
  const back = () => {
    attempt.current++
    setView({ type: 'list' })
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Popup closeButton data-docs-dialog="" size="small">
        {view.type === 'list' ? (
          <>
            <Dialog.Header>
              <Dialog.Title>Connect Wallet</Dialog.Title>
            </Dialog.Header>
            <div {...list()}>
              {wallets.list.map((wallet) => (
                <button
                  key={wallet.id}
                  type="button"
                  onClick={() => void connect(wallet)}
                  {...row()}
                >
                  {wallet.name}
                  <span aria-hidden="true" {...rowIcon()}>
                    {wallet.icon}
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <Dialog.Header layout="centered">
              <Dialog.Nav>
                <Dialog.Back onClick={back} />
              </Dialog.Nav>
              <Dialog.Title>
                {view.type !== 'qr'
                  ? view.wallet.name
                  : view.wallet.id === walletConnectId
                    ? 'Scan with Phone'
                    : `Scan with ${view.wallet.name}`}
              </Dialog.Title>
            </Dialog.Header>
            {view.type === 'qr' ? (
              <QrView view={view} />
            ) : view.type === 'connecting' ? (
              <div {...centered()}>
                <span aria-hidden="true" {...heroIcon()}>
                  {view.wallet.icon}
                </span>
                <p role="status" {...statusText()}>
                  Confirm the connection in {view.wallet.name}.
                </p>
              </div>
            ) : (
              <div {...centered()}>
                <span aria-hidden="true" {...heroIcon()}>
                  {view.wallet.icon}
                </span>
                <p role="alert" {...statusText()}>
                  {view.message}
                </p>
                <Button
                  size="large"
                  variant="secondary"
                  onClick={() => void connect(view.wallet)}
                  {...fullWidth()}
                >
                  Try again
                </Button>
              </div>
            )}
          </>
        )}
      </Dialog.Popup>
    </Dialog.Root>
  )
}

function QrView({ view }: { view: Extract<View, { type: 'qr' }> }) {
  const { wallet, uri } = view
  const touch = useTouchScreen()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2_000)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <div {...centered()}>
      <div {...qrFrame()}>
        {uri ? (
          <Qr
            aria-label={`QR code to connect ${wallet.name}`}
            arena={<span {...arena()}>{wallet.arena ?? wallet.icon}</span>}
            size="medium"
            value={uri}
          />
        ) : (
          <div {...qrPending()}>
            <Spinner aria-label="Loading QR code" />
          </div>
        )}
      </div>
      {!wallet.connector && (
        <p {...statusText()}>Opens this page in Phantom's browser, where you can connect.</p>
      )}
      {uri && touch && (
        // Phones can't scan their own screen, so they open the wallet from the link instead.
        <Button.Link href={uri} size="large" variant="primary" {...fullWidth()}>
          Open {wallet.id === walletConnectId ? 'Wallet' : wallet.name}
        </Button.Link>
      )}
      {wallet.download ? (
        <>
          <Separator {...stretch()}>Don't have the app?</Separator>
          <Button.Link
            href={wallet.download}
            target="_blank"
            rel="noreferrer"
            size="large"
            variant="secondary"
            {...fullWidth()}
          >
            <LucideDownload aria-hidden="true" />
            Get {wallet.name}
          </Button.Link>
        </>
      ) : (
        <>
          <Separator {...stretch()}>or</Separator>
          <Button
            size="large"
            variant="secondary"
            disabled={!uri}
            onClick={() => {
              if (uri) void navigator.clipboard.writeText(uri).then(() => setCopied(true))
            }}
            {...fullWidth()}
          >
            <LucideCopy aria-hidden="true" />
            {copied ? 'Copied' : 'Copy to Clipboard'}
          </Button>
        </>
      )}
    </div>
  )
}

/** The dialog's rows, in order, and the SDK connectors to load as it opens. */
function useDialogWallets() {
  const connectors = useConnectors()
  const byId = (id: string) => connectors.find((c) => c.id === id)
  const metaMask = byId(metaMaskId)
  const coinbase = byId(coinbaseId)
  const walletConnect = byId(walletConnectId)
  const discovered = connectors.filter((c) => c.type === 'injected' && !isDocsConnector(c))
  const phantom = discovered.find((c) => c.id === phantomRdns)
  const others = discovered.filter((c) => c !== phantom).slice(0, maxDiscovered)
  const list: Wallet[] = []
  if (metaMask)
    list.push({
      id: metaMask.id,
      name: 'MetaMask',
      icon: <MetaMaskIcon {...img()} />,
      connector: metaMask,
      download: 'https://metamask.io/download/',
    })
  if (coinbase)
    list.push({
      id: coinbase.id,
      name: 'Coinbase Wallet',
      icon: <CoinbaseIcon {...img()} />,
      connector: coinbase,
    })
  list.push({
    id: phantomRdns,
    name: 'Phantom',
    icon: <PhantomIcon {...img()} />,
    connector: phantom,
    download: 'https://phantom.com/download',
  })
  for (const c of others) {
    // EIP-6963 connectors carry the wallet's announced icon.
    const icon = (c as { icon?: string }).icon
    list.push({
      id: c.id,
      name: c.name,
      icon: icon ? <img src={icon} alt="" {...img()} /> : <WalletGrid />,
      connector: c,
    })
  }
  if (walletConnect)
    list.push({
      id: walletConnect.id,
      name: 'Other Wallets',
      icon: <WalletGrid />,
      arena: (
        <span {...cx(walletConnectTile(), arenaTile())}>
          <SimpleWalletConnect />
        </span>
      ),
      connector: walletConnect,
    })
  const preload = usePreloadList([metaMask, coinbase, walletConnect].filter((c) => !!c))
  // Phantom's universal link opens this page in its in-app browser, which injects Phantom.
  const phantomLink = () =>
    'https://phantom.app/ul/browse/' +
    encodeURIComponent(location.href) +
    '?ref=' +
    encodeURIComponent(location.origin)
  return { list, preload, phantomLink }
}

/** Keeps the preload list's identity while its connectors stay the same. */
function usePreloadList(connectors: Connector[]) {
  const ref = useRef(connectors)
  const key = useRef('')
  const next = connectors.map((c) => c.uid).join()
  if (key.current !== next) {
    key.current = next
    ref.current = connectors
  }
  return ref.current
}

const coarsePointer = '(pointer: coarse)'
/** Whether the reader taps a touch screen, such as a phone, rather than using a mouse. */
function useTouchScreen() {
  return useSyncExternalStore(
    (onChange) => {
      const query = matchMedia(coarsePointer)
      query.addEventListener('change', onChange)
      return () => query.removeEventListener('change', onChange)
    },
    () => matchMedia(coarsePointer).matches,
    () => false,
  )
}

/** Four wallet logos in a square, for Other Wallets. */
function WalletGrid() {
  return (
    <span {...grid()}>
      <span {...walletConnectTile()}>
        <SimpleWalletConnect />
      </span>
      <RainbowIcon {...tile()} />
      <RabbyIcon {...tile()} />
      <TrustIcon {...tile()} />
    </span>
  )
}

const list = style({ display: 'flex', flexDirection: 'column', gap: tokens.spacing['3'] })
const row = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: tokens.spacing['3'],
  width: '100%',
  minHeight: tokens.spacing['16'],
  paddingBlock: tokens.spacing['3'],
  paddingInline: tokens.spacing['5'],
  borderWidth: tokens.borderWidth.none,
  borderRadius: tokens.radius.lg,
  backgroundColor: tokens.color.grayA3,
  color: tokens.color.gray12,
  fontSize: tokens.fontSize.body,
  fontWeight: tokens.fontWeight.medium,
  textAlign: 'start',
  cursor: 'pointer',
  ':focus-visible': {
    outlineWidth: '2px',
    outlineStyle: 'solid',
    outlineColor: tokens.color.gray8,
  },
  '@media (hover: hover)': { ':hover': { backgroundColor: tokens.color.grayA4 } },
  ':active': { backgroundColor: tokens.color.grayA5 },
})
const rowIcon = style({
  display: 'inline-flex',
  flexShrink: 0,
  width: tokens.spacing['9'],
  height: tokens.spacing['9'],
})
const img = style({
  display: 'block',
  width: '100%',
  height: '100%',
  borderRadius: tokens.radius.sm,
})
const grid = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gap: tokens.spacing['0_5'],
  width: '100%',
  height: '100%',
})
const tile = style({
  display: 'block',
  width: '100%',
  height: '100%',
  borderRadius: tokens.radius.xs,
})
const walletConnectTile = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: tokens.radius.xs,
  // design-exception: WalletConnect's brand blue behind its monochrome logo.
  backgroundColor: '#3b99fc !custom',
  color: tokens.color.white,
  fontSize: tokens.fontSize.micro,
})
const arenaTile = style({
  width: '100%',
  height: '100%',
  borderRadius: tokens.radius.sm,
  fontSize: tokens.fontSize.title,
})
const centered = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: tokens.spacing['4'],
  textAlign: 'center',
})
const heroIcon = style({
  display: 'inline-flex',
  width: tokens.spacing['16'],
  height: tokens.spacing['16'],
})
const statusText = style({
  margin: tokens.spacing['0'],
  color: tokens.color.gray11,
  fontSize: tokens.fontSize.sm,
})
const qrFrame = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '100%',
  padding: tokens.spacing['5'],
  borderWidth: tokens.borderWidth.hairline,
  borderStyle: 'solid',
  borderColor: tokens.color.grayA5,
  borderRadius: tokens.radius.lg,
  boxSizing: 'border-box',
})
const qrPending = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  // design-exception: Holds the medium QR code's 240px square while the URI loads.
  width: '15rem !custom',
  // design-exception: Matches the medium QR code's 240px height.
  height: '15rem !custom',
})
const arena = style({
  display: 'flex',
  width: '100%',
  height: '100%',
  padding: tokens.spacing['1'],
  boxSizing: 'border-box',
})
const stretch = style({ alignSelf: 'stretch' })
const fullWidth = style({ alignSelf: 'stretch' })
