import { describe, expect, it } from 'vitest'
import { annotateRoutesReference } from './routes-openapi'

describe('Routes reference availability', () => {
  it('names the scope and header next to the transfer quote', () => {
    const quote = { description: 'Returns the terms of a transfer.' }
    annotateRoutesReference({ paths: { '/v1/routes/transfers/quote': { get: quote } } })
    expect(quote.description).toContain('the `routes:read` scope in the `tempo-api-key` header')
    expect(quote.description).toContain('Returns the terms of a transfer.')
  })

  it('labels 501-only operations and preserves future successful operations', () => {
    const spec = {
      paths: {
        '/v1/routes/transfers/vault': {
          post: {
            summary: 'Create transfer into vault',
            description: 'Original description.',
            responses: { '501': {} },
          },
        },
        '/v1/routes/transfers/zone': {
          post: { summary: 'Create transfer into zone', responses: { '200': {}, '501': {} } },
        },
      },
    }
    annotateRoutesReference(spec)
    expect(spec.paths['/v1/routes/transfers/vault'].post.summary).toContain('(not implemented)')
    expect(spec.paths['/v1/routes/transfers/vault'].post.description).toContain(
      'Original description.',
    )
    expect(spec.paths['/v1/routes/transfers/zone'].post.summary).toBe('Create transfer into zone')
  })
})
