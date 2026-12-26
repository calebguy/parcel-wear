# Indexer throughput and fidelity validation

Validated on December 25, 2026 at finalized Ethereum block **26710634**.

The sample contains the first 100 minted enumeration entries plus parcel 1674: **101 distinct parcels**. It includes the existing legacy, v1, v2, and antenna fidelity samples (1, 11, 40, 48, 1674).

## Quality gate

- All 101 jobs completed on their first attempt; no failed jobs or retries.
- Both PNG sizes for every parcel were compared byte-for-byte against the frozen original fresh-browser renderer: **202 exact matches**.
- The reference used the exact same canonical SVG and Chromium version as the optimized renderer. Comparison failures prevent thumbnail/current-pointer publication; they never select a lower-quality fallback.
- Downloaded manifests and both PNG sizes for all five original fidelity samples from R2: **15 objects passed content-address SHA-256 checks**. PNG dimensions were exactly 776 × 1120 and 1164 × 1680.
- Unchanged: canonical contract calls, finalized block/hash validation, original SVG and embedded fonts, 388 × 560 logical viewport, device scales 2/3, CSS frame zero, script/network isolation, and lossless PNG output.
- Runtime checks reject font errors and incorrect image dimensions. Immutable original sources and rendering provenance remain archived in R2.

These checks establish equivalence to the existing canonical still renderer for the sampled parcels. They do not establish pixel identity between different browser engines, change the documented still policy, or turn a still into a representation of every animation frame.

## Measured timings

The 101-parcel processing window was approximately **126.7 seconds**, including the extra fresh-browser verification of every parcel. Queue delivery ramped up during the run. This is a small-run observation, not a full-collection completion promise.

Mean time per parcel:

| Stage | Milliseconds |
| --- | ---: |
| Canonical block and contract reads | 130.5 |
| Optimized browser rendering, including amortized launches | 856.2 |
| Source, PNG, and manifest storage | 1141.8 |
| D1 publication | 117.7 |
| Other coordination/lookup overhead | 97.6 |
| Additional reference-render verification | 1238.2 |
| Total with verification | 3582.0 |

The arithmetic total excluding reference verification is 2343.8 ms. It is not a separately measured production-throughput benchmark. Nested RPC and screenshot timers overlap their parent stage and must not be added again. The optimized path launched 21 browsers for 101 parcels, with an isolated context per parcel. Reference browsers are additional validation-only work.

## Full backfill

The optimized indexer is deployed as version `f33eee38-9213-41a1-baee-fa7ae5b6dc19`, with `VERIFY_THUMBNAILS=false` after the quality gate passed. Normal rendering checks remain enabled.

Run `42a7c190-2934-4118-95ed-97cdb79c6e62` continues at the same block from enumeration offset 100 through supply 9911. The completed sample jobs are retained; the later occurrence of parcel 1674 is deduplicated by token/block. The run is resumable in D1 and executes on Cloudflare independently of the development machine.

Configured bounds: five concurrent consumers, five sequential messages per batch/browser, 100 enumeration/dispatch jobs per minute, five parallel enumeration reads, and backpressure before exceeding 500 outstanding jobs. Queued messages have four-day retention; waiting jobs are not repeatedly re-enqueued as expired worker leases. The dead-letter queue and failed rows still require inspection if errors occur.

Check live progress with `bun run index:status`. An `enumerated` run means all IDs have been scheduled, **not** that every render has finished. Confirm 9911 indexed parcels at the target snapshot, all jobs done, and no failures before declaring the backfill complete.

Only the indexer was deployed by this change. The main site's pending exploration/UI changes and production deployment are separate.
