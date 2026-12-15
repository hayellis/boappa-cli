# Boappa API notes

How the Boappa web app (https://app.boappa.se) talks to its backend, as used by `boappa-cli`.

## Where this comes from

app.boappa.se is a Vite/React single-page app hosted on Vercel. Its bundle (`/assets/index-<hash>.js`) ships with a public source map (`index-<hash>.js.map`) whose `sourcesContent` holds the original TypeScript, so the API layer can be read directly. To refresh these notes after a release:

```bash
curl -s https://app.boappa.se/login | grep -o '/assets/index-[^"]*\.js'   # current bundle name
curl -s https://app.boappa.se/assets/index-<hash>.js.map -o app.js.map
# then write each non-node_modules entry of sources/sourcesContent to disk and read src/api/*.ts
```

Files worth reading: `src/config/index.ts` (API hosts), `src/api/config.ts` (axios instance, auth header), `src/api/helpers.ts` (`createUrl`, query encoding), `src/helpers/authentication.ts` (token cookies) and one file per area in `src/api/`. The TypeScript interfaces (`src/interfaces/services/*`, `src/generated/api/*`) are type-only and therefore missing from the map; response shapes below were confirmed against live responses.

## Hosts

| Environment | API base URL |
|---|---|
| Production | `https://wapi.boappa.se` |
| Staging | `https://stagingapi.boappa.se` |

Documents and images are served from pre-signed CloudFront links (`https://production-media.boappa.se/...?Expires=...&Signature=...`) that need no token and expire. Public images are on `https://public-site.boappa.se`. Live updates go over socket.io (`src/sockets/index.ts`); the CLI doesn't use it.

## Authentication

- `POST /users/login` with `{"email", "password"}` (the app lower-cases the email). The response is `{data: {token, user}}`. There is no second factor and no refresh token.
- The token is a JWT (HS-signed) whose payload holds `userEmail`, `userId`, `_id`, `email` and `iat`, with **no `exp`**. The web app stores it split over two cookies (`SgnPt1` = header.payload, `SgnPt2` = signature) for 30 days, plus `user_id`.
- Every other request sends `Authorization: Bearer <token>`. A 401 means the token is no longer accepted; the app then logs out.
- Wrong password and unverified address get the same answer, on purpose.
- `twilight:`-prefixed cookies are the superadmin "log in as" feature (`src/helpers/loginAs.ts`).

## Response envelope

Every endpoint answers with the same envelope, also on errors:

```json
{ "ok": true, "code": 200, "requestUrl": "/units/get-per-society/…", "data": …, "err": null,
  "computed": {}, "__requiredAppVersion": "1.10.4", "totalPages": 0 }
```

On failure `ok` is false, `data` is null and `err` holds the message (validation errors are zod issue lists serialised as text).

## Conventions and quirks

- IDs are 24-hex MongoDB ObjectIds; documents use `_id`, newer "row" endpoints (feed, comments, tickets, chat) use `id`.
- Query strings are built by `objToQueryString`: arrays become comma-joined values (`status=open,closed`). The feed's `societiesIds` is `;`-joined instead.
- `…/get-per-societies` list endpoints are **POSTs** with body `{"societyIds": ["<id>"]}`.
- Paging differs by area: the feed and comments use opaque cursors (`nextCursor`, `earlierCursor`); tickets use `page` from 0 with `{currentPage, pages, totalItems}`; chat conversations use `page` from 1 and `limit`; chat messages use `page`/`limit` and return the next page number as `nextCursor`.
- Times: most records have ISO strings; feed, comment and chat rows have epoch milliseconds; notifications' `createdAt` is a `Date.toString()` text.
- Units spell ownership `onwership` in `residentsList`.
- Notifications' `data` is a JSON string with `from`, `society` and `post`/`ticket`/... depending on `type`.
- Some GET endpoints change state, e.g. `GET /societies/remove-self-from-society/{societyId}`. Don't probe endpoints you haven't read.
- Board-room endpoints (`/{societyId}/ticket/board`, `/boardroom-events/*`, `/boardroom-contacts/*`, contracts) are for board members; others get 403.

## Endpoints the CLI uses

| Command | Request |
|---|---|
| `login` | `POST /users/login` |
| `status`, `me` | `GET /users/user/{userId}`, `GET /societies/get-user-societies/{userId}`, `GET /units/get-user-units/{userId}` |
| `societies`, `use` | `GET /societies/get-user-societies/{userId}` |
| `society` | `GET /societies/society/{societyId}` |
| `members` | `GET /societies/society/{societyId}/users` (name, `unitString`); roles from the society's `boardMembersList`, `adminsList`, `nominatingCommitteeList` |
| `units` | `GET /units/get-per-society/{societyId}`, `POST /society-entrances/get-per-societies` |
| `feed` | `GET /posts/feed?societiesIds=&search=&isAlert=&resident=&boardMember=&cursor=` (10 per page), `GET /posts/pinned?societiesIds=` |
| `post` | `GET /posts/{postId}`, `GET /comments/discussion/{postId}?cursor=` |
| `notifications` | `GET /notifications/list` (everything, unpaged), `GET /notifications/get-user-unread-unseen-count` |
| `documents`, `download` | `POST /documents/get-per-societies` (every document and folder in one flat list; tree via `parentId`; sections `society`, `board`, `feed`), then the document's `url` |
| `events`, `event` | `GET /events/get-per-society/{societyId}`, `GET /events/event/{id}`; board: `POST /boardroom-events/get-per-societies`, `GET /boardroom-events/event/{id}` |
| `contracts`, `contract` | `POST /contracts/get-per-societies`, `GET /contracts/contract/{id}` (includes `documents[].url`) |
| `contacts` | `GET /society-contacts/get-per-society/{societyId}`, `GET /boardroom-contacts/get-per-society/{societyId}` |
| `tickets`, `ticket` | Board: `GET /{societyId}/ticket/board?page=&status=&assignedIds=`, `GET /{societyId}/ticket/board/{id}`, `GET …/board/{id}/messages?page=`. Reporter: the same without `/board` |
| `chats`, `chat` | `GET /chat/conversations?type=oneonone\|interests\|board&state=active\|archived\|joinable&societyIds=&page=&limit=`, `GET /chat/rooms/{roomId}`, `GET /chat/rooms/{roomId}/messages?page=&limit=` |

## All endpoints in the web app

Generated from the recovered `src/api/*.ts` (admin and help-centre endpoints left out). Reach any of them with `boappa-cli api`.

| Area | Method | Path |
|---|---|---|
| assistant | GET | `/assistant/societies/{societyId}/conversations/{id}` |
| assistant | PUT | `/assistant/societies/{societyId}/conversations/{id}/proposals/{id}` |
| assistant | DELETE | `/assistant/societies/{societyId}/conversations/{id}` |
| assistant | POST | `/assistant/societies/{societyId}/conversations/{id}/stop` |
| assistant | GET | `/assistant/societies/{societyId}/conversations` |
| assistant | GET | `/assistant/societies/{societyId}/weekly-usage` |
| authentication | POST | `/users/login` |
| binder | GET | `/binder/getPerUnit/{societyId}/{unitId}/{folderId}` |
| binder | GET | `/binder/getPerUnit/{societyId}/{unitId}` |
| binder | GET | `/binder/userHasBinders/{societyId}` |
| binder | PATCH | `/binder/publish/{societyId}` |
| binder | PATCH | `/binder/unpublish/{societyId}` |
| binder | PATCH | `/binder/document/{id}` |
| binder | PATCH | `/binder/document/parent/{id}` |
| binder | POST | `/binder/create/{societyId}/{unitId}` |
| binder | POST | `/binder/document/{societyId}` |
| binder | POST | `/binder/documents/{societyId}/{unitId}` |
| binder | POST | `/binder/document/thumbnail/{societyId}` |
| binder | GET | `/binder/document/{societyId}/{documentId}` |
| binder | GET | `/binder/all/{societyId}` |
| binder | POST | `/binder/fileCollisions/{societyId}` |
| binder | DELETE | `/binder/document/{id}` |
| boardroom-events | POST | `/boardroom-events/get-per-societies` |
| boardroom-events | GET | `/boardroom-events/event/{id}` |
| boardroom-events | POST | `/boardroom-events/event` |
| boardroom-events | PATCH | `/boardroom-events/event/{id}` |
| boardroom-events | DELETE | `/boardroom-events/event/{id}` |
| boardroom-events | POST | `/boardroom-events/event/{id}/attendance` |
| boardroom-events | GET | `/boardroom-events/event/{id}/attendance-list` |
| bookings | GET | `/bookings/get-per-facility/{id}` |
| bookings | GET | `/bookings/get-per-unit/{unitId}` |
| bookings | POST | `/bookings/booking` |
| bookings | DELETE | `/bookings/booking/{id}` |
| chat | GET | `/chat/conversations` |
| chat | GET | `/chat/get-rooms/{id}` |
| chat | GET | `/chat/get-rooms/user/{id}` |
| chat | POST | `/chat/room` |
| chat | POST | `/chat/join-rooms` |
| chat | GET | `/chat/rooms/{roomId}` |
| chat | GET | `/chat/rooms/{roomId}/messages` |
| chat | POST | `/chat/rooms/{roomId}/messages` |
| chat | DELETE | `/chat/rooms/{roomId}/messages/{messageId}` |
| chat | DELETE | `/chat/rooms/{roomId}/messages/{messageId}/documents/{documentId}` |
| chat | PATCH | `/chat/rooms/{roomId}/messages/{messageId}` |
| chat | GET | `/chat/rooms/{roomId}/media` |
| chat | GET | `/chat/rooms/{roomId}/documents` |
| chat | GET | `/chat/rooms/{roomId}/reads` |
| chat | POST | `/chat/rooms/{roomId}/read` |
| chat | GET | `/chat/rooms/{roomId}/members` |
| chat | GET | `/chat/rooms/{roomId}/messages/{messageId}/readers` |
| chat | GET | `/chat/rooms/{roomId}/member-candidates` |
| chat | GET | `/chat/recipients` |
| chat | PATCH | `/chat/rooms/{roomId}` |
| chat | POST | `/chat/rooms/{roomId}/members` |
| chat | DELETE | `/chat/rooms/{roomId}/members/{userId}` |
| chat | POST | `/chat/rooms/{roomId}/leave` |
| chat | PUT | `/chat/rooms/{roomId}/archived` |
| chat | DELETE | `/chat/rooms/{roomId}` |
| comments | GET | `/comments/discussion/{postId}` |
| comments | GET | `/comments/{id}` |
| comments | POST | `/comments/toggle-like/{id}` |
| comments | POST | `/comments/comment` |
| comments | DELETE | `/comments/comment/{id}` |
| comments | PATCH | `/comments/comment/{id}` |
| contracts | POST | `/contracts/get-per-societies` |
| contracts | GET | `/contracts/contract/{id}` |
| contracts | POST | `/contracts/contract` |
| contracts | PATCH | `/contracts/contract/{id}` |
| contracts | DELETE | `/contracts/contract/{id}` |
| documents | POST | `/documents/get-per-societies` |
| documents | GET | `/documents/get-per-societies/{societyId}/{folderId}` |
| documents | POST | `/documents/document` |
| documents | PATCH | `/documents/document/{id}` |
| documents | DELETE | `/documents/document/{id}` |
| events | GET | `/events/get-per-society/{societyId}` |
| events | GET | `/events/event/{id}` |
| events | POST | `/events/event` |
| events | PATCH | `/events/event/{id}` |
| events | DELETE | `/events/event/{id}` |
| events | POST | `/events/event/{id}/attendance` |
| events | GET | `/events/event/{id}/attendance-list` |
| facilities | POST | `/facilities/get-per-societies/` |
| facilities | POST | `/facilities/facility` |
| facilities | PATCH | `/facilities/facility/{id}` |
| facilities | GET | `/facilities/facility/{id}` |
| facilities | DELETE | `/facilities/facility/{id}` |
| faqs | POST | `/faqs/get-per-societies/` |
| faqs | GET | `/faqs/faq/{id}` |
| faqs | PATCH | `/faqs/faq/{id}` |
| faqs | POST | `/faqs/faq` |
| faqs | DELETE | `/faqs/faq/{id}` |
| features | GET | `/features` |
| groups | POST | `/groups/get-per-societies/` |
| groups | POST | `/groups/group` |
| groups | GET | `/groups/group/{id}` |
| groups | DELETE | `/groups/group/{id}` |
| groups | PATCH | `/groups/group/{id}` |
| house-rules | POST | `/house-rules/get-per-societies` |
| house-rules | GET | `/house-rules/rule/{id}` |
| house-rules | POST | `/house-rules/rule` |
| house-rules | PATCH | `/house-rules/rule/{id}` |
| house-rules | DELETE | `/house-rules/rule/{id}` |
| local-offers | POST | `/local-offers/get-per-societies` |
| local-offers | GET | `/local-offers/local-offer/{id}` |
| local-offers | PATCH | `/local-offers/local-offer/{id}` |
| local-offers | POST | `/local-offers/local-offer` |
| local-offers | DELETE | `/local-offers/local-offer/{id}` |
| maintenance-plan | POST | `/societies/{societyId}/maintenance-plan/import` |
| maintenance-plan | POST | `/societies/{societyId}/maintenance-plan/measures/{measureId}/restore` |
| maintenance-plan | POST | `/societies/{societyId}/maintenance-plan/measures/{measureId}/mark-ordered` |
| maintenance-plan | POST | `/societies/{societyId}/maintenance-plan/measures/{measureId}/mark-done` |
| maintenance-plan | POST | `/societies/{societyId}/maintenance-plan/measures/{measureId}/postpone` |
| maintenance-plan | POST | `/societies/{societyId}/maintenance-plan/measures/{measureId}/skip` |
| media | POST | `/media/media` |
| media | DELETE | `/media/media/{id}` |
| notifications | GET | `{prefix}/list` |
| notifications | GET | `{prefix}/get-user-unread-unseen-count` |
| notifications | GET | `{prefix}/notification/{id}` |
| notifications | POST | `{prefix}/set-read` |
| notifications | POST | `{prefix}/set-seen` |
| notifications | POST | `{prefix}/set-types-seen` |
| partners | POST | `/partners/ask-support` |
| partners | POST | `/partners/activate-society` |
| partners | POST | `/partners/create-society-folders` |
| polls | GET | `/polls/{id}` |
| polls | POST | `/polls` |
| polls | PATCH | `/polls/{id}` |
| polls | POST | `/polls/{id}/vote` |
| polls | POST | `/polls/{id}/unvote` |
| polls | GET | `/polls/poll/{id}/votes` |
| posts | GET | `/posts/feed` |
| posts | GET | `/posts/pinned` |
| posts | GET | `/posts/scheduled` |
| posts | GET | `/posts/{id}` |
| posts | POST | `/posts/toggle-like/{id}` |
| posts | POST | `/posts/toggle-pin/{id}` |
| posts | GET | `/posts/post/{id}` |
| posts | DELETE | `/posts/post/{id}` |
| posts | POST | `/posts/post` |
| posts | PATCH | `/posts/post/{id}` |
| posts | POST | `/posts/report/{id}` |
| requests | POST | `/requests/get-per-societies` |
| requests | GET | `/requests/get-per-user/{userId}` |
| requests | GET | `/requests/request/{id}` |
| requests | DELETE | `/requests/request/{id}` |
| requests | POST | `/requests/accept-users` |
| requests | POST | `/requests/request` |
| resources | POST | `/resources/get-per-societies` |
| resources | GET | `/resources/resource/{id}` |
| resources | PATCH | `/resources/resource/{id}` |
| resources | POST | `/resources/resource` |
| resources | DELETE | `/resources/resource/{id}` |
| service-report | POST | `/service-report/report` |
| signings | GET | `/signings` |
| signings | GET | `/signings/candidates` |
| societies | GET | `/societies/get-user-societies/{userId}` |
| societies | POST | `/societies/society` |
| societies | GET | `/societies/society/{id}` |
| societies | GET | `/societies/society/{societyId}/users` |
| societies | GET | `/societies/society/users` |
| societies | PATCH | `/societies/society/{id}` |
| societies | GET | `/societies/search` |
| societies | GET | `/societies/list` |
| societies | POST | `/societies/update-admin-users/{id}` |
| societies | POST | `/societies/remove-admin-users/{id}` |
| societies | POST | `/societies/create-block-list-users/{id}` |
| societies | POST | `/societies/delete-block-list-user/{id}` |
| societies | POST | `/societies/users-roles` |
| societies | DELETE | `/societies/users-roles` |
| societies | GET | `/societies/remove-self-from-society/{societyId}` |
| societies | POST | `/societies/remove-pre-approved-users/{id}` |
| societies | POST | `/societies/invite-pre-approved/{id}` |
| societies | POST | `/societies/activate-society/{id}` |
| societies | GET | `/societies/society/{id}/listings` |
| societies | GET | `/societies/society/{id}/sold` |
| societies | POST | `/users/ephemeral-endpoint` |
| societies | POST | `/societies/upload/{id}` |
| societies | POST | `/societies/upload-apartments/{id}` |
| societies | GET | `/societies/society/{id}/cost-summary` |
| societies | POST | `/societies/society/{id}/start-premium` |
| societies | POST | `/societies/society/{id}/premium-information` |
| societies | GET | `/societies/get-user-blocked-society-ids` |
| society-boardroom-contacts | GET | `/boardroom-contacts/get-per-society/{societyId}` |
| society-boardroom-contacts | GET | `/boardroom-contacts/contact/{id}` |
| society-boardroom-contacts | PATCH | `/boardroom-contacts/contact/{id}` |
| society-boardroom-contacts | POST | `/boardroom-contacts/contact` |
| society-boardroom-contacts | DELETE | `/boardroom-contacts/contact/{id}` |
| society-contacts | GET | `/society-contacts/get-per-society/{societyId}` |
| society-contacts | GET | `/society-contacts/contact/{id}` |
| society-contacts | PATCH | `/society-contacts/contact/{id}` |
| society-contacts | POST | `/society-contacts/contact` |
| society-contacts | DELETE | `/society-contacts/contact/{id}` |
| society-entrances | POST | `/society-entrances/get-per-societies` |
| society-entrances | PATCH | `/society-entrances/entrance/{id}` |
| society-entrances | POST | `/society-entrances/entrance` |
| society-entrances | DELETE | `/society-entrances/entrance/{id}` |
| society-guides | GET | `/society-guides/{guideId}/{societyId}` |
| society-guides | POST | `/society-guides/{guideId}/{societyId}/step` |
| society-guides | POST | `/society-guides/{guideId}/{societyId}/complete` |
| society-guides | POST | `/society-guides/{guideId}/{societyId}/start` |
| society-websites | GET | `/societies-websites/get-per-society/{societyId}` |
| society-websites | PATCH | `/societies-websites/website/{id}` |
| society-widgets | POST | `/society-widgets/get-per-societies` |
| society-widgets | POST | `/society-widgets/widget` |
| society-widgets | GET | `/society-widgets/widget/{id}` |
| society-widgets | PATCH | `/society-widgets/widget/{id}` |
| society-widgets | DELETE | `/society-widgets/widget/{id}` |
| statistics | GET | `/stats/get-society-statistics/{societyId}` |
| statistics | POST | `/users/ephemeral-endpoint` |
| ticket | POST | `/{societyId}/ticket` |
| ticket | POST | `/{societyId}/ticket/{ticketId}/set-chat-read` |
| ticket | POST | `/{societyId}/ticket/board` |
| ticket | GET | `/{societyId}/ticket/{ticketId}` |
| ticket | GET | `/{societyId}/ticket/unread` |
| ticket | GET | `/{societyId}/ticket` |
| ticket | GET | `/{societyId}/ticket/{ticketId}/messages` |
| ticket | POST | `/{societyId}/ticket/{ticketId}/messages` |
| ticket | GET | `/{societyId}/ticket/{ticketId}/media` |
| ticket | GET | `/{societyId}/ticket/{ticketId}/documents` |
| ticket | GET | `/{societyId}/ticket/board/{ticketId}` |
| ticket | GET | `/{societyId}/ticket/board` |
| ticket | GET | `/{societyId}/ticket/board/{ticketId}/messages` |
| ticket | POST | `/{societyId}/ticket/board/{ticketId}/messages` |
| ticket | POST | `/{societyId}/ticket/board/{ticketId}/status` |
| ticket | POST | `/{societyId}/ticket/board/{ticketId}/variant` |
| ticket | POST | `/{societyId}/ticket/board/{ticketId}/assign` |
| ticket | GET | `/{societyId}/ticket/board/{ticketId}/media` |
| ticket | GET | `/{societyId}/ticket/board/{ticketId}/documents` |
| unit-import | POST | `/societies/{societyId}/unit-import/sheet` |
| unit-import | POST | `/societies/{societyId}/unit-import/preview` |
| unit-import | POST | `/societies/{societyId}/unit-import/apply` |
| units | GET | `/units/get-per-society/{societyId}` |
| units | GET | `/units/get-user-units/{userId}` |
| units | GET | `/units/unit/{id}` |
| units | PATCH | `/units/unit/{id}` |
| units | POST | `/units/unit` |
| units | DELETE | `/units/unit/{id}` |
| units | GET | `/units/unit/{id}/estimate` |
| units | GET | `/units/unit/{id}/trend` |
| users | GET | `/users/user/{id}` |
| users | POST | `/users/user` |
| users | PATCH | `/users/user/{id}` |
| users | DELETE | `/users/user/{id}` |
| users | POST | `/users/update-email` |
| users | POST | `/users/check-reset-code` |
| users | POST | `/users/confirm-email-change` |
| users | POST | `/users/update-password` |
| users | POST | `/users/send-reset-password` |
| users | POST | `/users/reset-password` |
| users | POST | `/users/user/{userId}/devices` |
