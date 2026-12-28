# Parcel Wear

Use Bun. Read README.md and docs/operations.md before changing commerce or deployment. This is separate from shirt-everyday.

Keep native artwork isolated. Never add contract writes, token approvals, production signing keys, or browser-visible Fourthwall credentials. Wallet signing is SIWE authentication only. Purchasing is open to everyone; do not require a wallet or NFT ownership for checkout.

Preserve design UUID reuse, private design/session access, the D1 claim, and no automatic retry for ambiguous Fourthwall product POST failures. Only an explicit HTTP 429 rejection may be retried automatically, through the shared scheduler. Reconcile ambiguous jobs before replaying creation.

Use the template's available region ID, dimensions, colors, and sizes. Checkout is one buyer action: queue the product Workflow directly from the saved artwork, validate the returned production mockups, then release checkout for that same design. Do not run a separate customization preview before creating the product. Preserve the shared scheduler and production mockup validation. Never substitute a marketplace thumbnail for the captured native animation.

Run bun run lint, bun run test, bun run test:e2e, and bun run build for relevant changes. Commerce tests use mocks and never place real orders. Live artwork checks are separate network-dependent scripts.

Keep the Wrangler-compatible Vite plugin pinned. Routine verification does not include deployment or paid orders.

Contributor development: use `bun run dev:demo` for credential-free sample artwork on 127.0.0.1:5175. Keep `bun run dev` and the live bindings unchanged. Demo fixtures are synthetic, never a fallback for failed live artwork. `bun run check` runs lint, unit tests, production build/type checks, isolated browser tests on 5176, demo integration tests on 5175, and the PR preview build. CI must run without Cloudflare, Alchemy, or Fourthwall secrets and must never deploy. See CONTRIBUTING.md and docs/development.md.

Hosted PR previews: use `bun run build:pr-preview` and `preview/wrangler.jsonc`, never the production deploy command. Keep public proxy reads allowlisted and preview storage separate. The privileged workflow must use code/configuration from main, never execute PR scripts, and never accept resource bindings from a PR artifact. Contributor deployment requires the protected GitHub environment. See docs/previews.md.
