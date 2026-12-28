# PR previews

Cloudflare Workers Builds owns previews under the existing `terraform-shirts` Worker. Each branch gets a native Preview URL, and Cloudflare posts its build status and URL on the PR. GitHub Actions runs checks; it does not deploy previews.

## What works

The shared application supports real gallery/search, zoom, native artwork playback, capture, shirt/poster controls, prices, and PNG downloads. `APP_MODE=preview` selects the read-only handler in `worker/pr-preview.ts` before production API routing. Public artwork and catalog reads use an allowlist of production HTTP endpoints; browser cookies and credentials are never forwarded. Captures stay in the browser.

Checkout, uploads, sign-in, and saved-design history are disabled. Preview settings contain no Alchemy or Fourthwall secrets and no production storage or Workflow bindings. This checks the frontend and capture experience; production API and commerce changes still need local tests. Moving deployment to native Previews does not make this a full commerce staging environment.

## Cloudflare configuration

In **terraform-shirts → Settings → Builds**:

- Keep the production branch set to `main` and preserve its existing build/deploy commands.
- Keep **Enable Preview Builds** enabled.
- The preview build command is `bun run build`.
- The preview deploy command is `npx wrangler preview` (optionally add `--ignore-base-config` to use only the committed settings).
- Keep **Previews Base** runtime secrets empty. No production credentials are needed.

The root `wrangler.jsonc` contains the `previews` block. Vite carries it into `dist/terraform_shirts/wrangler.json`. Preview settings select `APP_MODE=preview`, blank commerce variables, and the isolated D1/R2 resources below. Production retains `APP_MODE=production` and its existing bindings. The shared `global_fetch_strictly_public` flag makes preview HTTP reads reach the public storefront Worker rather than bypassing it to an origin server.

Cloudflare builds on branch pushes independently of GitHub CI; a working Preview URL does not mean all tests passed. Require CI before merging. Subsequent pushes update the same branch URL. Use Cloudflare's preview auto-delete setting to clean up when its Git branch is deleted.

For external contributions, review changes before bringing them onto a branch in the connected repository for a hosted preview. Do not assume the old GitHub environment approval gate applies: that deployment workflow has been removed. Untrusted builds must never receive production secrets or an unrestricted production deployment token.

## Resources and isolation

| Resource                                 | Preview use                         |
| ---------------------------------------- | ----------------------------------- |
| D1 `parcel-wear-pr-previews` (`DB`)      | Request rate limits                 |
| R2 `parcel-wear-pr-previews` (`ARTWORK`) | Cache of public API/media responses |

These resources are shared between previews and separate from production. R2 entries expire logically after 1–5 minutes for API data and one day for thumbnails; the existing seven-day bucket lifecycle removes old objects. Preview migrations live in `preview/migrations`; maintainers apply approved schema changes explicitly to the preview database. Branch builds must not run production migrations.

Preview URLs are public and Cloudflare marks them no-index. Keep private captures and credentials out of preview storage. Contributors' code can access shared preview storage once deployed.

## Local workflow

`bun run dev` and `bun run dev:demo` retain their existing behavior. For the read-only live-data mode locally:

```sh
bun run dev:pr-preview
```

Open http://127.0.0.1:5177. `preview/local.jsonc` uses the same Worker entry point with local-only storage and no credentials; it is not a hosted deployment configuration. Public artwork reads require network access.

Maintainers can create a native preview manually with:

```sh
bun run build
bunx wrangler preview --name my-branch --ignore-base-config
```

This targets `terraform-shirts` and uses only its `previews` settings. Never use `bun run deploy` for a PR preview: that command applies production migrations and publishes production.

## Migration from the separate preview Worker

The custom deployment/cleanup workflows, artifact upload, and deployment script are removed. Once this migration is merged and native branch builds are verified, retire the old `parcel-wear-pr-previews` **Worker**, its hosted previews, the two GitHub preview environments, and their `CLOUDFLARE_PREVIEW_API_TOKEN` secrets. Revoke the old token in Cloudflare. Retain the identically named **D1 database and R2 bucket**, which native previews now use.

Existing branches based on an older `main` need the migration changes before Cloudflare can build their previews. Their root configuration does not yet contain the required `previews` block.

References: [Cloudflare Preview configuration](https://developers.cloudflare.com/workers/previews/configuration/), [build branches](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/), [resource isolation](https://developers.cloudflare.com/workers/previews/resources/).
