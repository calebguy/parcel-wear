# Contributing to Parcel Wear

Thanks for helping make Parcel Wear easier to use and maintain. Small, focused contributions are welcome: documentation, accessibility, responsive layout, bug fixes, and regression tests.

## Start here

1. Fork and clone the repository; create a branch for your change.
2. Install Node.js 22.18+ and Bun 1.3+.
3. Run `bun install --frozen-lockfile`, then `bun run dev:demo`.
4. Open http://127.0.0.1:5175. No service accounts or keys are needed.

See [development](docs/development.md) for live-service setup and troubleshooting, and [architecture](docs/architecture.md) for a code map. [AGENTS.md](AGENTS.md) records repository-specific implementation constraints for coding tools and contributors.

## Pick a useful change

Search existing [issues](https://github.com/calebguy/parcel-wear/issues) and PRs before starting. If an issue already describes the problem, leave a short comment with your proposed approach. For larger features, dependencies, artwork-rendering changes, or checkout changes, open an issue first so we can agree on scope. You can submit a small typo or clearly scoped bug fix directly.

Useful places to begin:

- Reproduce a mobile or keyboard interaction bug and add a focused browser regression test.
- Improve a confusing setup step after trying it from a fresh clone.
- Improve error/retry behavior while retaining the current design and saved frame.
- Add coverage for a concrete boundary case in gallery filters, placement, or product options.

Avoid speculative refactors or combining several unrelated improvements in one PR.

## Implementation expectations

- Use Bun and the committed lockfile. Keep dependency updates separate unless required for the fix. The Cloudflare Vite plugin is pinned for compatibility; do not upgrade it independently.
- Follow the existing TypeScript/React conventions. Prefer clear names and small functions. Use the shared types and geometry instead of duplicating them.
- Keep the visual language consistent: Lunchtype for the interface, dark backgrounds, restrained hover states, and the shared 12px page inset. Test narrow screens, keyboard focus, and reduced motion for UI changes.
- Keep native artwork isolated. Capture the displayed native frame; never substitute a gallery thumbnail. Do not change embedded artwork fonts to the interface font. Synthetic demo fixtures exercise the code but cannot establish fidelity for all live renderers.
- Purchasing remains available without a wallet or NFT ownership. Never add contract writes or token approvals; wallet signing is authentication only.
- Preserve stable design UUIDs, private sessions, immutable uploaded PNGs, workflow claims, and the scheduler. An ambiguous product-creation failure must not automatically retry. Read [operations](docs/operations.md) before changing commerce.
- Keep demo data and live service paths separate. Demo mode must remain explicit and credential-free.

## Verify your change

Install browsers once:

```sh
bunx playwright install chromium webkit
```

Then:

```sh
bun run check
```

This runs lint, unit tests, build/type checks, the Chromium suite, and demo integration tests. The test and demo servers use isolated local resources. Add focused tests for meaningful behavior changes; a simple copy/style change usually needs visual verification rather than a new test that repeats its implementation. Follow the [WebKit instructions](docs/development.md#checks) for touch/Safari changes.

Do not use live commerce calls, paid orders, deployment, or production database changes as routine verification. Do not include secrets, `.wrangler` state, generated type declarations, or test output in your PR.

## Submit a pull request

Describe the user-visible problem and resulting behavior. Link the related issue, explain how you tested the change, and include before/after screenshots for visible UI changes. Mention limitations or checks you could not run. Keep the diff small enough to review independently.

CI runs automatically on pull requests and pushes to `main` without service secrets. GitHub may require maintainer approval for a first-time external contributor's workflow. CI checks do not deploy production. Cloudflare Workers Builds independently creates native [PR previews](docs/previews.md) for branches in the connected repository. For outside contributions, maintainers review the changes before preparing a hosted preview. Respond to review feedback in the same PR; maintainers handle merging and deployment.

## Licensing and reports

Contributions to original application code are covered by the project's [MIT license](LICENSE). Preserve third-party notices. Do not add assets without documenting their source and applicable license.

Use the bug-report template for reproducible problems. Never attach API keys, cookies, private design URLs, or checkout links. For a sensitive security issue, use the repository's private vulnerability reporting option if available, rather than posting sensitive details in a public issue.
