# PR previews

PR previews use Cloudflare Worker Previews under the separate `parcel-wear-pr-previews` Worker. Production remains `terraform-shirts`. A successful deployment posts a public URL on the PR; Cloudflare adds a no-index header to Preview URLs.

## What works

The normal frontend supports the real gallery, search, zoom, native artwork playback, capture, shirt/poster options, prices, and PNG downloads. Public gallery/artwork/catalog reads go through an allowlist of production HTTP endpoints. Browser cookies and credentials are never forwarded. Captures remain in the browser.

Checkout, server uploads, wallet sign-in, and saved-design history are disabled. No Alchemy or Fourthwall secrets are installed on previews. This mode checks the frontend and capture experience; changes to production API routes need local tests. It is not a full commerce staging environment.

`bun run dev` keeps its existing live-service behavior. `bun run dev:demo` remains the credential-free synthetic demo. To run the real-data preview locally, use `bun run dev:pr-preview` at http://127.0.0.1:5177. That command uses local preview storage but needs network access to the public production API.

## Deployment flow

1. The ordinary `pull_request` CI workflow runs checks, builds `dist-preview`, and uploads an artifact. This job has no deployment secrets.
2. The `workflow_run` deployment workflow runs trusted scripts from `main`. It verifies the successful CI run still corresponds to the open PR's current commit.
3. PRs authored by `calebguy` from this repository deploy automatically through `pr-preview-owner`. Other contributions use `pr-preview-contributor`, which requires Caleb's approval in GitHub's **Review deployments** UI. A new commit requires a new deployment approval.
4. The deployment job installs only main-branch dependencies, downloads the built artifact, and reconstructs Wrangler configuration from trusted main-branch settings. It never runs PR build scripts with the Cloudflare token, and ignores artifact-supplied bindings/configuration.
5. Cloudflare creates or updates `pr-N`, the workflow checks its storage health, and updates the PR comment with the URL and commit SHA.
6. Closing or merging the PR removes `pr-N`. The cleanup workflow uses only `main`; it never checks out the PR's code.

Both GitHub deployment environments allow only main-branch workflows. Fork CI may also require GitHub's standard first-time-contributor approval before tests run. Preview deployment approval is a separate step.

Previews are public and do not contain private store data. Do not put confidential captures, credentials, or production bindings in this environment. A contributor preview executes that contributor's Worker code with access to shared preview storage, so review unfamiliar changes before approving deployment.

## Resources

| Resource                         | Purpose                                                        |
| -------------------------------- | -------------------------------------------------------------- |
| Worker `parcel-wear-pr-previews` | Parent for native Cloudflare PR previews                       |
| D1 `parcel-wear-pr-previews`     | Preview request rate limits; no production sessions or designs |
| R2 `parcel-wear-pr-previews`     | Cache of public artwork, thumbnails, and catalog responses     |

Resources are shared between previews and isolated from production. R2 cache entries expire logically after 1–5 minutes for API data and one day for thumbnails; a seven-day bucket lifecycle removes old objects. Schema changes should use a separately provisioned preview database rather than migrating the shared one from a PR.

The initial schema lives in `preview/migrations`. Maintainers apply approved migrations with:

```sh
bunx wrangler d1 migrations apply DB --remote --config preview/wrangler.jsonc
```

PR workflows never apply arbitrary branch migrations remotely. Preview D1 rate-limit rows can be cleared by a maintainer without affecting production.

## GitHub credential

Set the environment secret `CLOUDFLARE_PREVIEW_API_TOKEN` in both `pr-preview-owner` and `pr-preview-contributor`. Use a dedicated token with Workers Editor access scoped to the existing `parcel-wear-pr-previews` Worker. Binding the existing D1/R2 resources does not require direct database or bucket API permissions. No production Worker or zone permissions are needed.

Keep the token in environment secrets, not repository-wide secrets. A trusted maintainer can rotate it using GitHub settings or `gh secret set CLOUDFLARE_PREVIEW_API_TOKEN --env ENVIRONMENT` with secure stdin. Do not put it in source or command arguments.

To retry deployment after fixing credentials, rerun the deployment workflow or dispatch **Deploy PR preview** with the successful CI run ID. It rejects closed PRs and outdated commits. If an artifact has expired after three days, rerun CI first.

## Future checkout staging

Real checkout requires dedicated non-production Workflows and a separate Fourthwall shop. Do not add production store credentials to PR previews. A Workflow binding calls the deployed Workflow's code; it does not automatically become a branch-specific Workflow.

References: [Cloudflare Previews](https://developers.cloudflare.com/workers/previews/get-started/), [resource isolation](https://developers.cloudflare.com/workers/previews/resources/), [Workers token scope](https://developers.cloudflare.com/workers/authorization/workers/).
