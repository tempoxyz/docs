import { aiDocsSections } from './ai-docs'
import { getActiveDocsSection } from './docs-sections'

/**
 * The most one full-text file holds before the next part starts, so no file an
 * agent downloads passes 1 MB. A single page larger than this gets a part of its own.
 */
export const maxLlmsPartBytes = 900 * 1024

export type LlmsFullPart = { file: string; label: string; text: string }

const sourcePattern = /^<!-- Source: (.+?) -->$/m

/** Splits Vocs's full export into the index that heads it and one block per page. */
export function parseLlmsFull(full: string) {
  const first = full.search(sourcePattern)
  if (first < 0) throw new Error('llms-full.txt has no page sources.')
  const pages = full
    .slice(first)
    .split(/^(?=<!-- Source: .+? -->$)/m)
    .map((text) => ({ route: sourcePattern.exec(text)?.[1] ?? '', text }))
  return { index: full.slice(0, first), pages }
}

function slug(label: string) {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function partLink(part: Pick<LlmsFullPart, 'file'>) {
  return `/${part.file}`
}

/**
 * Moves each section's pages from llms-full.txt into files of their own
 * (llms-full-<section>.txt, then -2, -3 when a section passes `maxBytes`).
 * llms-full.txt keeps the index, a list of the section files, and any page
 * outside the sections; llms.txt names each section's files under its heading.
 */
export function splitLlmsFull(
  options: { full: string; index: string; maxBytes?: number },
  canonical: (content: string) => string = (content) => content,
) {
  const { full, index, maxBytes = maxLlmsPartBytes } = options
  const { pages } = parseLlmsFull(full)
  const parts: (LlmsFullPart & { section: string })[] = []
  const unowned: string[] = []
  const sections = aiDocsSections.map((section) => ({
    section,
    pages: [] as string[],
  }))
  for (const page of pages) {
    const id = getActiveDocsSection(page.route)?.id
    const owner = sections.find(({ section }) => section.id === id)
    if (owner) owner.pages.push(page.text)
    else unowned.push(page.text)
  }

  for (const { section, pages } of sections) {
    const chunks: string[][] = [[]]
    let bytes = 0
    for (const text of pages) {
      const size = Buffer.byteLength(text)
      const chunk = chunks.at(-1) as string[]
      if (bytes + size > maxBytes && chunk.length > 0) {
        chunks.push([])
        bytes = 0
      }
      ;(chunks.at(-1) as string[]).push(text)
      bytes += size
    }
    if (chunks[0].length === 0) continue
    chunks.forEach((chunk, number) => {
      const of = chunks.length > 1 ? ` (part ${number + 1} of ${chunks.length})` : ''
      const file = `llms-full-${slug(section.label)}${number === 0 ? '' : `-${number + 1}`}.txt`
      const label = `${section.label}${of}`
      const header = canonical(
        [
          `# Tempo Docs: ${label}`,
          '',
          `Every ${section.label} page in full${of}, with its source URL. The [documentation index](/llms.txt) lists every page; [llms-full.txt](/llms-full.txt) lists the full-text file for each section.`,
          '',
          '',
        ].join('\n'),
      )
      parts.push({
        file,
        label,
        section: section.label,
        text: `${header}${chunk.join('').replace(/\n*$/, '\n')}`,
      })
    })
  }

  const linksFor = (label: string) =>
    parts
      .filter((part) => part.section === label)
      .map((part) => `[${part.file}](${partLink(part)})`)
  const lines = index.replace(/\n*$/, '').split('\n')
  for (const { section } of sections) {
    const links = linksFor(section.label)
    if (!links.length) continue
    const heading = lines.indexOf(`## ${section.label}`)
    if (heading < 0) throw new Error(`llms.txt has no ${section.label} section.`)
    // The heading, a blank line, then the section description.
    const description = lines.findIndex((line, at) => at > heading && line.trim() !== '')
    lines.splice(description + 1, 0, '', canonical(`Full text: ${links.join(', ')}`))
  }
  const newIndex = `${lines.join('\n')}\n`

  const list = [
    '## Full text by section',
    '',
    'Each section’s pages in full, in files under 1 MB. Fetch only the sections you need.',
    '',
    ...parts.map((part) => canonical(`- [${part.label}](${partLink(part)})`)),
    '',
  ].join('\n')
  const newFull = `${newIndex}\n${list}${unowned.length ? `\n${unowned.join('').replace(/\n*$/, '\n')}` : ''}`

  return {
    index: newIndex,
    full: newFull,
    parts: parts.map(({ file, label, text }) => ({ file, label, text })),
  }
}
