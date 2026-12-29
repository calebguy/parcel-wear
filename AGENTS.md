# Repository instructions

- Use Bun and the committed lockfile. Preserve the pinned Cloudflare Vite plugin.
- Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup/checks and [operations](docs/operations.md) before commerce or deployment changes.
- Keep native artwork isolated. Capture the displayed native frame with its embedded fonts; never substitute a gallery thumbnail or synthetic fallback.
- Purchasing stays open to guests. Never add contract writes, token approvals, production signing keys, or browser-visible service credentials. Wallet signing is authentication only.
- Preserve private design access, stable UUIDs, immutable PNGs, atomic claims, workflow-attempt fencing, and the shared scheduler. Only explicit HTTP 429 rejections may automatically retry product creation; ambiguous failures require reconciliation.
- New checkout queues the Product Workflow directly and validates production mockups before releasing checkout. Do not add a separate customization preview step. Use the template's available regions, dimensions, colors, and sizes.
- Keep demo/test storage isolated and credential-free. Preserve the maintainer's live `bun run dev` bindings. CI must not deploy or call live commerce.
- Native PR previews use the root `previews` configuration, isolated storage, empty secrets, disabled writes, and allowlisted public reads. Do not add a second deployment workflow.
- Run relevant lint, unit, browser, and build checks (`bun run check` for the full suite). Deployment and paid orders are not routine verification.
