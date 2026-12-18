/** Add Routes authentication and availability details to the API reference. */
export function annotateRoutesReference(spec: Record<string, unknown>) {
  const paths = spec.paths as
    | Record<string, { get?: Record<string, unknown>; post?: Record<string, unknown> }>
    | undefined
  const quote = paths?.['/v1/routes/transfers/quote']?.get
  if (quote)
    quote.description = `Send an API key with the \`routes:read\` scope in the \`tempo-api-key\` header.

${quote.description ?? ''}`

  for (const path of ['/v1/routes/transfers/vault', '/v1/routes/transfers/zone']) {
    const operation = paths?.[path]?.post
    const responses = operation?.responses as Record<string, unknown> | undefined
    if (
      !operation ||
      !responses?.['501'] ||
      Object.keys(responses).some((status) => /^2/.test(status))
    )
      continue
    operation.summary = `${operation.summary ?? 'Create transfer'} (not implemented)`
    operation.description = `**Not implemented.** This operation returns HTTP \`501\`. Fund a Tempo account first, then use the separate Earn or Zone deposit flow.\n\n${operation.description ?? ''}`
  }
  return spec
}
