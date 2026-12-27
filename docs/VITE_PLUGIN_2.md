# Moving to Cloudflare's Vite plugin 2

**Status: waiting (the owner, 2026-12-27).** Tried on this computer that day, and nothing deployed. `@cloudflare/vite-plugin` is held at 1 in `.github/dependabot.yml`. Look again when version 1 has an end, or something is wanted that only 2 has.

Version 2 reads `cloudflare.config.ts` and no `wrangler.toml`, builds into `.cloudflare/output` and not `dist`, and what it builds is deployed by a new CLI, `cf`: "Wrangler cannot deploy
applications built with Vite plugin v2" ([Cloudflare's guide](https://developers.cloudflare.com/workers/vite-plugin/v2-beta/)). So it is a change of how a release is made, not of a package.

**There is no hurry.** Version 1 is still released (1.72.4 on 2026-12-23, under the npm tag `latest-1`). No date for its end was found. Nothing the app needs is only in 2.

## What the trial found

With plugin 2.2.0 and `cf` 1.2.0, in a worktree:

- **`cf migrate` converts all of `wrangler.toml`**: the seven rate limits, D1, R2, both Durable Objects, the email and browser bindings, the traces' destination, the cron and `run_worker_first`. By hand: `migrations_dir` (an argument of
  `cf d1 migrations apply` now) and `assets.directory` (Vite's own output is what is served).
- **The app and the Worker build and run** in `vite preview`: pages, the 404s, the hidden `/dev`, the API with and without a session.
- **Two builds are the same, byte for byte**, and no path of this computer is in them, so the build's hash and "nothing to deploy" can be kept.
- **The config must be in `src/`**, Vite's root. Where it is not found the plugin **says nothing**, and builds the app with no Worker at all, named after the folder. The build must be checked for its Worker before anything is deployed.
- **Secrets must be declared** (`bindings.secret()`): one that is not is not given to the Worker, here at least.
- `[env.dev]` becomes Vite's mode `development`; the local database moves to `src/.cloudflare/state`, so `just db-local` is run again.

## Not known, and it matters

Cloudflare's documentation does not say, and only a deploy can:

1. **What a deploy does to a secret that is not declared** (`OTLP_HEADERS` is optional, so easy to miss): kept, or removed.
2. **Whether a deploy can be rolled back across the change.** Durable Objects' `[[migrations]]` become `exports`, and "you cannot roll back a Durable Object lifecycle change to a version from before the change". If the first
   deploy counts as one, the smoke test's rollback (CI.md) does not work for the one deploy that needs it most.
3. What `cf` has in place of `wrangler rollback`: no command for it was found.

## The plan

1. **Find those out on a throwaway Worker**, `chordless-trial`, with a Durable Object and a secret of its own, no route and no data: deployed with wrangler, then with `cf`, then rolled back. Then deleted. It is in the production account, so the
   owner says yes first.
2. **Everything but the deploy**, in one pull request that is not merged until 3: the config, `vite.config.ts`, and what reads `dist` or `wrangler.toml` (`build-hash.ts`, `client-bundle.ts`, `client-release.ts`, `performance.ts`,
   `lint-wrangler.sh`, `config.node.test.ts`, `built.playwright.ts`, the recipes for the local database). A check that the build has its Worker, its bindings and its secrets. `worker.node.test.ts` runs the Worker from `wrangler.toml` through wrangler's
   `createTestHarness`: what takes its place is to be found.
3. **The deploy** (`deploy.yml`): `cf deploy --prebuilt`, D1's migrations and restore point by the database's id, and the rollback as 1 found it. Merged on a weekday morning with somebody watching, never before a service.
4. **Afterwards**: `wrangler.toml` goes. Wrangler stays for the scripts run by hand (`backup.ts`, `move-song-versions.ts`) until they are moved.

**If 1 finds that it cannot be rolled back**, wait: for a version of `cf` that can, or for an end to version 1.
