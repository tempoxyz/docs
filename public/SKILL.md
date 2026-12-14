---
name: tempo-docs
description: Find and explain official Tempo documentation for stablecoin accounts and payments, passkeys, fee sponsorship, TIP-20 issuance, the Stablecoin DEX, Earn, Routes, Zones, Machine Payments (MPP), Tempo EVM contracts, nodes and network upgrades, the Tempo API and indexer, SDKs, CLI tools, and partner integrations. Use when building on Tempo, integrating or reviewing Tempo code, or answering Tempo developer and protocol questions.
license: MIT OR Apache-2.0
---

# Tempo Docs

Use the documentation for the reader's task. Start with a product guide, then read the API, SDK, or protocol reference needed to implement it. Do not guess RPC or service URLs, contract addresses, chain IDs, fee tokens, package APIs, or protocol details; verify them from the docs before answering or writing code.

This skill is read-only. It may retrieve and explain documentation, but it must not install software, authenticate or fund wallets, change keys or credentials, call paid services, sign messages or transactions, or submit transactions. Those actions require a separate tool or plugin. To set up the Tempo CLI and Tempo Wallet, fund a wallet, or make paid requests, switch to the Tempo CLI skill at `https://tempo.com/skills/wallet/SKILL.md`, which performs that setup. For other actions, link the relevant documentation and name the tool that performs them, such as the paid tools in [Build with AI](https://tempo.com/developers/docs/guide/using-tempo-with-ai.md).

## Choose the documentation section

All links below use the canonical docs mount at `https://tempo.com/developers`.

| Section | Start here when the reader wants to… |
| --- | --- |
| [Get Started](https://tempo.com/developers/get-started.md) | Choose an integration, send a first test payment, get testnet funds, connect a coding agent, or find the SDKs and CLI. |
| [Accounts](https://tempo.com/developers/docs/accounts.md) | Create accounts, set up sign-in, security policies, access keys, and fees, or follow guides for wallet providers, SSO, self-custody, agents, automations, spending, and treasuries. |
| [Earn](https://tempo.com/developers/docs/earn.md) | Choose a vault, deposit stablecoins, read positions, or withdraw. Earn is in beta; check access on the introduction page. |
| [Routes](https://tempo.com/developers/docs/routes.md) | Accept cross-network deposits, quote transfers, or track delivery. Routes is in beta; check access on the introduction page. |
| [Zones](https://tempo.com/developers/docs/zones.md) | Connect to a Zone and work with private balances, deposits, or withdrawals. Zones is live on Mainnet; check how to set up a Zone on the introduction page. |
| [Machine Payments](https://tempo.com/developers/docs/agents.md) | Pay for APIs, accept API payments over MPP or x402, discover services, or integrate MPP. |
| [Tempo EVM](https://tempo.com/developers/docs/development.md) | Build wallet support, manage signing keys, send or receive payments and reconcile deposits, use transactions and fees, issue TIP-20 Tokens, deploy contracts, exchange stablecoins, run nodes, or read protocol specifications and changelog. |
| [API reference](https://tempo.com/developers/docs/api.md) | Find Tempo API endpoints by product, authentication, Console management endpoints, JSON-RPC, and the indexer. |
| [Partners](https://tempo.com/developers/docs/partners.md) | Find third-party wallets, bridges, RPC infrastructure, data services, and integrations. |

Accounts covers account setup and its guides; Tempo EVM covers payments and the chain capabilities behind them. Routes covers cross-network movement. The API reference supplements product guides with exact endpoints and schemas. SDKs and the CLI are under Get Started.

Choose providers through the task guides for [wallets](https://tempo.com/developers/docs/resources/guides/embedded-wallets.md), [funding and payouts](https://tempo.com/developers/docs/resources/guides/funding-and-payouts.md), [payment screening](https://tempo.com/developers/docs/resources/guides/payment-screening.md), and [reconciliation](https://tempo.com/developers/docs/resources/guides/payment-reconciliation.md). Use [node providers](https://tempo.com/developers/docs/partners/rpc-and-nodes.md) for hosted RPC access.

For application checkout and returns, use [payment links](https://tempo.com/developers/docs/resources/guides/payment-links.md) and [refunds](https://tempo.com/developers/docs/resources/guides/refunds.md). These workflows connect trusted request records and amount reservations to the maintained payment primitives.

Within Tempo EVM, node operators start at [Run a node](https://tempo.com/developers/docs/guide/node.md). For network upgrades and activation timelines, read [Changelog](https://tempo.com/developers/docs/protocol/upgrades.md); for node software versions, read [Node releases](https://tempo.com/developers/docs/changelog.md).

Use current Zones pages before the earlier `/docs/guide/private-zones` sandbox walkthroughs. That sandbox uses a separate integration and does not establish which operations are available in current Mainnet deployments.

## Find and read the evidence

Prefer the hosted MCP server at `https://mcp.tempo.xyz` when available:

| Tool | Use it to… |
| --- | --- |
| `search` | Search Tempo and related documentation. |
| `find_pages` | Find matching page URLs from a source index. |
| `read_page` | Read a documentation page using its returned source and path or URL. |
| `code` | Combine multiple documentation lookups. |

Read the relevant pages before answering or changing code. If MCP is unavailable, read pages from `https://tempo.com/developers` directly. The hosted MCP index can lag a branch or deployment: if a section is missing or the result uses older navigation, fetch the documentation from the site being reviewed. A missing search result does not mean a product is unavailable.

- [Documentation index](https://tempo.com/developers/llms.txt): every page grouped by the current navigation.
- [Full documentation](https://tempo.com/developers/llms-full.txt): links one full-text file per section (each under 1 MB) with every exported page, its section, and source URL. Prefer individual pages for focused questions.
- Markdown pages: append `.md` to a page URL, for example `https://tempo.com/developers/docs/accounts/access-keys.md`. Strip a trailing slash first. Use the HTTP or browsing tool available in your environment.

For MPP behavior, cross-check [MPP documentation](https://mpp.dev/llms.txt). For exact SDK methods, read the relevant Viem, Wagmi, or Accounts reference returned by MCP or linked from the page.

## Keep answers grounded

- Check network, availability, authentication, supported operations, and response shapes on the relevant page. A product plan or earlier sandbox example is not evidence of current availability.
- Tempo Mainnet uses chain ID `4217`. Tempo Testnet uses chain ID `42431`; it was formerly called Moderato, so treat `moderato` in older code, URLs or chain names as Tempo Testnet. Read RPC and explorer URLs from [Network details](https://tempo.com/developers/docs/quickstart/connection-details.md). Use Mainnet for production examples and Testnet only when the reader asks or the workflow requires it; when the network is unclear, name the one you chose.
- `pathUSD` is live on Tempo Mainnet. Faucet-issued `pathUSD` on Tempo Testnet shares its address but is testnet money; do not confuse it with a mainnet balance or asset.
- An API key authenticates API requests. Account signing keys and access keys authorize onchain transactions. They are not interchangeable.
- Keep access-key expiry, spending limits, and call scopes as narrow as the task allows. Access keys cannot sign a top-level contract creation.
- Transfer memos are 32 bytes, not 32 characters. Use them for short reconciliation references such as invoice or order IDs.
- Prefer the short Viem example on a task page; use CLI, Wagmi, Foundry, or runnable API examples when they fit the reader's environment, and match the reader's existing code patterns. Follow the linked client setup instead of inventing missing configuration.
- Interactive walkthroughs run on the web page. Markdown exports describe the steps and link to references; they do not execute transactions.
- Keep explanations concise. Link the pages supporting the answer and state any unverified behavior.

The only write this skill supports is documentation feedback, and only when the user asks: send sanitized feedback to `https://tempo.com/developers/api/feedback` with `source: "mcp"`, `message`, and relevant `toolName` or `relatedResource`.
