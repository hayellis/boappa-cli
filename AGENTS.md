# AGENTS.md — boappa-cli

TypeScript CLI (`boappa-cli`) for the Boappa platform (https://app.boappa.se), the app Swedish housing societies (bostadsrättsföreningar) use for their feed, documents, tickets and chat. Built in the same style as `../phm-cli`. There is no public API: the endpoints were taken from the web app's own source, which app.boappa.se ships as a source map. See `docs/api.md` for how to recover it again, the auth flow, the response envelope, quirks, and every endpoint.

## Stack

- Node 24 + pnpm 10, pinned in `mise.toml`; `node_modules/.bin` is on mise's PATH. Run things via `mise run <task>` (`install`, `build`, `dev`, `typecheck`, `test`, `login`) or `mise x -- <cmd>`.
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
