import { mkdir, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { loadEnv } from 'vite'
import { Retriever } from 'vocs/config'

const env = loadEnv('production', process.cwd(), '')
for (const key of Object.keys(env)) {
  if (!(key in process.env)) process.env[key] = env[key]
}
process.env.DOCS_DEPLOY_TARGET = 'cloudflare'
const { default: config } = await import('../vocs.config')

await mkdir('dist/cloudflare', { recursive: true })

// Build the index after Vite finishes so the external source requests can
// complete while the build is no longer compiling the site.
const skipEmbeddings = ['1', 'true'].includes(process.env.VOCS_SKIP_EMBEDDINGS ?? '')
const manifest =
  config.ai?.retriever && !skipEmbeddings
    ? await Retriever.buildIndex(config, {
        onProgress(progress) {
          if (progress.type === 'sources:done') {
            console.log(`Loaded ${progress.pages} external docs for semantic search`)
          }
        },
      })
    : undefined
if (manifest) {
  const { count, format } = manifest.vectorStore
  console.log(`Built semantic search index with ${count} chunks (${format})`)
}
await writeFile(
  'dist/cloudflare/cloudflare-build.json',
  JSON.stringify({
    redirects: config.redirects ?? [],
    aiSearch: Boolean(manifest),
    posthog: { key: process.env.VITE_POSTHOG_KEY ?? '', host: process.env.VITE_POSTHOG_HOST ?? '' },
  }),
)
await writeFile(
  'dist/cloudflare/ai-search.gz',
  gzipSync(JSON.stringify(manifest ?? null), { level: 9 }),
)
