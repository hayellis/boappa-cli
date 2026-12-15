# AGENTS.md — boappa-cli

TypeScript CLI (`boappa-cli`) for the Boappa platform (https://app.boappa.se), the app Swedish housing societies (bostadsrättsföreningar) use for their feed, documents, tickets and chat. Built in the same style as `../phm-cli`. There is no public API: the endpoints were taken from the web app's own source, which app.boappa.se ships as a source map. See `docs/api.md` for how to recover it again, the auth flow, the response envelope, quirks, and every endpoint.

## Stack

- Node 24 + pnpm 10, pinned in `mise.toml`; `node_modules/.bin` is on mise's PATH. Run things via `mise run <task>` (`install`, `build`, `bundle`, `dev`, `typecheck`, `test`, `bump`, `login`) or `mise x -- <cmd>`.
- Releases go to npmjs.org (`@hayellis/boappa-cli`, provenance; `NPM_TOKEN` secret for the first publish, then trusted publishing) and to GitHub Releases (`boappa-cli.mjs`, an esbuild bundle from `scripts/bundle.ts`). No registry auth is needed to install. Users install with mise (`npm:@hayellis/boappa-cli` with `allow_low_downloads = true` and `minimum_release_age = "0s"`, or `github:hayellis/boappa-cli`; plus `node = "24"`; see README "Install") or `npm i -g`. Land changes through squash-merged PRs (release notes come from them); only `bump`'s `Release vX.Y.Z` commit goes straight to master.
- TypeScript 7 (`tsc`), ESM (`"type": "module"`, NodeNext — relative imports use `.js` extensions).
- `commander` (commands/options), `@inquirer/prompts` (interactive prompts), `node:util` `styleText` for colour.
- `vitest` for tests, `tsx` for running from source.

## Layout

| Path | Purpose |
|---|---|
| `src/cli.ts` | Entry point; registers commands, maps errors to exit codes |
| `src/config.ts` | `loadOptions()` from env (`BOAPPA_*`); API base `https://wapi.boappa.se` |
| `src/http.ts` | `HttpClient` fetch wrapper: base URL, JSON bodies, bearer token, timeouts, verbose log, refuses other origins |
| `src/auth/` | `LoginService` (`POST /users/login` → JWT + user), `SessionStore` (`session.json`: token, userId, chosen society; JWT helpers), `BoappaAuthError` |
| `src/api/client.ts` | `BoappaClient`: attaches the token; a 401 throws `BoappaAuthError` (no refresh token exists); `json` throws `BoappaApiError` (with the envelope's `err`) on non-2xx; `data` unwraps `{data}` |
| `src/api/boappa.ts`, `src/api/models.ts` | Typed endpoint functions and the response types the CLI uses |
| `src/context.ts` | `createContext()` wires options → store → http → client |
| `src/commands/` | One file per area: `login`, `session` (`status`, `logout`, `use`), `api`, `societies` (`me`, `societies`, `society`, `members`, `units`), `feed` (`feed`, `post`, `notifications`), `documents` (`documents`, `download`), `events` (`events`, `event`, `contracts`, `contract`, `contacts`), `tickets` (`tickets`, `ticket`), `chat` (`chats`, `chat`). `shared.ts` has `societyCommand()`/`societyContext()`, `resolveSocietyId`, `boardOnly`, formatting helpers |
| `src/redact.ts` | `redactSensitive` (blanks `facebookToken`, `token`, ... at any depth); `printJson` uses it |
| `src/output.ts`, `src/fs.ts` | `renderTable`/`formatUtc`; `writePrivate` (0600 files, 0700 dirs) and `readIfExists` |
| `src/update.ts`, `src/commands/update.ts` | Update check: latest release from GitHub's public API (`releases/latest`, no token), cached daily in `update-check.json` by a detached copy of the CLI (`BOAPPA_UPDATE_CHECK_WORKER` env, handled at the top of `cli.ts`, so it works from the bundle too), notice on stderr (TTY only, not in CI, `BOAPPA_NO_UPDATE_CHECK`). `installKind` (mise npm/github install dirs first, then `node_modules`, else other) picks the updater in `updateCommandFor`. Versions are validated as strict semver before reaching npm/mise. Keep `src/version.ts` equal to package.json (a test enforces it) |
| `scripts/bump.ts`, `scripts/version.ts`, `scripts/bundle.ts` | `mise run bump -- <patch\|minor\|major\|X.Y.Z> [--push] [--dry-run]`: guarded bump (clean, on master, in sync), checks, commit `Release vX.Y.Z` + annotated tag, rolls back on failure; pure helpers in `version.ts` (tested). `mise run bundle`: esbuild single file `out/boappa-cli.mjs` |
| `.github/workflows/` | `ci.yml` (typecheck/test/build/bundle on master and PRs) and `release.yml` (on `v*` tag: tag = package.json version, `npm publish` to npmjs.org, then tarball + `boappa-cli.mjs` + SHA256SUMS onto a GitHub Release). `MISE_ENABLE_TOOLS=node,pnpm` skips fnox/1Password in CI |
| `test/` | Hermetic vitest tests with an injected mock `fetch` (`test/helpers.ts`) |

## Conventions

- Inject `fetch` (via `HttpClient`) and the config dir so code is testable; **never hit the real API from tests**.
- Session: `~/.config/boappa/session.json` (`{token, userId, societyId, updatedAt}`), chmod 600. Boappa tokens have no `exp` claim; the web app keeps them 30 days. Detect expiry by the API's 401.
- Society resolution (`resolveSocietyId`): `--society`, `$BOAPPA_SOCIETY_ID`, the one saved with `use`, else the user's only society.
- New data commands: build with `societyCommand(name)` (adds `-s/--society`, `--json`), get the client and society with `societyContext(flags)`, put the endpoint in `src/api/boappa.ts`, keep row/detail formatting in exported pure functions so it can be tested. `--json` prints the (redacted) API data.
- Wrap board-room endpoints in `boardOnly()` so residents get a clear message instead of a bare 403; `tickets`/`ticket` fall back from the board view to the reporter view on 403.
- `get-per-societies` lists are POSTs with `{societyIds: [id]}`. Ticket filters are comma-joined; the feed's `societiesIds` is `;`-joined.
- Document `url`s are pre-signed and expire: fetch the list and download in the same run, with a plain `fetch` and **no** Authorization header (`assertMediaUrl` allows only https `*.boappa.se`).
- Only add calls you have read in the recovered source. Some GETs change state (`GET /societies/remove-self-from-society/{id}`). The CLI is read-only; keep it that way unless asked.
- Never print the session token; add new secret fields to `SENSITIVE_KEYS`. `api` prints raw responses on purpose (it's the debugging escape hatch).
- Never commit credentials, `session.json`, `.har` captures or the recovered web-app source.

## Non-obvious

- Live login testing: `mise run login` gets BOAPPA_EMAIL/BOAPPA_PASSWORD from 1Password (`op://Personal/app.boappa.se/username|password`) through `[secrets.fnox]` + `fnox.toml`. It needs the system `op` (setgid `onepassword-cli`), not a mise-installed one. There's no SMS step, so agents can run it without a terminal.
- `units --mine` uses `/units/get-user-units/{userId}`, which returns units in every society; the command filters to the selected one.
- Documents without a `parentId` aren't shown by the web app; `documents` lists them under "(not in any folder)".
