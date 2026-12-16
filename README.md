<br>
<br>

<p align="center">
  <a href="https://tempo.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="/public/lockup-dark.svg">
      <img alt="tempo lockup" src="/public/lockup-light.svg" width="auto" height="80">
    </picture>
  </a>
</p>

<br>
<br>

# Tempo Documentation

This repository contains documentation for the Tempo blockchain, including the Protocol Specifications, Litepaper, and Getting Started guides.

[tempo.com/developers](https://tempo.com/developers)

## Usage

```sh
pnpm install
```

```sh
pnpm dev            # Start development server
pnpm check          # Run linting + formatting
pnpm check:types    # Run type checks
pnpm build          # Build for production
pnpm preview        # Preview the production build
```

## Authenticated RPC for live E2E tests

Add a Tempo API key with the `data:read` scope as the `TEMPO_RPC_API_KEY`
repository Actions secret in [GitHub settings](https://github.com/tempoxyz/docs/settings/secrets/actions).
The Verify workflow passes it only to the Playwright runner. Live tests forward
Moderato HTTP requests through Node to `https://api.tempo.xyz/rpc/42431` with the
key and disable anonymous WebSocket fallback. The API reaches Moderato as an
authenticated client, so shared CI egress IPs do not hit the anonymous per-IP
connection limit. Without the secret (including fork PRs), tests use the public RPC.

For local runs, export `TEMPO_RPC_API_KEY` before `pnpm test:e2e`; Playwright does
not load `.env` files. Do not use a `VITE_` variable or put the key in browser
transport configuration. The deployed public demo continues using the public RPC.

## OG image review

Run `pnpm og:goldens:check` to verify social cards against the checked-in images.
Open `test-results/og-goldens/index.html` for the expected and actual image gallery;
CI uploads the same gallery as `og-image-goldens`. See the
[fixture guide](./src/lib/og-goldens/README.md) before approving a visual change.

## Routing and redirects

The canonical public documentation URL is [`https://tempo.com/developers`](https://tempo.com/developers). This repository serves the docs application, while the Tempo web application proxies that public mount to this deployment.

### Cloudflare staging

Tempo's deploy broker deploys `tempo-docs` to `tempo-prd` on main. The
staging domain is [`tempo-docs.tehq.net`](https://tempo-docs.tehq.net), reachable
from the tailnet. Use `pnpm build:cloudflare` and `pnpm exec wrangler dev` to
check the same assets and API handlers locally.

Set the Vercel production values for `INDEXSUPPLY_API_KEY`,
`ROUTES_QUOTE_API_KEY`, `SLACK_FEEDBACK_WEBHOOK`, and `ZONE_RPC_BASIC_AUTH`
as Worker secrets. For live semantic search, set `CLOUDFLARE_ACCOUNT_ID` and
`CLOUDFLARE_API_TOKEN` in the Worker. The GitHub Actions build gets its own
account ID and short-lived Workers AI token from Cloudflare STS to generate
the Vocs search index.

The GitHub Actions repository variable `DOCS_CLOUDFLARE_BUILD_ENV` accepts one
`NAME=value` per line for public build settings. Use it for `VITE_POSTHOG_KEY`,
`VITE_POSTHOG_HOST`, and `VITE_GA_MEASUREMENT_ID`. Vite includes these settings
in public client assets. Keep API tokens in secret storage. Redeploy from main
after updating build settings.

Run `pnpm exec tsx scripts/smoke-cloudflare.ts https://tempo-docs.tehq.net`
from the tailnet before changing the Tempo web proxy's origin.

```mermaid
flowchart LR
  Legacy["docs.tempo.xyz\nnext.docs.tempo.xyz"] -->|"301"| Canonical["tempo.com/developers"]
  Canonical -->|"Tempo web proxy"| Edge["Cloudflare docs Worker"]
  Edge -->|"redirects and RSC rewrites"| Vocs["Vocs /docs routes"]
  Vocs --> Pages["Documentation pages"]
```

#### Dispatch a deploy by webhook

Send an authenticated POST to GitHub's workflow dispatch endpoint to rebuild
the docs after an API release. Use a GitHub App installation token with
`Actions: write` on `tempoxyz/docs`.

```bash
curl --fail-with-body --silent --show-error --request POST \
  --header 'Accept: application/vnd.github+json' \
  --header "Authorization: Bearer ${DOCS_DISPATCH_TOKEN}" \
  --header 'Content-Type: application/json' \
  --header 'X-GitHub-Api-Version: 2026-03-10' \
  --data '{"ref":"main","inputs":{"source":"api-release"}}' \
  https://api.github.com/repos/tempoxyz/docs/actions/workflows/deploy-cloudflare.yml/dispatches
```

GitHub labels the run `Deploy Cloudflare Docs (API release)`. Check the
workflow run for the build and deploy result. Production jobs run only on
`main`.

### Routing ownership

| Surface | Owner | Purpose |
| --- | --- | --- |
| `tempo.com/developers/*` | Tempo web | Canonical public mount and proxy to this deployment. |
| `docs.tempo.xyz` and `next.docs.tempo.xyz` | `edge-routing.json` | Permanent redirects to the canonical public URL. |
| `developers.tempo.xyz` | `worker/developers.ts` | Permanent redirects of pages and files to tempo.com. |
| Native `/docs/*` paths | `vocs.config.ts` | Page-level redirects after a request reaches Vocs. |
| Proxied `/developers/docs/*` paths | `edge-routing.json` | Compatibility redirects that must run before Vocs. |
| RSC artifacts | `edge-routing.json`, Vite, and the docs layout | Normalize the proxy mount until the docs runtime can own `/developers` natively. |

`developers.tempo.xyz` no longer serves pages. After the edge redirects, `worker/developers.ts` sends each page and file there to its `tempo.com/developers` URL, which tempo.com redirects to its page under `/docs`. A path with no page goes to `tempo.com/docs`. Proxied services and API routes still answer on the host. Keep it out of the legacy-host matcher, whose catch-all sends a path with no page to a 404.

### Redirect invariants

- A legacy URL redirects directly to its canonical URL; do not add redirect chains.
- Native and proxied forms of a removed docs page both remain supported. Production Vocs redirects must use the canonical absolute destination so a proxy-relative `Location` cannot escape `/developers`.
- Preserve path parameters and query strings unless a route intentionally maps to one replacement page.
- Keep API compatibility routes exact. A broad `/api/:path*` redirect would shadow real handlers such as `/api/og` and `/api/feedback`.
- Keep Vocs' `trailingSlashRedirect: false` to preserve the `/developers/docs` redirect.

### Move or remove a docs page

1. Add the native redirect in `vocs.config.ts`. For a proxied legacy route, add it to [`src/lib/docs-routing.ts`](./src/lib/docs-routing.ts) so the edge routing tests and smoke check share the contract.
2. Add the matching `/developers/docs/...` redirect to `edge-routing.json` when the page is publicly available through the proxy mount.
3. Run `pnpm test`, `pnpm check:types`, and `pnpm test:routing:smoke` against a deployment. The smoke command requires `DOCS_ROUTING_SMOKE_CANONICAL_ORIGIN` and `DOCS_ROUTING_SMOKE_LEGACY_ORIGIN`.
4. For proxy or canonical URL changes, coordinate the Tempo web deployment first. Verify the public canonical URL before enabling legacy-host redirects.

The pull-request route guard rejects deleted docs pages without both native and proxied redirects, unless the `docs-removal-ok` label explicitly records an intentional break. The scheduled **Docs routing smoke** workflow tests the deployed production redirect contract every day.

## Contributing

Our contributor guidelines can be found in [`CONTRIBUTING.md`](https://github.com/tempoxyz/docs?tab=contributing-ov-file).

## Security

See [`SECURITY.md`](https://github.com/tempoxyz/docs?tab=security-ov-file).

## License

Licensed under either of [Apache License](./LICENSE-APACHE), Version
2.0 or [MIT License](./LICENSE-MIT) at your option.

Unless you explicitly state otherwise, any contribution intentionally submitted
for inclusion in these crates by you, as defined in the Apache-2.0 license,
shall be dual licensed as above, without any additional terms or conditions.

## Generated Markdown

See [Maintaining generated Markdown](./MARKDOWN.md) for component renderers, validation modes, temporary overrides, and deployment verification.
