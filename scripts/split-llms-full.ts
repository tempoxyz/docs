import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { resolveBaseUrl } from '../src/lib/base-url'
import { canonicalizeGeneratedDeveloperLinks } from '../src/lib/canonical-developer-links'
import { deployEnvironment } from '../src/lib/deploy-environment'
import { splitLlmsFull } from '../src/lib/llms-full-parts'

// Vocs writes one llms-full.txt with every page (over 5 MB). Split it into a
// file per section so no file an agent downloads passes 1 MB.
const outputs = ['dist/public', '.vercel/output/static']
const canonical = (content: string) =>
  deployEnvironment() === 'production'
    ? canonicalizeGeneratedDeveloperLinks(content, `${resolveBaseUrl()}/docs`)
    : content
const sha256 = (content: string) => createHash('sha256').update(content).digest('hex')

for (const output of outputs) {
  const fullPath = path.join(output, 'llms-full.txt')
  if (!existsSync(fullPath)) continue
  const [full, index] = await Promise.all([
    fs.readFile(fullPath, 'utf-8'),
    fs.readFile(path.join(output, 'llms.txt'), 'utf-8'),
  ])
  if (full.includes('\n## Full text by section\n')) {
    console.log(`${fullPath} is already split.`)
    continue
  }
  const split = splitLlmsFull({ full, index }, canonical)
  for (const file of await fs.readdir(output))
    if (/^llms-full-.+\.txt$/.test(file)) await fs.rm(path.join(output, file))
  const files: Record<string, string> = {
    'llms.txt': split.index,
    'llms-full.txt': split.full,
    ...Object.fromEntries(split.parts.map((part) => [part.file, part.text])),
  }
  await Promise.all(
    Object.entries(files).map(([file, text]) =>
      fs.writeFile(path.join(output, file), text, 'utf-8'),
    ),
  )

  // Keep the deployment manifest's hashes in step with the files it lists.
  const manifestPath = path.join(output, 'markdown-manifest.json')
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf-8')) as {
      files: Record<string, string>
    }
    for (const [file, text] of Object.entries(files)) manifest.files[`/${file}`] = sha256(text)
    manifest.files = Object.fromEntries(
      Object.entries(manifest.files).sort(([a], [b]) => a.localeCompare(b)),
    )
    await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2))
  }
  const largest = Math.max(...Object.values(files).map((text) => Buffer.byteLength(text)))
  console.log(
    `Split ${fullPath} into ${split.parts.length} section files (largest ${Math.round(largest / 1024)} KB).`,
  )
}
