# boappa-cli

TypeScript command-line client for [Boappa](https://boappa.se), the app many Swedish housing societies (bostadsrättsföreningar) use for their notice board, documents, problem reports and chat. It reads the same API as the web app at https://app.boappa.se; see [docs/api.md](docs/api.md) for how that API works.

The CLI only reads data. Use `boappa-cli api` for anything else.

## Setup

Tools (Node 24, pnpm 10, [fnox](https://fnox.jdx.dev)) are managed with [mise](https://mise.jdx.dev):

```bash
mise install          # node, pnpm, fnox
mise run install      # pnpm install
mise run build        # compile to dist/
```

## Usage

```bash
mise run dev -- login                 # run from source
node dist/cli.js societies            # run the build
```

### Logging in

| Command | Does |
|---|---|
| `login` | Logs in with email and password (`-e/--email`, `-p/--password`, default `$BOAPPA_EMAIL`/`$BOAPPA_PASSWORD`, otherwise prompted). `-s/--society <id>` also picks the default society |
| `status` | Shows who is logged in and the default society, and checks that the API still accepts the session (`--offline` skips the check, `--json`) |
| `use [societyId]` | Picks the society other commands read; without an ID it clears the choice |
| `logout` | Forgets the cached session |

The session is cached in `~/.config/boappa/session.json` (or `$XDG_CONFIG_HOME/boappa/`), chmod 600. Boappa has no SMS step and no refresh token. Its session tokens carry no expiry date; the web app keeps them for 30 days. When the API stops accepting one, commands say so and you run `login` again.

Commands that read a society take `-s, --society <id>`. Otherwise they use `$BOAPPA_SOCIETY_ID`, then the society chosen with `use`, then your only society if you have just one.

### Data commands

Every data command accepts `--json`, which prints the API's data with tokens blanked.

| Command | Shows |
|---|---|
| `me` | Your profile, your societies with your roles, and your units |
| `societies` | Your societies; `*` marks the default |
| `society` | Address, org number, member and unit counts, admins, nominating committee and the board with roles |
| `members [search]` | Members with their units and roles (board role, admin, nominating committee). The search matches name or unit. `--board` shows only people with a role |
| `units [search]` | Units (apartments, parking spaces, …) with entrance, floor, rooms, size and residents. The search matches unit number, legal number, entrance address or resident. `--mine` shows only your own |
| `feed [search]` | The notice board, newest first, ten posts per page. Options: `--alerts`, `--board`, `--residents`, `--pinned`, `--pages <n>`, `--cursor <c>` (continue), `--full` (whole texts) |
| `post <id>` | One post with all its comments |
| `notifications` | Your notifications, newest first; bold ones are unread. `--unread`, `--limit <n>` (20), `--counts` (unread/unseen per type) |
| `documents [search]` | The document library as a folder tree, with IDs. `--section society\|board\|feed\|all` (tree default `society`), `--folder <id>`, `--depth <n>`, `--folders-only`. With a search: matching documents in every section, with their folder |
| `download <ids...>` | Saves documents; a folder ID saves everything in it, keeping the folder structure. `-o/--output <dir>` (default `.`), `--overwrite`, `--dry-run` |
| `events` | Upcoming events. `--all` includes past ones, `--board` shows board-room events such as board meetings |
| `event <id>` | One event with attendees (`--board` for a board-room event) |
| `contracts [search]` | Supplier contracts with company, dates and status (board) |
| `contract <id>` | One contract with contact details; `--save <dir>` downloads its documents |
| `contacts` | The society's contacts (property manager, emergency numbers, …). `--board` shows the board room's, `--details` adds descriptions |
| `tickets` | Problem reports and questions to the board. Board members see all of them, others see their own. `--status open\|closed\|all` (default `open`), `--assigned` (assigned to you), `--mine` (ones you reported), `--page <n>` |
| `ticket <id or #>` | One ticket with its whole conversation; takes the ticket ID or its number |
| `chats` | Chat conversations, most recent first: direct, group and board chats. `--type oneonone\|interests\|board`, `--unread`, `--archived`, `--joinable`, `--limit <n>` (20 per kind) |
| `chat <id>` | The latest messages of a conversation (`--limit <n>`, default 30) |

The board-only views (`events --board`, `contracts`, `contacts --board`, all tickets) say so when your account isn't on the board.

```bash
boappa-cli use <society-id>          # an ID from boappa-cli societies
boappa-cli feed --alerts
boappa-cli documents --section board --depth 2 --folders-only
boappa-cli documents årsredovisning
boappa-cli download <folder-id> -o ~/brf/  # an ID from boappa-cli documents
boappa-cli tickets --status all --page 1
boappa-cli ticket 1250
boappa-cli chats --unread
```

### `boappa-cli api <path>`

Makes an authenticated request and prints the response, with JSON pretty-printed. Exits with 1 on a non-2xx status.

- `{society}` and `{user}` are replaced with the society ID and your user ID, in the path, in `-q`/`-f` values and in `--input`.
- The output is the raw response, without redaction.

| Option | Description |
|---|---|
| `-X, --method <method>` | `GET` (default), `POST` (default when a body is given), `PUT`, `PATCH`, `DELETE`, `HEAD` |
| `-q, --query <key=value>` | Query parameter; repeatable |
| `-f, --field <key=value>` | JSON body field; numbers, booleans, `null`, arrays and objects are typed. Repeatable |
| `--input <file>` | JSON body from a file, or `-` for stdin |
| `-s, --society <id>` | Society ID for `{society}` |
| `-i, --include` | Print the status line and response headers |
| `--raw` | Print the body as received |

```bash
boappa-cli api /users/user/{user}
boappa-cli api '/{society}/ticket/board' -q page=0 -q status=open
boappa-cli api /documents/get-per-societies -f 'societyIds=["{society}"]'
```

## Environment variables

| Variable | Purpose |
|---|---|
| `BOAPPA_EMAIL` / `BOAPPA_PASSWORD` | Login credentials |
| `BOAPPA_SOCIETY_ID` | Default society; overrides the one chosen with `use` |
| `BOAPPA_TOKEN` | Session token to use when no login is cached |
| `BOAPPA_VERBOSE=1` | Log each HTTP request (method, path, status, ms) to stderr |
| `BOAPPA_BASE_URL` | Override the API host (default `https://wapi.boappa.se`; staging is `https://stagingapi.boappa.se`) |

## Credentials from 1Password

`mise run login` logs in with credentials read from 1Password, so they never sit in your shell or a file. mise's secrets support (`[secrets.fnox]` in `mise.toml`, experimental) asks [fnox](https://fnox.jdx.dev) for the values, and `fnox.toml` maps them to the 1Password item:

| Variable | 1Password reference |
|---|---|
| `BOAPPA_EMAIL` | `op://Personal/app.boappa.se/username` |
| `BOAPPA_PASSWORD` | `op://Personal/app.boappa.se/password` |

Only the `login` task receives them. To use a different item, edit `fnox.toml`. The 1Password CLI must be the system package (the desktop-app integration rejects a mise-installed `op`); see `../phm-cli/README.md` for the one-time setup.

## Privacy

- Tables show what any member sees in the app: names, units, posts and messages.
- `--json` blanks secrets such as tokens (`src/redact.ts`).
- Document download links are pre-signed and expire. `download` fetches a fresh list and never sends your session token to the media host.

## Development

```bash
mise run typecheck
mise run test
```
