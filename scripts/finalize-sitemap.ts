import fs from 'node:fs/promises'
import path from 'node:path'
import { deployEnvironment } from '../src/lib/deploy-environment.ts'
import { finalizeSitemap, openApiLocations } from '../src/lib/sitemap.ts'

const distSitemapPath = path.resolve('dist/public/sitemap.xml')
const vercelSitemapPath = path.resolve('.vercel/output/static/sitemap.xml')
const openApiMarkdownPath = path.resolve('dist/public/assets/md/docs/api')

async function findMarkdownRouteSlugs(directory: string, root = directory): Promise<string[]> {
  const entries = await fs.readdir(directory, { withFileTypes: true })
  const slugs = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = path.join(directory, entry.name)
      if (entry.isDirectory()) return findMarkdownRouteSlugs(entryPath, root)
      if (!entry.isFile() || !entry.name.endsWith('.md')) return []
      const relativePath = path.relative(root, entryPath).slice(0, -'.md'.length)
      return [relativePath.split(path.sep).join('/')]
    }),
  )
  return slugs.flat()
}

async function readSitemap(sitemapPath: string): Promise<string | undefined> {
  try {
    return await fs.readFile(sitemapPath, 'utf-8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

const buildDate = new Date().toISOString().slice(0, 10)

async function fetchText(url: string) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000) })
    return response.ok ? await response.text() : undefined
  } catch {
    return undefined
  }
}

/**
 * OpenAPI pages are generated from the live API spec, so they have no source file
 * date. A page whose Markdown matches the published copy keeps its published
 * lastmod; a new or changed page takes the build date.
 */
async function openApiLastmods(sitemap: string, openApiRouteSlugs: readonly string[]) {
  const lastmods = new Map<string, string>()
  if (deployEnvironment() !== 'production' || openApiRouteSlugs.length === 0) return lastmods
  const locations = openApiLocations(sitemap, openApiRouteSlugs)
  const apiIndexUrl = [...locations.values()][0]?.replace(/\/docs\/api\/.*$/, '')
  const published = await fetchText(`${apiIndexUrl}/sitemap.xml`)
  if (!published) {
    console.warn('Could not read the published sitemap; OpenAPI pages use the build date.')
    return lastmods
  }
  const publishedLastmods = new Map(
    Array.from(
      published.matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g),
      ([, location, lastmod]) => [location, lastmod] as const,
    ),
  )
  await Promise.all(
    [...locations].map(async ([slug, location]) => {
      const lastmod = publishedLastmods.get(location)
      if (!lastmod) return
      const [built, live] = await Promise.all([
        fs.readFile(path.join(openApiMarkdownPath, `${slug}.md`), 'utf-8').catch(() => undefined),
        fetchText(`${location}.md`),
      ])
      if (built !== undefined && built === live) lastmods.set(location, lastmod)
    }),
  )
  return lastmods
}

async function writeFinalizedSitemap(
  sitemapPath: string,
  openApiRouteSlugs: readonly string[] = [],
) {
  const sitemap = await readSitemap(sitemapPath)
  if (!sitemap) return false

  const lastmods = await openApiLastmods(sitemap, openApiRouteSlugs)
  const finalized = finalizeSitemap(sitemap, openApiRouteSlugs, {
    lastmod: (location) => lastmods.get(location) ?? buildDate,
  })
  if (finalized !== sitemap) {
    await fs.writeFile(sitemapPath, finalized, 'utf-8')
  }
  return true
}

const openApiRouteSlugs = await findMarkdownRouteSlugs(openApiMarkdownPath).catch(
  (error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  },
)

const wroteDistSitemap = await writeFinalizedSitemap(distSitemapPath, openApiRouteSlugs)

await writeFinalizedSitemap(vercelSitemapPath, openApiRouteSlugs)

if (wroteDistSitemap) process.exit(0)

const canSkipMissingSitemap =
  process.env.VITE_E2E === 'true' || deployEnvironment() !== 'production'

if (canSkipMissingSitemap) process.exit(0)

throw new Error(`Missing production sitemap at ${distSitemapPath}`)
