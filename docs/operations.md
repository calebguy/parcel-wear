# Operations

## Deployment

The application is named Parcel Wear. Existing Cloudflare resource identifiers and the current workers.dev address retain the original `terraform-shirts` name; they refer to the deployed resources, not the package or local folder.

Deployed December 23, 2026: https://terraform-shirts.calebgcarithers.workers.dev

D1 `terraform-shirts` is migrated, R2 `terraform-shirts-artwork` is provisioned, Workflow `terraform-shirts-products` is bound, and hourly session cleanup is scheduled. Account and database IDs are pinned in `wrangler.jsonc`. Ordering is disabled pending Fourthwall credentials and garment configuration.

For a fresh account:

1. Create D1 database `terraform-shirts` and R2 bucket `terraform-shirts-artwork` in the intended account; put the D1 database ID in `wrangler.jsonc`.
2. Set the template ID, checkout hostname, and margin. Use Cloudflare secrets for API username/password and Alchemy API key (NFT API and Node API enabled on Ethereum Mainnet). Never commit credentials. Workflow and hourly session cleanup are declared in Wrangler configuration.
3. Apply `migrations/` to the remote database, then build/deploy with Wrangler against the correct account. `bun run db:local` only migrates local state; `bun run deploy` builds before deployment.
4. Confirm bindings, HTTPS sign-in, and RPC access. Validate one owner-generated design in the real store, then sample its checkout and physical print before public sales.

Keep ordering disabled (empty template or checkout domain) until the integration is ready. Set production secrets with Wrangler's secret commands for the deployed Worker.

D1 stores wallet addresses, hashed sessions, expiring nonces/rate counters, and designs. R2 stores print PNGs. Payment, shipping details, taxes, and fulfillment remain with Fourthwall. Define retention/privacy policy before public launch.

## Durable product creation and recovery

A stable design UUID is reused for retries in the current editor. Upload retries cannot replace its saved PNG. Only `saved` can become `queued`; the Workflow uses the same UUID. Only `queued` can claim the external product creation step.

Steps: check ownership → upload/register media → reserve shop rate-limit slot → claim/create product → fetch selected variant → save mockup/checkout. At most four creation slots per minute are reserved by this app. Other store integrations may consume Fourthwall's shared quota independently.

The product POST has no automatic retry. A timeout can mean the product was created but its response was lost. A `review` design requires operator reconciliation before another attempt; exactly-once external creation is not guaranteed without a documented idempotency key.

The product name includes the first eight characters of the design UUID. To investigate:

1. Find the D1 row and Workflow instance by full design UUID.
2. Inspect step history and shop products. If the product exists, verify artwork/color/size and recover its variant, mockup, and checkout URL. Never blindly reset/replay the creation step.
3. If no product exists, establish which step failed before allowing a new attempt. A transferred parcel needs its new owner's sign-in.

A design can stay `queued` if starting its Workflow returned an ambiguous failure. Check whether its same-ID Workflow exists; start it with the original ID/parameters only if absent. Do not turn a lost response into a new design.

The UI restores the latest prepared design recorded in this browser's session storage. General order history and automatic reconciliation are not implemented. D1/Workflow inspection is the operator recovery path.

## Launch boundaries

Hidden products are unlisted, not wallet-private: anyone with a checkout link can purchase. Ownership checks apply during preparation. Hidden products count against the catalog limit. Establish an archival policy that preserves active checkouts and fulfillment. Automated archival and order-paid webhooks are not implemented.

The local shirt drawing illustrates placement. Fourthwall's real mockup is the review point; the job does not release checkout without a valid mockup URL. Sample-print fine glyph details before launch.

The server validates ownership, PNG header/dimensions, and size limits. It does not independently render/attest every uploaded pixel. The browser creates the print, so this is not an artwork-authenticity certificate.

The server derives its Alchemy Ethereum Mainnet RPC endpoint from `ALCHEMY_API_KEY` for native artwork, ownership checks, and smart-contract wallet verification. There is no separate RPC environment variable or public-provider fallback. Wallet pages use only Alchemy’s NFT API, with up to 100 results per page. Set `ALCHEMY_API_KEY` as a Worker secret; missing credentials or upstream errors never fall back to onchain enumeration. The exporter supports compatible 32×32 HTML glyph grids; test later renderers and non-Terrain modes before advertising support. QR wallet pairing is not included.

Resolve current Mathcastles terms for the owner/fulfillment arrangement before commercial launch. The research note records the license encountered; ownership checks alone do not establish unrestricted commercial rights.
