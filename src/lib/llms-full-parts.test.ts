import { describe, expect, it } from 'vitest'
import { parseLlmsFull, splitLlmsFull } from './llms-full-parts'

const index = [
  '# Tempo Docs',
  '',
  '[Docs skill](/SKILL.md) · [Full documentation](/llms-full.txt)',
  '',
  '## Get Started',
  '',
  'Choose a starting point.',
  '',
  '- [Build on Tempo](/get-started.md)',
  '',
  '## Accounts',
  '',
  'Create accounts.',
  '',
  '- [Accounts](/docs/accounts.md)',
  '- [Access keys](/docs/accounts/access-keys.md)',
  '',
  '## Other pages',
  '',
  '- [Home](/index.md)',
  '',
].join('\n')

const page = (route: string, body: string) => `<!-- Source: ${route} -->\n\n${body}\n`
const pages = [
  page('/get-started', 'Get started body.'),
  page('/docs/accounts', 'A'.repeat(600)),
  page('/docs/accounts/access-keys', 'B'.repeat(600)),
  page('/', 'Home body.'),
]
const full = `${index}\n${pages.join('')}`

describe('splitLlmsFull', () => {
  it('keeps every page in exactly one file', () => {
    const split = splitLlmsFull({ full, index, maxBytes: 1000 })
    const all = [split.full, ...split.parts.map((part) => part.text)].join('')
    expect(parseLlmsFull(all.slice(all.indexOf('<!-- Source'))).pages).toHaveLength(4)
    for (const text of pages) expect(all.split(text)).toHaveLength(2)
  })

  it('numbers a section that passes the size limit', () => {
    const split = splitLlmsFull({ full, index, maxBytes: 1000 })
    expect(split.parts.map(({ file, label }) => [file, label])).toEqual([
      ['llms-full-get-started.txt', 'Get Started'],
      ['llms-full-accounts.txt', 'Accounts (part 1 of 2)'],
      ['llms-full-accounts-2.txt', 'Accounts (part 2 of 2)'],
    ])
    expect(split.parts[1].text).toContain('/docs/accounts -->')
    expect(split.parts[2].text).toContain('/docs/accounts/access-keys -->')
  })

  it('lists the section files in llms.txt and llms-full.txt', () => {
    const split = splitLlmsFull({ full, index, maxBytes: 1000 })
    expect(split.index).toContain(
      'Create accounts.\n\nFull text: [llms-full-accounts.txt](/llms-full-accounts.txt), [llms-full-accounts-2.txt](/llms-full-accounts-2.txt)\n\n- [Accounts]',
    )
    expect(split.full.startsWith(split.index)).toBe(true)
    expect(split.full).toContain('- [Accounts (part 2 of 2)](/llms-full-accounts-2.txt)')
    // Pages outside the sections stay in llms-full.txt.
    expect(split.full).toContain('<!-- Source: / -->')
    expect(split.full).not.toContain('<!-- Source: /docs/accounts -->')
  })

  it('applies the canonical link rewrite to the generated links', () => {
    const split = splitLlmsFull({ full, index }, (content) =>
      content.replaceAll('](/', '](https://tempo.com/developers/'),
    )
    expect(split.index).toContain(
      'Full text: [llms-full-accounts.txt](https://tempo.com/developers/llms-full-accounts.txt)',
    )
    expect(split.parts[0].text).toContain(
      '[llms-full.txt](https://tempo.com/developers/llms-full.txt)',
    )
  })
})
