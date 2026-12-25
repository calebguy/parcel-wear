# Operations

## Deployment

The application is named Parcel Wear. Existing Cloudflare resource identifiers and the current workers.dev address retain the original `terraform-shirts` name; they refer to the deployed resources, not the package or local folder.

Deployed December 23, 2026: https://terraform-shirts.calebgcarithers.workers.dev

D1 `terraform-shirts` is migrated, R2 `terraform-shirts-artwork` is provisioned, Workflow `terraform-shirts-products` is bound, and hourly session cleanup is scheduled. Account and database IDs are pinned in `wrangler.jsonc`. Ordering depends on the configured Fourthwall credentials and product templates.

For a fresh account:

1. Create D1 database `terraform-shirts` and R2 bucket `terraform-shirts-artwork` in the intended account; put the D1 database ID in `wrangler.jsonc`.
2. Set the shirt template ID, optional `FOURTHWALL_POSTER_TEMPLATE_ID`, checkout hostname, and margin. Use Cloudflare secrets for API username/password and Alchemy API key (NFT API and Node API enabled on Ethereum Mainnet). Never commit credentials. Workflow and hourly session cleanup are declared in Wrangler configuration.
3. Apply `migrations/` to the remote database, then build/deploy with Wrangler against the correct account. `bun run db:local` only migrates local state; `bun run deploy` builds, applies remote D1 migrations, then deploys. Migration `0002_previews.sql` adds the immutable template/region/placement and preview image references. Migration `0003_fourthwall_scheduler.sql` adds the shared request scheduler and per-attempt workflow/queue metadata. The `PREVIEWS` binding uses `PreviewWorkflow`; `PRODUCTS` remains the checkout workflow.
4. Confirm bindings, HTTPS sign-in, and RPC access. Validate one owner-generated design in the real store, then sample its checkout and physical print before public sales.

Keep ordering disabled (empty template or checkout domain) until the integration is ready. Set production secrets with Wrangler's secret commands for the deployed Worker.

D1 stores wallet addresses, hashed sessions, expiring nonces/rate counters, and designs. R2 stores print PNGs. Payment, shipping details, taxes, and fulfillment remain with Fourthwall. Define retention/privacy policy before public launch.

## Durable product creation and recovery

A stable design UUID is reused for retries in the current editor. Upload retries cannot replace its saved PNG. Only `saved` can become `preview_queued`. Preview rendering claims `rendering` once and stores `preview_ready` plus the full gallery. A reviewed preview can become `queued`; only `queued` can claim the external product creation step. The design UUID and saved PNG remain stable. Each explicitly requested preparation attempt has a separate persisted `workflow_id`, passed as `runId` and used as the Workflow instance ID. Duplicate requests atomically reuse the active attempt; a safe busy-state retry creates a new attempt for the same design. Older attempts cannot acquire permits after being superseded. Legacy jobs without `runId` retain their original design-based lookup.

Preview: check ownership/region → queue upload URL → upload/register media → queue/claim/render customization → save gallery. Checkout: recheck ownership/selection → reuse the registered image → queue/claim/create product → fetch selected variant → save gallery/checkout.

Workflows use a D1-backed scheduler, not a Cloudflare Queue. The `fourthwall_queue` table orders waiting requests by checkout priority, then enqueue time and request ID. `fourthwall_limits` holds each bucket’s next available time and upstream cooldown. A transactional D1 batch grants one waiter and marks it in flight. No extra binding or service subscription is required.

- Combined product/customization rendering: at least 16 seconds between the end of one request and the next start (at most four starts per minute).
- Upload URLs: at least four seconds between requests (at most fifteen starts per minute), including the blank-side preview image.
- Other scheduled authenticated calls: at least 250 milliseconds apart.
- A permit reserves a two-minute request lease plus spacing. An uncertain request keeps that reservation until it expires. Late completion cannot release a newer job’s permit.
- Fourthwall limits are per shop; other integrations using this shop can still consume quota. A received HTTP 429 extends the affected bucket’s shared cooldown. `Retry-After` seconds and HTTP dates are honored; missing/invalid headers use sixty seconds. Requests still pass through normal pacing and priority after waiting.

The preparation admission deadline is five minutes from enqueue. Requests already in flight can finish after that deadline. After product creation succeeds, fetching checkout details gets a separate two-minute completion budget; failure there never permits product recreation. The UI distinguishes queued from rendering/creating and explains automatic rate-limit retries. Queue expiry before an accepted render/product transitions to `preview_busy` or `checkout_busy`, offering an explicit retry using the same saved design. Accepted or ambiguous operations go to `review` instead. A queued job whose Workflow never started can expire safely when read, provided no scheduler request is in flight. Checkout takes priority only over waiting work; active previews are not interrupted.

Completed/expired scheduler entries are removed after seven days by the existing hourly cleanup. Uncertain in-flight records remain available for reconciliation.

The product POST retries only after an explicit HTTP 429 rejection. Network errors, timeouts, other HTTP failures, and lost checkpoints never replay it automatically. A timeout can mean the product was created but its response was lost. A `review` design requires operator reconciliation before another attempt; exactly-once external creation is not guaranteed without a documented idempotency key.

The product name includes the first eight characters of the design UUID. To investigate:

1. Find the D1 row by full design UUID, then the Workflow instance using its `workflow_id` (or the design UUID for legacy jobs).
2. Inspect step history and shop products. If the product exists, verify artwork/color/size and recover its variant, mockup, and checkout URL. Never blindly reset/replay the creation step.
3. If no product exists, establish which step failed before allowing a new attempt. A transferred parcel needs its new owner's sign-in.

A design can stay `preview_queued` or `queued` if starting its Workflow returned an ambiguous failure. Check whether the persisted `workflow_id` exists and inspect scheduler records before manually starting it with the original ID/parameters. The bounded queue can safely expose a new-attempt retry only when no request is in flight; superseded jobs are fenced out. Do not turn a lost response into a new design.

The **Saved designs** header link lists saved designs for the signed-in wallet, newest first, with 20 designs per page. It reads existing D1 records across browser sessions and reopens the saved preview or checkout; browsing history does not create products. Captured frames that have never been submitted for preview remain browser-only and are not in this history. Purchase history and automatic reconciliation are not implemented. D1/Workflow inspection is the operator recovery path.

## Launch boundaries

Hidden products are unlisted, not wallet-private: anyone with a checkout link can purchase. Ownership checks apply during preparation. Hidden products count against the catalog limit. Establish an archival policy that preserves active checkouts and fulfillment. Automated archival and order-paid webhooks are not implemented.

The local shirt drawing illustrates placement on the selected side. Scale/position are baked into the exact PNG used for both customization previews and the product. Editing invalidates the prior preview. Generated Fourthwall images replace the drawing in the main preview area. Fourthwall's real mockup is the review point; the job does not release checkout without a valid mockup URL. Sample-print fine glyph details before launch.

The server validates ownership, PNG header/dimensions, and size limits. It does not independently render/attest every uploaded pixel. The browser creates the print, so this is not an artwork-authenticity certificate.

The server derives its Alchemy Ethereum Mainnet RPC endpoint from `ALCHEMY_API_KEY` for native artwork, ownership checks, and smart-contract wallet verification. There is no separate RPC environment variable or public-provider fallback. Wallet pages use only Alchemy’s NFT API, with up to 100 results per page. Set `ALCHEMY_API_KEY` as a Worker secret; missing credentials or upstream errors never fall back to onchain enumeration. The exporter supports compatible 32×32 HTML glyph grids; test later renderers and non-Terrain modes before advertising support. QR wallet pairing is not included.

Resolve current Mathcastles terms for the owner/fulfillment arrangement before commercial launch. The research note records the license encountered; ownership checks alone do not establish unrestricted commercial rights.

## Poster configuration

The configured Enhanced Matte Paper Poster is `pro_15bc29bc8a324d449d`. Supported sizes are 5 × 7, 12 × 18, and 18 × 24 inches. Fourthwall's metadata reports the base 5 × 7 region. Larger full-region layouts are allowlisted in `shared/posters.ts` after live customization checks, rather than inferred for every size in the catalog. Each selection gets a 300-DPI canvas. Current API availability still filters the size list and its geometry.

Live calibration on December 24, 2026 used a full-page border, four colored corner markers, and a central circle. 12 × 18 (`cud_6HbmtNhpS1uqAZ2WpG4z9A`) and 18 × 24 (`cud_M6vuUPs-R6e4JPIUgHh89g`) each returned 14 size-tagged mockups. Inspection of the straight-on images showed all corners and borders with proportional circles. Only media and customizations were created; no products or orders. This checks rendering, not physical print quality.

`GET /api/garment?product=poster` returns the poster; the existing route without a query still returns the shirt. Designs already store `template_id` and `size`, so no new migration is needed. New uploads include `x-print-size` and persist it alongside the PNG dimensions. Preview requests cannot change this snapshot; both workflows validate size-specific dimensions. Older saved 5 × 7 designs without a size snapshot remain compatible only when their dimensions match the requested size. Upload, preview, and checkout resolve that saved ID against the configured templates, rather than the current shirt default. Removing or changing a template blocks unfinished designs tied to the old template. Existing ready checkout links remain usable.

Poster previews and exports fill the page with the background color saved in the selected frame’s capture recipe. The fill uses the captured color, not the currently playing animation. Missing or unsupported colors fall back to white, and translucent colors composite over white paper. Shirts keep transparent margins. Previously prepared previews retain their immutable uploaded PNG; capture or select a frame and generate a new preview to apply a changed fill. Product selection invalidates the active preview and submission ID. Both products retain ownership checks, product creation that retries only explicit rate-limit rejections, and the requirement to review Fourthwall mockups before checkout.

## Shirt gallery curation

`shared/shirt-mockups.ts` filters the Parcel Wear gallery for Comfort Colors template `pro_8be1acca2fe7403f89`. Fourthwall image `style` is `DTG`, not a human/model classification. The curated full-catalog positions are 1, 2, 3, 6, 7, 8, 9, 10, 13, 16, 17, 18, 19, 20. Front/back customization galleries were visually checked separately; filtering uses occurrence order within region groups because the app sorts the selected side first. Legacy 22-image product galleries without region metadata retain catalog order.

This is a template-specific photo mapping, not image recognition. Unknown templates or gallery shapes show an unavailable message and no checkout action rather than unclassified photos. If Fourthwall changes its photography, revalidate the mappings even when counts/region tags stay the same. Filtering happens in the app; stored galleries and Fourthwall store photography are unchanged.

New Comfort Colors customizations include a transparent PNG on the opposite region to make Fourthwall render the blank side. The 100 × 100 transparent PNG is registered once and its media ID is cached in R2 at `system/blank-preview-image-v1.json`. Delete that cache object if switching Fourthwall stores or if the registered media is removed. Only customization previews receive this extra region; product creation still sends exactly the selected artwork region, so this does not add a second print charge or change the ordered design. Posters retain their single-region rendering. Existing prepared previews are immutable; generate a new preview to include the opposite side.

A live two-sided preview (`cud_5zapDa_AQTiPhHgF4bt8fw`) was checked on December 24, 2026: 22 images returned, including correctly blank back views; the curated gallery retains 14 product-only images. The check created media and a customization, with no product or order.

## Database migrations during deployment

Deployments must apply remote D1 migrations before publishing Worker code. `bun run deploy` performs both steps; a plain `wrangler deploy` does not apply migrations. Cloudflare Git builds should use `bun run deploy` as their deploy command. Missing `0002_previews.sql` columns cause design uploads to fail with HTTP 502 even when catalog and artwork reads succeed. Check with `bunx wrangler d1 migrations list terraform-shirts --remote` and apply pending migrations with `bunx wrangler d1 migrations apply terraform-shirts --remote`.

## Scheduler rollout and verification

Apply `0003_fourthwall_scheduler.sql` before deploying this code (`bun run deploy` already applies remote migrations). Local development uses `bun run db:local`; it does not update production. Drain or reconcile active old-version Workflows before rollout because the new steps and per-attempt IDs differ. Do not replay an old `creating`/`rendering` job as a fresh attempt.

Unit tests simulate bursts, priority, minute-boundary pacing, both Retry-After formats, shared cooldowns, bounded waits, lost checkpoints, explicit busy-state retries, and ambiguous product failures. Browser tests cover queued/rendering labels and restoring/retrying saved designs without re-uploading. Commerce tests mock Fourthwall; they never place orders.
