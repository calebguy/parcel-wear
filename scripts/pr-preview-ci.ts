import { appendFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const REPOSITORY = 'calebguy/parcel-wear';
const WORKER = 'parcel-wear-pr-previews';

async function github(path: string) {
  const result = Bun.spawn(['gh', 'api', `repos/${REPOSITORY}/${path}`], {
    stdout: 'pipe',
    stderr: 'inherit',
  });
  const body = await new Response(result.stdout).text();
  if (await result.exited) throw new Error('GitHub API request failed.');
  return JSON.parse(body);
}

async function output(values: Record<string, string | number>) {
  const content = Object.entries(values)
    .map(([key, value]) => `${key}=${value}\n`)
    .join('');
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, content);
  else console.log(content);
}

function positiveInteger(value: string | undefined) {
  if (!value || !/^[1-9]\d*$/.test(value))
    throw new Error('Expected a positive numeric identifier.');
  return Number(value);
}

async function resolveRun(runId: number) {
  const run = await github(`actions/runs/${runId}`);
  if (
    run.event !== 'pull_request' ||
    run.conclusion !== 'success' ||
    run.path !== '.github/workflows/ci.yml'
  )
    return output({ deploy: 'false' });
  const pulls = await github(`commits/${run.head_sha}/pulls`);
  const pull = pulls.find(
    (item: {
      state: string;
      head: { sha: string };
      base: { ref: string; repo: { full_name: string } };
    }) =>
      item.state === 'open' &&
      item.head.sha === run.head_sha &&
      item.base.ref === 'main' &&
      item.base.repo.full_name === REPOSITORY,
  );
  if (!pull) return output({ deploy: 'false' });
  const trusted = pull.user.login === 'calebguy' && pull.head.repo.full_name === REPOSITORY;
  await output({
    deploy: 'true',
    pr: pull.number,
    sha: pull.head.sha,
    environment: trusted ? 'pr-preview-owner' : 'pr-preview-contributor',
  });
}

async function currentPull(pr: number) {
  const pull = await github(`pulls/${pr}`);
  if (
    pull.state !== 'open' ||
    pull.head.sha !== process.env.PREVIEW_SHA ||
    pull.base.ref !== 'main'
  )
    throw new Error(
      'This preview is stale or its pull request is closed. Run CI on the current commit.',
    );
  return pull;
}

async function rejectSymlinks(directory: string) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw new Error('Preview artifacts must not contain symlinks.');
    if (entry.isDirectory()) await rejectSymlinks(resolve(directory, entry.name));
  }
}

export async function prepareDeployment(artifactDirectory: string) {
  const artifact = resolve(artifactDirectory);
  await rejectSymlinks(artifact);
  const source = Bun.JSONC.parse(await Bun.file('preview/wrangler.jsonc').text()) as Record<
    string,
    unknown
  >;
  if (source.name !== WORKER) throw new Error('Unexpected preview Worker configuration.');
  // Only trusted main-branch settings reach Wrangler. Ignore all configuration in the PR artifact.
  const config = {
    name: WORKER,
    account_id: source.account_id,
    main: resolve(artifact, 'parcel_wear_pr_previews/index.js'),
    no_bundle: true,
    compatibility_date: source.compatibility_date,
    compatibility_flags: source.compatibility_flags,
    assets: { ...(source.assets as object), directory: resolve(artifact, 'client') },
    previews: source.previews,
  };
  if (!(await Bun.file(config.main).exists())) throw new Error('Missing preview Worker bundle.');
  await mkdir('.preview-deploy', { recursive: true });
  const path = resolve('.preview-deploy/wrangler.json');
  await writeFile(path, JSON.stringify(config));
  return path;
}

async function deletePreview(pr: number) {
  const command = Bun.spawn(
    [
      'bunx',
      '--no-install',
      'wrangler',
      'preview',
      'delete',
      '--config',
      'preview/wrangler.jsonc',
      '--name',
      `pr-${pr}`,
      '--skip-confirmation',
    ],
    { stdout: 'pipe', stderr: 'pipe' },
  );
  const [stdout, stderr, status] = await Promise.all([
    new Response(command.stdout).text(),
    new Response(command.stderr).text(),
    command.exited,
  ]);
  if (status && !/code: 10025/.test(stderr)) throw new Error(`Preview cleanup failed: ${stderr}`);
  console.log(status ? 'Preview was already absent.' : stdout);
}

async function deploy(pr: number) {
  await currentPull(pr);
  const config = await prepareDeployment('.preview-artifact');
  const command = Bun.spawn(
    [
      'bunx',
      '--no-install',
      'wrangler',
      'preview',
      '--config',
      config,
      '--name',
      `pr-${pr}`,
      '--ignore-base-config',
      '--json',
    ],
    { stdout: 'pipe', stderr: 'inherit' },
  );
  const result = await new Response(command.stdout).text();
  if (await command.exited) throw new Error(`Preview deployment failed: ${result}`);
  const url = new URL(JSON.parse(result).preview.urls[0]);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.workers.dev'))
    throw new Error('Unexpected preview URL.');
  const health = await fetch(new URL('/api/health', url));
  const state = (await health.json()) as {
    preview?: boolean;
    ordering?: boolean;
    storage?: string;
  };
  if (!health.ok || state.preview !== true || state.ordering !== false || state.storage !== 'ready')
    throw new Error('Preview health check failed.');
  const pull = await github(`pulls/${pr}`);
  if (pull.state !== 'open') return deletePreview(pr);
  await currentPull(pr);
  await output({ url: url.href });
  const body = `PR preview: ${url.href}\n\nCommit: ${process.env.PREVIEW_SHA}\n\nLive artwork, capture, downloads, and product controls are enabled. Checkout and sign-in are disabled. This public preview uses separate storage.`;
  await writeFile('.preview-deploy/comment.md', body);
  const comment = Bun.spawn(
    [
      'gh',
      'pr',
      'comment',
      String(pr),
      '--repo',
      REPOSITORY,
      '--body-file',
      '.preview-deploy/comment.md',
      '--edit-last',
      '--create-if-none',
    ],
    { stdout: 'inherit', stderr: 'inherit' },
  );
  if (await comment.exited) throw new Error('Could not post the preview URL.');
}

if (import.meta.main) {
  const [command, value] = Bun.argv.slice(2);
  if (command === 'resolve') await resolveRun(positiveInteger(value));
  else if (command === 'deploy') await deploy(positiveInteger(value));
  else if (command === 'delete') await deletePreview(positiveInteger(value));
  else throw new Error('Expected resolve, deploy, or delete.');
}
