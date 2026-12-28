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

A stable design UUID is reused for retries in the current editor. Upload retries cannot replace its saved PNG. A new checkout atomically changes `saved` to `queued`, persisting the selected color/size and a Workflow ID. Only `queued` can claim the external product creation step. Legacy `preview_ready` designs and safely expired `preview_busy`/`checkout_busy` designs can also enter this direct product path. Active preview jobs cannot be bypassed. Template, region, saved size, PNG dimensions, and previously selected color are validated before queuing.

Each explicitly requested preparation attempt has a separate persisted `workflow_id`, passed as `runId` and used as the Workflow instance ID. Duplicate requests atomically reuse the active attempt; a safe busy-state retry creates a new attempt for the same design. Older attempts cannot acquire permits after being superseded. Legacy jobs without `runId` retain their original design-based lookup.

Checkout: check private session/selection → upload/register media if needed → persist registered image → queue/claim/create product → fetch selected variant → validate production mockups → save gallery/checkout. Registered media is reused on a safe queue retry. No customization render or blank-side upload runs for new checkouts. New shirt designs can include both front and back: each included PNG is registered and checkpointed, then both regions are sent in the same product POST. The configured profit margin applies once. The standalone preview endpoint/Workflow remains for existing integrations: `saved` or `preview_busy` → `preview_queued` → `rendering` → `preview_ready`, without creating a product.

Workflows use a D1-backed scheduler, not a Cloudflare Queue. The `fourthwall_queue` table orders waiting requests by checkout priority, then enqueue time and request ID. `fourthwall_limits` holds each bucket’s next available time and upstream cooldown. A transactional D1 batch grants one waiter and marks it in flight. No extra binding or service subscription is required.

- Combined product/customization rendering: at least 16 seconds between the end of one request and the next start (at most four starts per minute).
- Upload URLs: at least four seconds between requests (at most fifteen starts per minute), including the blank-side preview image.
- Other scheduled authenticated calls: at least 250 milliseconds apart.
- A permit reserves a two-minute request lease plus spacing. An uncertain request keeps that reservation until it expires. Late completion cannot release a newer job’s permit.
- Fourthwall limits are per shop; other integrations using this shop can still consume quota. A received HTTP 429 extends the affected bucket’s shared cooldown. `Retry-After` seconds and HTTP dates are honored; missing/invalid headers use sixty seconds. Requests still pass through normal pacing and priority after waiting.

The preparation admission deadline is five minutes from enqueue. Requests already in flight can finish after that deadline. After product creation succeeds, fetching checkout details gets a separate two-minute completion budget; failure there never permits product recreation. The UI keeps one preparation label and a spinner through redirect, showing a reassurance after 12 seconds and automatic rate-limit retry notices immediately. Status reads poll every second for the first 30 seconds of each active phase, then every three seconds; errors also back off to three seconds. Artwork composition and guest session setup run concurrently before upload. These reads do not call Fourthwall or change its shared request pacing. Queue expiry before an accepted render/product transitions to `preview_busy` or `checkout_busy`, offering an explicit retry using the same saved design. Accepted or ambiguous operations go to `review` instead. A queued job whose Workflow never started can expire safely when read, provided no scheduler request is in flight. Checkout takes priority only over waiting work; active previews are not interrupted.

Completed/expired scheduler entries are removed after seven days by the existing hourly cleanup. Uncertain in-flight records remain available for reconciliation.

The product POST retries only after an explicit HTTP 429 rejection. Network errors, timeouts, other HTTP failures, and lost checkpoints never replay it automatically. A timeout can mean the product was created but its response was lost. A `review` design requires operator reconciliation before another attempt; exactly-once external creation is not guaranteed without a documented idempotency key.

The product name includes the first eight characters of the design UUID. To investigate:

1. Find the D1 row by full design UUID, then the Workflow instance using its `workflow_id` (or the design UUID for legacy jobs).
2. Inspect step history and shop products. If the product exists, verify artwork/color/size and recover its variant, mockup, and checkout URL. Never blindly reset/replay the creation step.
3. If no product exists, establish which step failed before allowing a new attempt.

A design can stay `preview_queued` or `queued` if starting its Workflow returned an ambiguous failure. Check whether the persisted `workflow_id` exists and inspect scheduler records before manually starting it with the original ID/parameters. The bounded queue can safely expose a new-attempt retry only when no request is in flight; superseded jobs are fenced out. Do not turn a lost response into a new design.

The **Saved designs** header link lists saved designs for the signed-in wallet, newest first, with 20 designs per page. It reads existing D1 records across browser sessions and reopens the saved preview or checkout; browsing history does not create products. Captured frames that have never been uploaded remain browser-only and are not in this history. Purchase history and automatic reconciliation are not implemented. D1/Workflow inspection is the operator recovery path.

## Launch boundaries

Hidden products are unlisted, not wallet-private: anyone with a checkout link can purchase. Anyone can prepare a checkout from their own preview, without NFT ownership. Hidden products count against the catalog limit. Establish an archival policy that preserves active checkouts and fulfillment. Automated archival and order-paid webhooks are not implemented.

The local shirt preview illustrates placement on the selected side. Scale/position are baked into the exact uploaded PNG. Editing invalidates the prior design. During a fresh checkout, the local preview remains visible through product creation and redirect; no production gallery is mounted in its place. Saved designs show their production gallery with a stable design key. Checkout never releases a link without valid production mockups. Restoring a saved design alone never resumes product creation or redirects. Sample-print fine glyph details before launch.

The server validates private session access, PNG header/dimensions, and size limits. It does not independently render/attest every uploaded pixel. The browser creates the print, so this is not an artwork-authenticity certificate.

The server derives its Alchemy Ethereum Mainnet RPC endpoint from `ALCHEMY_API_KEY` for native artwork and smart-contract wallet verification. There is no separate RPC environment variable or public-provider fallback. Wallet pages use only Alchemy’s NFT API, with up to 100 results per page. Set `ALCHEMY_API_KEY` as a Worker secret; missing credentials or upstream errors never fall back to onchain enumeration. The exporter supports compatible 32×32 HTML glyph grids; test later renderers and non-Terrain modes before advertising support. QR wallet pairing is not included.

Resolve current Mathcastles terms for the owner/fulfillment arrangement before commercial launch. The research note records the license encountered; ownership checks alone do not establish unrestricted commercial rights.

## Poster configuration

The configured Enhanced Matte Paper Poster is `pro_15bc29bc8a324d449d`. Supported sizes are 5 × 7, 12 × 18, and 18 × 24 inches. Fourthwall's metadata reports the base 5 × 7 region. Larger full-region layouts are allowlisted in `shared/posters.ts` after live customization checks, rather than inferred for every size in the catalog. Each selection gets a 300-DPI canvas. Current API availability still filters the size list and its geometry.

Live calibration on December 24, 2026 used a full-page border, four colored corner markers, and a central circle. 12 × 18 (`cud_6HbmtNhpS1uqAZ2WpG4z9A`) and 18 × 24 (`cud_M6vuUPs-R6e4JPIUgHh89g`) each returned 14 size-tagged mockups. Inspection of the straight-on images showed all corners and borders with proportional circles. Only media and customizations were created; no products or orders. This checks rendering, not physical print quality.

`GET /api/garment?product=poster` returns the poster; the existing route without a query still returns the shirt. Designs already store `template_id` and `size`, so no new migration is needed. New uploads include `x-print-size` and persist it alongside the PNG dimensions. Preview requests cannot change this snapshot; both workflows validate size-specific dimensions. Older saved 5 × 7 designs without a size snapshot remain compatible only when their dimensions match the requested size. Upload, preview, and checkout resolve that saved ID against the configured templates, rather than the current shirt default. Removing or changing a template blocks unfinished designs tied to the old template. Existing ready checkout links remain usable.

Poster previews and exports fill the page with the background color saved in the selected frame’s capture recipe. The fill uses the captured color, not the currently playing animation. Missing or unsupported colors fall back to white, and translucent colors composite over white paper. Shirts keep transparent margins. Previously prepared previews retain their immutable uploaded PNG; capture or select a frame and generate a new preview to apply a changed fill. Product selection invalidates the active preview and submission ID. Both products support guest checkout, product creation that retries only explicit rate-limit rejections, and production mockup validation before checkout is released, without a separate buyer confirmation step.

## Shirt gallery curation

`shared/shirt-mockups.ts` filters the Parcel Wear gallery for Comfort Colors template `pro_8be1acca2fe7403f89`. Fourthwall image `style` is `DTG`, not a human/model classification. The curated full-catalog positions are 1, 2, 3, 6, 7, 8, 9, 10, 13, 16, 17, 18, 19, 20. Front/back customization galleries were visually checked separately; filtering uses occurrence order within region groups because the app sorts the selected side first. Legacy 22-image product galleries without region metadata retain catalog order.

This is a template-specific photo mapping, not image recognition. Unknown templates or gallery shapes show an unavailable message and no checkout action rather than unclassified photos. If Fourthwall changes its photography, revalidate the mappings even when counts/region tags stay the same. Filtering happens in the app; stored galleries and Fourthwall store photography are unchanged.

Standalone Comfort Colors customizations include a transparent PNG on the opposite region to make Fourthwall render the blank side. The 100 × 100 transparent PNG is registered once and its media ID is cached in R2 at `system/blank-preview-image-v1.json`. Delete that cache object if switching Fourthwall stores or if the registered media is removed. Only customization previews receive this extra region; product creation sends only the included artwork regions. Empty sides are omitted; two-sided designs send both actual artworks and incur Fourthwall’s additional print cost. Posters retain their single-region rendering. Existing prepared previews are immutable; generate a new preview to include the opposite side.

A live two-sided preview (`cud_5zapDa_AQTiPhHgF4bt8fw`) was checked on December 24, 2026: 22 images returned, including correctly blank back views; the stored gallery contains 14 approved product-only images; the current UI shows the straight-on front and back view 16 only. The check created media and a customization, with no product or order.

## Database migrations during deployment

Deployments must apply remote D1 migrations before publishing Worker code. `bun run deploy` performs both steps; a plain `wrangler deploy` does not apply migrations. Cloudflare Git builds should use `bun run deploy` as their deploy command. Missing `0002_previews.sql` columns cause design uploads to fail with HTTP 502 even when catalog and artwork reads succeed. Check with `bunx wrangler d1 migrations list terraform-shirts --remote` and apply pending migrations with `bunx wrangler d1 migrations apply terraform-shirts --remote`.

## Scheduler rollout and verification

Apply `0003_fourthwall_scheduler.sql` before deploying this code (`bun run deploy` already applies remote migrations). Local development uses `bun run db:local`; it does not update production. Drain or reconcile active old-version Workflows before rollout because the new steps and per-attempt IDs differ. Do not replay an old `creating`/`rendering` job as a fresh attempt.

Unit tests simulate bursts, priority, minute-boundary pacing, both Retry-After formats, shared cooldowns, bounded waits, lost checkpoints, explicit busy-state retries, and ambiguous product failures. Browser tests cover queued/rendering labels and restoring/retrying saved designs without re-uploading. Commerce tests mock Fourthwall; they never place orders.

## Exploration and guest previews

`GET /api/explore` uses 120-item pages from the canonical index, falling back to bounded 60-item Terraforms pages through Alchemy NFT API, with upstream caching and an IP rate limit. It needs the existing Alchemy key, not a new service. Native artwork still comes from `tokenHTML` only.

`POST /api/preview-session` creates a separate 12-hour HttpOnly guest cookie using hashed keys in the existing sessions table. Guest identities cannot authenticate wallet endpoints. Design access requires the matching guest or wallet session; IDs alone grant no access. Uploads are capped at 10 per IP per hour and 10 per principal per hour. The existing render queue controls Fourthwall requests. Guest preview rendering does not check token ownership and never creates a product.

Purchase accepts the buyer’s private guest or wallet session. A signed-in buyer may claim their own saved browser artwork, completed preview, or safely expired preparation for wallet history without NFT ownership. Active jobs cannot be claimed; the PNG and design UUID stay unchanged. The product endpoint and ProductWorkflow do not require NFT ownership. No migration is needed. Guest sessions expire through existing cleanup, but abandoned design/PNG retention still needs an operator policy. The wallet history includes previews after they are claimed for purchase.

## Canonical collection index

The index is isolated from commerce:

- Worker: `parcel-wear-indexer` (`indexer/wrangler.jsonc`), no public HTTP route.
- D1: `parcel-wear-index`, binding `PARCEL_INDEX`.
- R2: `parcel-wear-media`, binding `PARCEL_MEDIA`.
- Queues: `parcel-wear-index-jobs` and `parcel-wear-index-dlq`.
- Browser Run: `BROWSER`. Only the existing `ALCHEMY_API_KEY` secret is needed.

Deploy with `bun run index:deploy`. The root `bun run dev` migrates both local databases. Deploy the main app separately to publish its index bindings and UI; deploying the indexer alone does not change parcelwear.com. Ensure `wrangler d1 migrations apply PARCEL_INDEX --remote` has run before the first app deployment. Preview environments should bind their own databases/buckets; never attach an indexer producer or consumer to an app preview.

Start a bounded run with `bun run index:start --count 5`. `--start 5 --count 20` selects an enumeration range; `--full` explicitly requests all minted parcels. This uses `totalSupply`/`tokenByIndex`, not an assumed contiguous range of token IDs. `--tokens 1674,40,48,1,11` queues the fidelity sample directly. The operator script uses the local Alchemy key for read-only canonical calls and Wrangler authentication for D1. It does not expose an administrative endpoint or require a new signing key.

Runs pin a finalized block number/hash and persist their cursor. Enumeration and dispatch are capped at 100 jobs per minute; enumeration reads use five concurrent RPC calls. Admission pauses before adding another enumeration/refresh batch when it would exceed 500 outstanding jobs. Consumers run at concurrency five, handling up to five messages sequentially per batch. Each batch lazily opens one Chromium browser; every rendered parcel uses a fresh isolated context, closed before the next parcel. The browser closes in the batch's finally block. Contract outputs are fetched concurrently at the pinned block, and independent R2 writes overlap.

The consumer uses a database lease, acknowledges only after immutable assets and the current pointer are saved, and retries failures with increasing delays. A duplicate cannot replace a newer block's pointer. Failed delivery reaches the dead-letter queue after three retries. Only abandoned **working** leases are recovered after 30 minutes; waiting **queued** messages are never redispatched just because a backlog is old. Monitor D1 failed/queued rows and the dead-letter queue, including delivery exhaustion outside a claimed attempt. Logs exclude authenticated provider error strings.

Apply `indexer/migrations/0002_timings.sql` before this indexer deployment. Every completed/failed attempt logs structured stage timings; the latest attempt's `metrics_json` and `duration_ms` are retained on the job. Nested/parallel stage durations overlap and must not be summed. `referenceVerification` is additional QA work, excluded when estimating ordinary processing time.

With `VERIFY_THUMBNAILS=true`, cache reuse is bypassed and both PNGs must be byte-identical to a separate fresh browser running the frozen original renderer. Mismatches fail before publishing the thumbnails or current pointer. Use this for validation samples, then set false for the backfill after the sample passes. Rendering policy, original SVG, embedded fonts, logical viewport, CSS frame zero, PNG format and both output resolutions remain unchanged. Font-load errors and incorrect PNG dimensions fail closed.

Use `bun run index:start --block <finalized-block> --full` to continue a validated sample at the same chain snapshot. Existing `(token_id, block_number)` jobs are preserved, including successful and failed jobs; starting the run does not silently retry failed rows. This avoids re-rendering completed benchmark tokens. Without `--block`, a new finalized snapshot is selected.

`REFRESH_ENABLED=true` revalidates up to ten indexed parcels per minute once they are at least 24 hours old, covering time-driven changes as well as changed state. It does not discover newly minted IDs automatically; repeat an enumeration run to expand coverage. This is periodic polling, not immediate event-driven invalidation. Native detail views always fetch current contract HTML and metadata. Unchanged SVG hashes/policy reuse existing thumbnails without another Browser Run session. Original HTML/metadata remain versioned by content hash. Old assets are retained; add a retention policy only after deciding archival requirements.

The gallery uses a documented still policy, `canonical-svg-css-frame-zero-v1`: scripts disabled, fonts loaded, CSS paused at zero. PNG widths are 776 and 1164; the frontend uses responsive `srcset`, lazy loading and level/zone filters. R2 originals are private. Only SHA-256-named PNG objects are served publicly, with immutable caching and ETags; HTML never executes on the app origin. If the index is empty, collection browsing falls back to Alchemy until the first successful publication. Once populated, the gallery shows indexed parcels; any valid token ID can still be opened directly while backfill proceeds.

Inspect status with `bun run index:status`, or query the individual resources:

```sh
bunx wrangler d1 execute PARCEL_INDEX --config indexer/wrangler.jsonc --remote \
  --command "SELECT state, COUNT(*) AS count FROM index_jobs GROUP BY state"
bunx wrangler d1 execute PARCEL_INDEX --config indexer/wrangler.jsonc --remote \
  --command "SELECT * FROM index_runs ORDER BY created_at DESC LIMIT 5"
bunx wrangler queues info parcel-wear-index-jobs
bunx wrangler tail --config indexer/wrangler.jsonc
```

To stop new refresh work, set `REFRESH_ENABLED=false` and redeploy the indexer. To pause an enumeration, set that run's state to `paused`; restore `pending` to resume its saved cursor. Pause queue delivery separately to halt jobs already queued. Before retrying a failed row, inspect the problem, reset that specific job to `pending` with `attempts=0`, and resolve its DLQ entry. Rendering is idempotent; this procedure does not apply to Fourthwall product jobs, whose ambiguous POST failures must not be replayed.

Pilot verified on 25 December 2026: parcels 1, 11, 40, 48 and 1674 at block 26710506, five successes, one attempt each. Downloaded originals/manifests/PNGs passed SHA-256 checks. The full collection had not been started at this pilot stage. Initial Cron Trigger propagation can take time; the pilot was explicitly submitted through the authenticated Cloudflare Queues API while the cron propagated.

The cron producer was subsequently verified without manual queue submission: a one-token enumeration run at block 26710570 advanced its cursor to `enumerated`, and parcel 1 completed in one attempt. Daily revalidation is enabled. The subsequent optimized benchmark and full-backfill launch are recorded in [indexer throughput validation](indexer-throughput.md).

## Two-sided design storage

Apply `0004_design_prints.sql` before deploying the front/back editor. It adds nullable `prints_json`; old designs retain their original single-print fields and remain readable. New saves atomically persist every included region and its immutable artwork key, dimensions, and placement in one design row. Duplicate uploads cannot replace that snapshot. Registered media IDs are persisted per side under the active Workflow ID. A safe retry can reuse an already-uploaded side; ambiguous product creation still requires review.

Drain or reconcile active old-version commerce Workflows before this rollout: a cached `load-design` result from older code will not contain the print manifest expected by the new upload steps. Do not reset an uncertain product job. Local migrations and mocked tests do not migrate production or validate a live two-sided order.

The public catalog provides the one-print base price, not an additional-region surcharge. The Comfort Colors front_large + back_large estimate adds $5.95 once, before whole-dollar display rounding. This allowance was verified on December 28, 2026 against existing Fourthwall product `3f70e5bc-8fe4-4f6e-8035-0ef061ae7ea5`: Black S–XL cost $21.40 versus the catalog’s $15.45, with the same $5.95 difference for 2XL–4XL. Its retail price includes the configured $5 markup. This is a template-specific estimate calibrated from Black variants, not a live quote for every color; revalidate it if fulfillment pricing or template regions change. Unknown templates retain the “+” fallback. The allowance affects only the displayed estimate: Fourthwall still calculates actual production cost, and the product request adds the configured markup once.
