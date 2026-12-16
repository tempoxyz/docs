import path from 'node:path'
import react from '@vitejs/plugin-react'
import { Instance } from 'prool'
import Icons from 'unplugin-icons/vite'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import mkcert from 'vite-plugin-mkcert'
import { zyzz } from 'zyzz/vite'
import { graphiteRelatedDocsPlugin } from './scripts/graphite-related-docs-plugin'
import { vocsSkipLinkPlugin } from './scripts/vocs-skip-link-plugin'
import { vocsWithZyzz } from './scripts/zyzz-mdx-resources'
import { deployEnvironment } from './src/lib/deploy-environment'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  for (const key of Object.keys(env)) {
    if (!(key in process.env)) process.env[key] = env[key]
  }

  const useHttp = process.env.CI === 'true' || process.env.VITE_USE_HTTP === 'true'
  return {
    // Gzip-size reporting compresses every output just for the build log.
    build: { reportCompressedSize: !process.env.CI },
    define: {
      'import.meta.env.DOCS_DEPLOY_ENV': JSON.stringify(deployEnvironment() ?? ''),
      'import.meta.env.DOCS_VERCEL': Boolean(process.env.VERCEL),
    },
    plugins: [
      // Example regions are not complete modules. Keep server tooling out of
      // the client discovery graph; Vocs owns the persisted color scheme.
      zyzz({
        exclude: [
          'src/snippets/**',
          'src/test/**',
          'src/pages/_api/**',
          'scripts/**',
          'e2e/**',
          'search-benchmark/**',
          'playwright.config.ts',
          'playwright.zones.config.ts',
          'playwright.production.config.ts',
          'vocs.config.ts',
          'worker/**',
        ],
        script: false,
      }),
      developersProxyBasePath(),
      browserOnlyWalletSdks(),
      graphiteRelatedDocsPlugin(),
      vocsSkipLinkPlugin(),
      vocsWithZyzz(),
      Icons({ compiler: 'jsx', jsx: 'react' }),
      react(),
      ...(useHttp ? [] : [mkcert()]),
      tempoNode(),
    ],
    resolve: {
      alias: [
        {
          find: 'next/image',
          replacement: path.resolve(process.cwd(), 'src/marketing/next-shims.tsx'),
        },
        {
          find: 'next/link',
          replacement: path.resolve(process.cwd(), 'src/marketing/next-shims.tsx'),
        },
        {
          find: 'next/navigation',
          replacement: path.resolve(process.cwd(), 'src/marketing/next-shims.tsx'),
        },
        { find: 'next', replacement: path.resolve(process.cwd(), 'src/marketing/next-shims.tsx') },
      ],
    },
    server: useHttp ? { host: 'localhost' } : undefined,
  }
})

/**
 * The Routes demo's MetaMask, Coinbase Wallet and WalletConnect connectors import their SDKs only
 * in the browser (`src/wagmi.config.ts`), but the server builds still follow those imports, and
 * MetaMask's UI loader can't be bundled for the server. Server environments resolve the SDKs to
 * an empty module instead.
 */
function browserOnlyWalletSdks(): Plugin {
  const sdks = ['@metamask/connect-evm', '@coinbase/wallet-sdk', '@walletconnect/ethereum-provider']
  const stub = path.resolve(process.cwd(), 'src/lib/browser-only-sdk.ts')
  return {
    name: 'tempo-browser-only-wallet-sdks',
    enforce: 'pre',
    resolveId(id) {
      if (this.environment.name !== 'client' && sdks.includes(id)) return stub
    },
  }
}

function developersProxyBasePath(): Plugin {
  return {
    name: 'tempo-developers-proxy-base-path',
    enforce: 'post',
    configureServer(server) {
      // Production mounts public learning assets and token icons under /developers.
      server.middlewares.use((req, _res, next) => {
        if (
          req.url?.startsWith('/developers/learn/') ||
          req.url?.startsWith('/developers/icons/')
        ) {
          req.url = req.url.slice('/developers'.length)
        }
        next()
      })
    },
    configEnvironment(name) {
      if (deployEnvironment() !== 'production') return
      // tempo.com (and the legacy tempo.xyz host) strips /developers before requests reach Waku,
      // so the server routes at root. Prerendered HTML is read at the public mount, so its links
      // carry /developers; the browser picks the mount from the host it runs on. The deployment
      // host uses edge-routing.json to resolve requests at the /developers mount.
      const basePath = {
        client:
          "(['tempo.com', 'tempo.xyz'].includes(window.location.hostname) ? '/developers/' : '/')",
        ssr: JSON.stringify('/developers/'),
      }[name]
      return {
        define: {
          'import.meta.env.WAKU_CONFIG_BASE_PATH': basePath ?? JSON.stringify('/'),
        },
      }
    },
  }
}

function tempoNode(): Plugin {
  return {
    name: 'tempo-node',
    async configureServer(_server) {
      if (!('VITE_TEMPO_ENV' in process.env) || process.env.VITE_TEMPO_ENV !== 'localnet') return
      const instance = Instance.tempo({
        dev: { blockTime: '500ms' },
        port: 8545,
      })
      console.log('→ starting tempo node...')
      await instance.start()
      console.log('√ tempo node started on port 8545')
    },
  }
}
