# Web integration verification

## Branches and boundaries

Development integration branch: `dev`. This work uses `feature/web-completion`, based on `d93fc742ec05b4259a5cd35ecec0a9f895787bd4`.
Production branch: `main`; its push workflow builds and deploys over SSH. Do not push or merge to main as part of local verification. Merge authority, required branch checks, issue tracker and QA owner are not documented in the repository and must be established before autonomous release.

Backend and Flutter repositories are reference-only. Contracts inspected at backend `854ad9a7320729a67c9d5e957ee33098dbb33924` and mobile main `bd262ab5e4cecb8bf1057f255e16d1abeb37e6e9` (development `51eb274a68a1125d5f19869344db171e4c4dbc56`). Design: Social-Knkt-web Figma file `bboKaTs6bIBPPVITnAKsQZ`, Final UI page `210:428`.

## Source conventions

Follow `dev`'s existing structure. All HTTP API functions, including signed uploads, belong in `src/action/action.js`; components and hooks import those functions rather than using fetch or request helpers directly. `src/utils/helper.js` owns authenticated transport and small shared utilities. Do not add per-feature API modules.

Keep reusable settings fields in the existing `src/pages/settings/components` directory and shared dialogs in `src/components/modals`. Header panels live beside Header in `src/layouts`. New route directories are limited to actual new screens (chat and search). Keep functions and JSX readable with separate statements and normal indentation. Do not compress whole components onto single lines.

The action contract tests also guard the single API module and prevent direct HTTP calls in UI code. Unit tests and Playwright fixtures use synthetic data; preserve this coverage when reorganizing files.

## Local setup

Use npm and the committed package-lock.json (`npm ci`). CI uses Node 22.22.2. Copy `.env.example` into an ignored local environment file and supply the approved environment's public client configuration. Email sign-in and public routes can initialize without Firebase configuration. Google and Apple sign-in require the configured Firebase project. Never put private service credentials in VITE variables.

To test local backend changes from the web app, set `VITE_API_URL=/api` and `DEV_API_PROXY_TARGET=http://127.0.0.1:8080` in `.env.development.local`. Start the backend on that port and restart Vite. Verify the proxy by opening `/api/v1/check` on the Vite origin, then use a session for the same API environment. With the proxy target unset, relative API requests use the default hosted API.

For Forgot Password → Contact Us, set `VITE_SUPPORT_EMAIL` to the approved public support mailbox in the local environment or the GitHub Actions repository variables for the deployed build. The web app prefers the address returned by `GET /api/v1/user/profile/admin` and uses this setting if the API has no address or the request fails. In a signed-out browser, confirm the form displays just the fields and the **Open email app** action below the introduction when a mailbox is available. Fill the form and use the action to confirm the draft contains the support recipient and form details and the web form clears when it hands off the draft. The user selects their sending account and sends from their email app.

Verify sign-in with a cold browser cache. The email form should render without
requesting the Firebase chunk. Each social button should request it on click.
With the chunk request blocked, the social attempt should show an error and leave
email sign-in available.

Set `VITE_SOCKET_URL` to the socket origin matching the API environment. Mobile source identifies `https://dev-api.socialknkt.com` for staging; that does not verify the deployment or authorize using its data. Without socket configuration, chat history remains readable and sending is disabled with reconnect feedback.

## Checks

After pulling/copying changes that update package-lock.json, stop the local Vite server, run `npm ci`, then restart it. If a previously running server still reports a missing installed import, use `npm run dev -- --host localhost --port 5173 --strictPort --force` to rebuild its dependency cache. Confirm the process belongs to this checkout; an old checkout on IPv4 and another server on IPv6 can serve different code for the same port. The canonical local checkout for this task is `/Users/shakti/Desktop/Projects/SocialKNKT/SocialKNKT-Frontend`.

- `npm run lint`: repository Oxlint rules; distinguish warnings from errors.
- `npm test`: API contract, component, pagination, retry, duplicate submission, profile and account isolation regression tests in jsdom.
- `npm run build`: production compilation; this does not establish deployed functionality.
- `npx playwright install chromium` and `node tests/production-smoke.mjs`: serve the compiled build and verify that the login screen renders without a startup exception.
- `npm run test:e2e`: Chrome at desktop 1440×1024 and emulated iPhone 13. Requires Google Chrome installed. Runs its own server on 127.0.0.1:5175 with synthetic Firebase configuration, synthetic accounts and intercepted API responses. No shared API writes are needed. Screenshots and failure traces are ignored under `test-results/`.

Browser coverage exercises connection filters and requests, profile persistence, search, notification navigation, chat history/offline state and contact email entry. Unit coverage includes socket lifecycle and profile upload contracts. Visual evidence must be retained in the approved private evidence location, with revision, viewport and mocked/live environment labels; do not commit personal screenshots or tokens.

## Production build configuration

The web deployment uploads versioned assets before publishing `index.html` and retains earlier assets so open browser tabs can load their existing lazy chunks. The release following `a89cd47` also recovers the previously removed assets from `71c5dbb`. Verify the rollout by leaving a Home tab open across deployment, then opening KNKTfund without refreshing that tab. A fresh tab should load the new build.

Set GitHub Actions repository variables for `VITE_API_URL`,
`VITE_CHAT_MEDIA_ORIGIN`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`,
`VITE_FIREBASE_PROJECT_ID`, and `VITE_FIREBASE_APP_ID` using the approved
production configuration. The deployment workflow runs unit tests, validates
these variables, builds, and verifies browser startup before uploading files.
`VITE_SOCKET_URL` is optional for deployment. Set it to the approved HTTPS socket
origin for the API environment to enable live chat. Without it, chat history
remains readable and sending is disabled.
The production dependency audit still reports moderate findings in the
Socket.IO 2.x client tree. Coordinate a transport upgrade with the backend and
verify chat subscriptions and reconnect against a matching environment.

## Static asset performance

On `dev.socialknkt.com`, Nginx uses `gzip_types text/css application/javascript text/javascript;`
and `gzip_vary on;` in the HTTPS server block. Check the deployed entry JS and CSS with a GET
request using `Accept-Encoding: gzip`. Both should return `Content-Encoding: gzip` and
`Vary: Accept-Encoding`. Confirm `/api/v1/check` still returns `200` after a reload.

Verify image changes in production builds with a cold cache and consistent network throttling.
Use synthetic API responses for the KNKT banner, empty feed and comments, and KNKT Fund.
Compare asset transfer bytes, image-ready time, and screenshots at desktop and mobile widths.

## Behavior and limitations

Connections use the existing request endpoints, with personal/professional/both acceptance and authoritative request IDs. Edit profile reuses shared controls and preserves unrelated profile fields and collections. Search, notification links, saved flicks and shared links use existing API contracts and routes. Contact Us reads the existing admin contact details and opens an email draft; the user sends it from their mail app, and the web does not claim delivery.

The inspected backend's feeds search with media=false returns threads. Posts search currently exposes supported photo/video results; text-post search requires a backend contract correction. Pronunciation uses the mobile `user/complete-profile` endpoint for both `record_name` audio URLs and `phonetic_spelling`, including explicit clears. Editor saves omit `stepCount`; onboarding sends step 4. Chat implements verified text-message events; audio/media chat is not implemented without a verified contract.

## Flow comparison, 27 November 2026

The comparison uses Figma Final UI and the source revisions above. Source contracts and mocked browser checks do not establish that the deployed backend matches these revisions.

| Flow | Findings and verification scope |
| --- | --- |
| Signup, OTP and passwords | Canonical email handling; signup token held in memory until successful verification. A refreshed verification page safely returns to sign-in after verification because no pending token is persisted. |
| Onboarding details | Education year keys match the backend model; current-location selection preserves the chosen country; cascading location reads and submissions are guarded. |
| Pronunciation and profile editing | Actual MediaRecorder audio uploads, playback, retry and cleanup; shared recorder in the existing editor. Save and Skip proceed to Add Media. |
| Onboarding Add Media | Profile picture and banner save through existing signed uploads and profile actions, with partial-failure retry and preview cleanup. “Add Content” is explicitly unavailable pending the requested choice between profile headshots and feed posts; photos are not silently discarded or published. |
| Own/other profiles | Backend summary fields, recorded-name playback, report-user contract, block ownership, list pagination and recovery. |
| Home, Flicks and KNKT | Flick upload intent and mobile-compatible link media type; real question submission; resolvable thread links; visible post/flick view recording. |
| Comments and replies | Authoritative IDs replace temporary IDs; reply pagination, retry and parent comment counts. Deletion must restart offset pagination and invalidate outstanding reads so the next record is not skipped. The same regression is covered for profile posts and flicks. |
| Connections, search, notifications | Existing browser regression flows retained. Search limitations above remain backend-dependent. |
| Settings | Permanent-deletion copy matches backend behavior; deleted blocked-user records are filtered and list errors support retry. |
| Contact | Existing admin contact/email composition flow, as approved; no invented message-submit API. |
| Chat | Existing history and text socket lifecycle coverage retained. Live two-user send/read/reconnect and media/audio parity remain unverified. |
| KNKT Fund | Informational in both clients; no verified voting/donation API. Web copy says 10% while inspected mobile main says 20%; retain existing web copy pending product confirmation. |

New writes and destructive actions are tested with intercepted APIs and synthetic accounts. Browser evidence is kept locally in ignored test output; no live reports, blocks, posts, account deletions or uploads are required for this suite. No backend/mobile files are changed and no GitHub push is part of this task.

Before/after synthetic UI evidence compares `eecc21e` with this local change for onboarding pronunciation, pronunciation editor, user report, and Add Media at 1440×1024 and 390×844. The task's private local `work/flow-audit-evidence` directory retains these captures; current automated screenshots are regenerated under ignored `test-results/`. Real microphone hardware, identity-provider popups, signed storage persistence and deployed socket behavior are separate checks and remain unverified in this comparison.

Changed functions were checked against a cyclomatic complexity maximum of 9 and split into local components/helpers where needed. Some untouched legacy functions still exceed that threshold; the normal lint command does not enforce a whole-repository complexity limit. Normal lint also retains existing warnings and the production build reports a large bundle; neither is a deployment-readiness claim.

Final local verification for this comparison: `npm test` passed 213 tests in 26 files; `npm run test:e2e` passed 22 Chrome desktop/mobile tests; `npm run lint` passed with 37 warnings and no errors; `npm run build` passed with the large-bundle warning; `git diff --check` passed. These checks use the local source tree, synthetic API fixtures and the existing lockfile. No production rollout or live write verification is claimed.

Before QA sign-off, use authorized test accounts in a matching API/socket environment to verify two-user request acceptance/removal, profile upload storage and persistence, socket send/read/reconnect, account switching across tabs, and opening the configured email client. These live checks are separate from mocked browser tests. Deployment and store release are outside this task.


## Application loading shimmer (2026-11-27)

Read-only API loading indicators now reuse `LoadingSkeleton` in the existing common `RequestState.jsx` file and the Home-style highlight in `globals.css`. Lists, media, profiles, chat, comments, categories, onboarding geography, settings and contact use content-shaped placeholders. Existing Home and other specialized skeletons remain. Pagination keeps loaded results mounted; profile refresh keeps form drafts. Submission/upload feedback and API contracts are unchanged.

Regression checks cover deferred initial reads, replies and pagination, disabled location choices, refresh draft preservation and accessible loading labels. `tests/e2e/loading.spec.js` verifies the animated pseudo-element, visually hidden status, reduced-motion opt-out, retained connections during pagination and no horizontal overflow on Chrome desktop/mobile. Synthetic before (`dfabda1`) and after screenshots are retained privately in the task workspace `work/shimmer-evidence`; the browser suite regenerates after captures in ignored `test-results/`. Browser checks intercept APIs and do not establish live service behavior or physical screen-reader announcements.

Validation: 224 unit tests in 26 files passed; 22 existing browser cases and 2 new shimmer cases passed. Lint passes with existing warnings; production build passes with the existing large-bundle warning. Independent review found and resolved busy-status announcement suppression and missing initial profile-media announcements. Changed functions meet complexity below 10; untouched legacy violations remain outside this presentation change. An initial full-suite run exposed intermittent observer initialization in an existing Flick test; its isolated run and subsequent full run passed without changing production behavior.


## Chrome loading and pagination audit (2026-11-27)

Audited local `localhost:5173` from source `4e95a74` using the existing authenticated Chrome 158 session, then rechecked fixes locally. Desktop 1440×1024 and mobile-width 390×844 each covered Home, Connections, Search, Profile, Edit Profile, Settings, Chat, KNKT, Popular Topics, Flicks, KNKTfund, Contact Us, Work Experience, Education, Location, Pronunciation and Add Media. Temporary delayed GET responses made initial shimmer visible; normal networking was restored afterward. Static screens without read requests correctly have no shimmer. Auth/OTP submission flows were outside this read-loading audit.

Also exercised notifications/request panels, blocked users, profile posts/media, saved Flicks, existing chat history, comments and replies. Live Home pagination retained 10 posts and appended 3. Live KNKT initially appended five duplicate threads from overlapping pages; reusing the existing `mergeResults` helper now yields 12 unique cards from 10 initial cards, without duplicate-key errors. No uncaught JavaScript errors or horizontal overflow occurred in the route sweep. The account has insufficient records to exercise every next-page path live, so synthetic browser coverage supplies those cases without creating real data.

Loading layout fixes: media grids now reserve unoccupied columns (`auto-fill`) so a single placeholder no longer expands to 852×1136px; its measured tile is approximately 129×172px. Flicks pagination skeletons now participate in mandatory scroll snapping and cannot flex-shrink away; before the fix their viewport intersection was zero on desktop and mobile. Original cards remain mounted during loading. The Flicks layout also uses the actual header height and reserves a separate row for the optional All Flicks link, avoiding clipped navigation on mobile; regression checks require the header, saved link and feed to stay within the viewport.

`tests/e2e/loading.spec.js` now covers initial media sizing, profile posts/media, Flicks/saved Flicks, search, chat older messages, comments/replies, notification/request panels, KNKT overlapping pages and connections. Checks require positive placeholder dimensions, viewport visibility, retained content and removal after completion. Synthetic screenshot evidence is generated under ignored `test-results/`; Add Media before/after screenshots are retained privately in the task workspace `work/chrome-shimmer-audit`.

Live limitation: `user/post/get-saved-posts` returns HTTP 400 with “Error fetching saved flicks”, including on retry. The web stops its loader, displays retry feedback and shows shimmer while retrying. Successful saved-list and pagination UI were verified with intercepted synthetic data; live successful saved-list loading remains blocked by the backend response. No backend/mobile edits or pushes were made.

Validation: unit suite 224/224 passed; production build and lint passed with existing bundle/lint warnings. Focused Flicks viewport tests failed before the snapping correction and passed afterward. The full Chrome desktop/mobile suite passed 40/40; after the final Flicks height adjustment, both affected desktop/mobile pagination cases passed again (normal and saved modes). Independent agent review covers the implementation and regression checks.


## Remaining web API comparison (2026-11-27)

Compared local web baseline `e43268f` with backend `854ad9a7320729a67c9d5e957ee33098dbb33924` and mobile main `bd262ab5e4cecb8bf1057f255e16d1abeb37e6e9`. All changes are web-only on `feature/web-completion`; API calls remain in `src/action/action.js` and transport stays in `src/utils/helper.js`.

| Contract group | Comparison and web corrections |
| --- | --- |
| Authentication, signup, OTP, password recovery | Existing methods and fields match. HTTP failures now reject even for the SSO partial-registration flow; successful unfinished-registration responses remain supported. Invalid SSO user data cannot redirect to signup. |
| Profile, onboarding, geography, uploads, settings | Changed email is normalized consistently with login/recovery. Year-only and date-formatted education/location values compare by year; work dates retain full-date validation. Signed-upload and profile collection contracts retained. |
| Feed, profile posts, Flicks | Other-profile Flicks use the backend connection-aware default instead of forcing personal-only results. Home deletion restarts offset pagination and invalidates outstanding reads. Overlapping pages deduplicate by the caller's record identity. |
| Post comments and replies | Post owners can moderate comments/replies, matching backend and mobile; comment authors retain their existing controls. Thread moderation is not expanded. |
| KNKT, topics, location and search | Location regex metacharacters are escaped for literal prefix searches. Failed topic/location reads support retry and late responses cannot replace newer suggestions. Popular-topic views use the dedicated ranked endpoint while composers retain the full catalog. Location suggestions support offset pagination. Thread creation failures retain drafts, and a successful creation followed by refresh failure is reported separately. Existing comment/reply contracts remain. |
| Connections, chat, notifications, contact | Existing request and text-chat payloads match inspected callers. Comment-like notifications resolve the comment's parent post; thread notifications use the correct subject. Contact uses the approved admin-contact/email flow. |

Live read-only popular-topic check returned eight distinct topics. Live read-only location check: `[` reproduced HTTP 400 before escaping and returned a successful empty array afterward; `St. Louis` returned two results. Regression tests also cover literal `.`, `(` and `+`. Browser writes, moderation, identity-provider outcomes and error recovery use synthetic accounts/intercepted requests; this does not prove deployed backend behavior or live provider/storage/socket persistence.

Backend findings remain read-only and require the backend owner:

- Saved Flicks: missing `new ObjectId` still blocks the list; its projection also lacks the caller's `isLiked` state (`api/controllers/user/post/savePost/get-all-saved-post.js`).
- Reply deletion decrements the top-level post comment count although reply creation does not increment it (`api/controllers/user/post/comment/delete.js`).
- Popular-topic fallback uses string IDs to exclude ObjectId records and may repeat a topic; the web deduplicates IDs while retaining the returned order (`api/controllers/user/topics/get-popular.js`).
- Chat room listing can reuse another iteration's participant for an empty deleted room (`api/controllers/user/chat/room/get.js`).
- Source review found missing resource-ownership/membership checks in chat history, connection update/delete, post update and alternate-target account deletion; SSO also needs server-side provider credential verification. These were not tested against other users or exploited live. Client-side guards cannot enforce these server boundaries.

Previously documented text-post search, unstable offset ordering, Add Content product choice, and unverified live socket/media-chat limitations remain. Type-2 thread media stays optional on web because the backend supports it; mobile requires media, which is a product-parity difference rather than a rejected API contract. No backend/mobile changes, GitHub push, deployment or real-user write test is included.


Visual evidence: synthetic before/after notification labels and destinations were captured at 1440px and 390px in the private task workspace `work/api-audit-evidence`, with baseline `e43268f` and current runtime-file hashes recorded in `evidence.json`. Browser screenshots also cover lookup shimmer, retry and unavailable content. The temporary baseline snapshot and its servers were removed after capture. No real-user screenshots were committed.


Final verification for this local change: `npm test -- --maxWorkers=4` passed **305 tests across 30 files**; `npm run test:e2e` passed **46 Chrome desktop/mobile tests**; `npm run build`, `npm run lint`, and `git diff --check` passed. Lint retains warnings, the production bundle retains its size warning, and synthetic comment fixtures emit existing empty-image-src warnings. Initial async test timing failures were corrected by awaiting navigation/effect completion without weakening assertions. Independent review cleared auth/profile, notification routing, moderation, Home/shared pagination and KNKT after regressions covered session changes, stale read failures and request-lock ownership. Live `/knkt/topics` rendered eight topics with no alert or horizontal overflow. These checks cover local source and controlled test responses, not deployment or live cross-account writes.


## Automatic scroll pagination (2026-11-27)

From baseline `6d676a2`, manual Load more / Load older controls were replaced by automatic near-end reads in Profile posts/media, Flicks and saved Flicks, Connections, Search, notifications/requests, chat lists/history, comments/opened replies and KNKT location suggestions. Existing Home and KNKT main-feed scrolling remains. No API contract, filter semantics or backend/mobile source changed.

The existing `RequestState.jsx` now provides the shared observer trigger. It uses a genuinely scrollable ancestor or the viewport, excludes document roots, disconnects stale observers, and stops on loading, exhaustion or errors. The existing request locks and stale-response guards remain responsible for request ownership. Failure recovery remains an explicit Retry action; there is no automatic retry loop. Accessible loading labels remain visually hidden while existing shimmer placeholders are visible.

Profile My Feed and Your Flicks use separate keyboard-focusable scroll areas capped at `min(60vh, 560px)`, so one expanding media list does not push the other indefinitely down the page. Chat prepends older messages while preserving the viewport position. Replies stay lazy until their thread is explicitly opened.

Browser regressions use actual scroll containers and the existing synthetic API fixtures. They require no manual pagination button, retained items while shimmer is shown, appended results, stopped reads at exhaustion, no next-page request before scrolling a full-page list, and no retry loop after failure. An initial root-selection defect (body overflow treated as an internal pane) was caught in independent review and corrected; tests now distinguish constrained panes from document overflow. The jsdom scroll-area fixture explicitly supplies dimensions because jsdom has no layout engine.

Thirty synthetic before/loading-after/completed-after screenshots at 1440px and 390px are retained in the private task output `outputs/auto-pagination-evidence`, with source hashes and a gallery. They cover Profile posts, My Feed media, profile Flicks, main Flicks and saved Flicks. Live successful Saved Flicks remains subject to the previously documented backend defect; browser tests intercept that endpoint. No real-user writes or backend/mobile changes were made.

Final checks: `npm test -- --maxWorkers=4` passed **321 tests across 31 files**; `npm run test:e2e` passed **48 Chrome desktop/mobile tests** (final Playwright result: passed, no failed tests). `npm run build`, `npm run lint` and `git diff --check` passed. Existing lint warnings, bundle-size warning and synthetic empty-image-src warnings remain. Independent source review cleared the final runtime changes. These results establish local behavior with controlled API fixtures, not live backend success or deployment.


## Live scroll verification and duplicate mount reads (2026-11-27)

Baseline `3275098`; Chrome 158 against the existing authenticated session on `http://localhost:5173`, using the configured real API (no intercepted list responses). Profile posts returned 10 then 2 records; My Feed returned 10 then 3. Both page requests succeeded with HTTP 200, pagination shimmer appeared, previous items remained and exhausted sentinels disappeared. No duplicate list IDs or pagination buttons were observed. Desktop 1440px and mobile-width 390px checks found no horizontal overflow or JavaScript page errors. Profile media's desktop pane retained its 560px cap. One existing media tile displayed its unavailable fallback.

Before: StrictMode's mount-effect replay issued page zero twice for Profile posts, My Feed, own Flicks and the main Flicks list. After: per-effect microtask cancellation skips the discarded setup, so each list issued page zero once; subsequent page requests also occurred once. Cleanup still invalidates stale responses; explicit reloads remain immediate. No global cache, API contract, layout or backend/mobile change was added. Header/profile metadata StrictMode reads are outside this list-loading fix.

The live main Flicks endpoint and own-Flicks endpoint each returned only one item. Scrolling at the end did not start unnecessary reads or leave a shimmer stuck; real second-page Flicks behavior could not be exercised with this dataset. Existing synthetic Chrome coverage exercises multi-page Flicks. The existing session was reused; fresh password login was not needed. Normal application view tracking may run while scrolling; no posts, likes or profile edits were submitted.

Two StrictMode regression tests were added. The existing visibility test now supplies an actual video fixture and waits for its observer. Independent read-only review found no blockers. Network evidence above is aggregated; credentials, account IDs and response content are not stored here. No visual layout changed, so request counts and regression results are the before/after evidence for this fix.

Final verification: **323/323 unit tests** passed with `npm test -- --maxWorkers=2`; **48/48 Chrome checks** passed with `npm run test:e2e`; build, lint and diff checks passed (existing warnings remain). The earlier parallel unit run had one unrelated pronunciation cleanup timing failure; its focused rerun and the final full rerun passed without modifying that feature.


## Ask/Share location and category parity (2026-11-27)

Baseline `dded2bf`. All Header and Home entry points already share `AskShareModal`. It now uses a styled city/country dropdown instead of the browser-native datalist, and removable category chips with selected checkmarks instead of plain native checkboxes. The existing `action.js` functions remain the only API entry points: `getThreadLocations(query, page, 10)` and `getTopics()`. Location search is debounced, stale responses are ignored, and the existing paged-list/scroll trigger supports further results with shimmer and explicit retry. Selecting a location closes suggestions without querying the selected label again. Category selection remains capped at five; submission still sends type 1, trimmed question/location and topic IDs.

Keyboard checks cover focus returning to the location field, Escape dismissing its popup while preserving the modal, and category removal returning focus to its trigger. Dropdowns remain within the modal scroll area on narrow screens. Real Chrome checks on localhost confirmed Mumbai/Pune suggestions, live category catalog, five-selection limit and keyboard removal at 1440px/390px. No live thread was posted. Synthetic Chrome tests verify successful POST payload and the KNKT refresh after submission. Backend/mobile and KNKT page source remain unchanged.

Independent review identified focus/Escape issues and a function-complexity boundary; all were fixed and the final source review cleared. Before/after synthetic screenshots and source hashes are retained in the private task output `outputs/ask-share-dropdown-evidence`. Unit coverage includes debounce/stale reads, pagination failure/retry/deduplication, city selection, category limits/chip removal, draft preservation, submission locking and Escape/focus recovery.

Final verification: `npm test -- --maxWorkers=1` passed **327 tests across 31 files**; `npm run test:e2e -- tests/e2e/composer.spec.js` passed both desktop/mobile cases; build, lint and `git diff --check` passed with existing warnings. An earlier parallel run hit an unrelated KNKT observer-timing test failure; the final full single-worker run passed without changing KNKT source/tests. The private gallery contains 12 before/after captures at 1440px and 390px; the baseline native datalist popup cannot be captured as DOM UI and that limitation is recorded. No blocking visual findings remain.


## Remove composer picker shimmer (2026-11-27)

At the user's request, location/category reads inside Ask/Share and the KNKT thread composer no longer render shimmer placeholders or visible loading copy. Named visually hidden status regions remain for accessibility. KNKT composer categories already had no shimmer. Page/feed loading, API requests, selection, retries and automatic location pagination are unchanged.

From baseline `e642a34`: 31 affected unit tests passed; both desktop/mobile composer browser tests passed; build, lint and diff checks passed with existing warnings. Independent source review cleared the narrow change. Synthetic before/after loading captures are kept privately under `outputs/no-picker-shimmer-evidence`.


The subsequent screenshot report also fixes the location field's protruding input focus ring (focus now outlines the full rounded control), prevents re-focusing a selected city from querying its full label and showing a false empty result, and puts selected-category chips and the dropdown arrow in one compact wrapping row. Chrome verified the reported Indore, India selection with no re-opened listbox; mobile had no horizontal overflow. Regression coverage re-focuses selected locations and checks the category-row alignment.


## Chat Figma alignment (2026-11-27)

Baseline `b46e075`. Reference: Final UI chat frame `213:4935` in Social-Knkt-web (`bboKaTs6bIBPPVITnAKsQZ`), with high-fidelity design context and screenshot; clock instance `213:5054`. The chat shell, room-list spacing, conversation identity/actions and composer now follow those nodes. Seven SVG files were downloaded directly from the tool-provided Figma asset URLs into the existing `public/assets/logo_icons` directory, without editing their paths or dimensions. Runtime code uses only local paths. User avatars and message content remain API-driven; the global site Header was not restyled.

| Local asset | Design slot | Native width × height |
| --- | --- | --- |
| chat-search.svg | 213:5129, conversation search | 32.1409 × 32.1409 |
| chat-more.svg | 213:5130, conversation options | 32.1409 × 32.1409 |
| chat-emoji.svg | 674:660, emoji control | 32 × 32 |
| chat-add.svg | 674:675, attachment control | 32 × 32 |
| chat-send.svg | 674:671, send control | 38 × 38 |
| chat-search-field.svg | 493:5939 live area, sidebar search | 16.6667 × 16.6667 |
| chat-time.svg | 213:5054, room timestamp | 47.266 × 42.8545, within the design overflow wrapper |

The extra sidebar New message/Refresh conversations buttons were removed. Search chat retains matching existing rooms and searches connections through the existing action, excluding duplicate users. Choosing an existing room does not create another room. Delete chat remains available under the three-dot menu, with its confirmation and double-submit protection. Conversation search filters loaded history only and suspends automatic older-message reads while filtering. The emoji control appends to the existing text draft without sending. Menu actions restore focus or focus the delete confirmation; cancellation returns to the trigger.

Attachments and audio-message sending remain unsupported by the existing verified text-chat implementation: the exact attachment icon is shown disabled, rather than introducing an unverified media contract. Offline/reconnect and uncertain-delivery recovery remain visible only in those states. Real Chrome verified the existing room/header and nonempty local SVG rendering without sending a message or deleting history. Existing backend ownership findings remain separate and unchanged.

Synthetic desktop/mobile browser checks cover history, offline recovery, menu/search/emoji interactions and exact rendered action-icon geometry. Unit regressions cover user search/deduplication, no extra history reads during message search, menu focus and unchanged send/delete/pagination behavior. Independent review cleared the final runtime changes. Private before/after evidence and hashes are under `outputs/chat-figma-evidence`; no real-user screenshots are committed.

Final evidence: 21 chat unit tests passed; four desktop/mobile chat browser tests passed; build, lint and diff checks passed (existing warnings remain). The broad `npm test -- --maxWorkers=2` run had 328 passes and three ConnectionRequestsPanel failures: its observer callback was not installed before the first assertion, then queued mock responses affected later cases. All three passed in an isolated single-worker rerun without changing that unrelated source/test. Do not treat the initial broad run as a clean full-suite pass.

The final private gallery contains 10 captures. Measured desktop shell x132/y116/width1176, sidebar359, room135.69 and header65.078px match the design within browser rounding; mobile header65px and no horizontal overflow. All seven nonempty SVGs retain their intrinsic rendered geometry and expected callsites. Header search/menu and emoji interactions passed, with no JavaScript page errors. No message was sent and no live conversation was deleted during verification.

## Chat contract audit and delivery recovery (2026-11-27)

For #1331, verify in desktop and mobile Chrome that a search within a conversation shows matching loaded messages, displays **No matching messages.** for an unmatched query, and restores the loaded history when the search is cleared or closed.

Baseline `58a41c3`; backend source `f6cd6addc23a8dac4138c1706e0f4ddc9ebafdc4`; mobile main `bd262ab5e4cecb8bf1057f255e16d1abeb37e6e9` and development `51eb274a68a1125d5f19869344db171e4c4dbc56`. The inspected mobile chat implementations match. They use websocket transport with query `{token}`, `join_room`/`leave_room` `{roomId}`, `read_room` `{roomId,userId}`, and `message` `{roomId,message,access_token}`. History/search use zero-based pages of 20; rooms are unpaginated. Delete is a per-user history cutoff, not physical message deletion. Mobile does not call a notification API when sending.

Neither mobile branch implements chat attachment selection, upload, encoding or media rendering. Backend `api/models/Messages.js` has a required string message and no media fields. Generic signed upload exists but does not establish a chat-media contract. Attachments remain disabled pending the user's choice between sending uploaded URLs as ordinary text (plain text on mobile), or a coordinated backend/mobile media contract. Do not introduce an unverified attachment payload. Custom socket handlers were not found in the inspected backend startup/configuration/assets/tasks; deployment may use another service. REST message creation is not a safe automatic socket fallback: the inspected controller neither broadcasts nor resets read flags nor invokes push.

Web fixes prevent already observed IDs from falsely confirming a new identical-text send, and register the uncertainty timer before emission so synchronous confirmation cancels it. The 1,200-character composer limit matches mobile, including emoji insertion. Visible-tab focus refreshes room previews/read state; simultaneous focus/visibility events and initial reads coalesce. Search pagination remains unchanged. Confirmation still uses text/time/ID heuristics because the verified contract has no client-generated message ID or delivery acknowledgement; cross-device identical sends and clock skew remain limitations. Never automatically resend an uncertain message.

Backend findings remain reference-only: message GET/POST lack room-membership checks; room listing can reuse the prior participant after a deleted room; unread count ignores deletion cutoffs; `/chat/notification` trusts supplied sender details without a mapped authentication policy. These are source findings, not exploitation/deployment evidence. The private task output `outputs/chat-contract-audit.txt` contains exact backend/mobile paths and lines. No backend/mobile files or shared service data were changed.

Real Chrome at localhost:5173 opened an authenticated room and history without overflow, and confirmed maxlength=1200. Socket remained offline, so live two-user send/read/reconnect, upload persistence and media interoperability are unverified. Non-visual logic changes use regression evidence rather than new visual screenshots; existing chat browser captures continue to verify desktop/mobile layout.

Validation: full single-worker suite passed 337 tests in 31 files; after the final early-focus regression, the affected chat suites passed 30 tests in 2 files. Four Chrome desktop/mobile chat cases passed. Build/lint passed with existing warnings; diff check passed. Independent review found and cleared initial-focus duplicate loading and emoji-limit bypass. A strict complexity probe still flags the unchanged `useChatList.load` function at 11 (limit 9); changed functions introduce no new violation. No live messages, notifications, deletes or uploads were sent.

## Connection request dropdown layout (2026-11-27)

Baseline `905c8a9`. The generic `.connection-request-content > div` flex rule applied to both the action row and acceptance menu, making menu buttons horizontal and clipping later options. The action row now has its own class. The menu stacks Personal, Professional and Both vertically in document flow, stays within the panel width and pushes the footer below it. Request text can wrap; the avatar stays aligned to the start of the request; keyboard focus has an inset outline. Acceptance status mapping and API behavior are unchanged.

The browser regression failed on the baseline in desktop/mobile Chrome and passed after the fix, checking option visibility, vertical ordering, text clipping, footer separation and avatar alignment, then accepting Both with the existing request ID/status contract. Three request-panel unit tests passed; build and lint passed with existing warnings. Before/after synthetic captures are retained privately in the task output `outputs/connection-menu-evidence/index.html`. No live connection was accepted/declined during these checks.

## Remove extra connection footer (2026-11-27)

Figma design context and screenshot for `213:6784` in `bboKaTs6bIBPPVITnAKsQZ` confirm that Connection Requests has no View connections footer. Removed that button and its unused navigation hook from baseline `4feb2c8`. Existing header-icon/spacing differences are outside this targeted removal. Two Chrome desktop/mobile checks pass, including footer absence, dropdown layout, keyboard access and accepting Both. Lint passes with existing warnings; independent review cleared. Private synthetic before/after evidence: `outputs/connection-footer-removal`. No live request was accepted or declined.

## Private-profile content state (2026-11-27)

Baseline `d616c0f`. Other profiles with numeric/string `profileType=2` render the mobile private-account copy and original `assets/svg/lock.svg` (mobile main `bd262ab5e4cecb8bf1057f255e16d1abeb37e6e9`) instead of mounting post/feed/flick components. Web asset: `public/assets/logo_icons/profile-private-lock.svg`, original 39×44 geometry. All/Media/Posts remain selectable; own profiles stay accessible regardless of privacy. All retains profile summary/bio, and private documents are not mounted. Mobile-width All places the lock state before the long summary. No request errors are reclassified by matching arbitrary error messages.

Contract limitation: mobile's audience views allow accepted personal/professional connections, but current backend `f6cd6addc23a8dac4138c1706e0f4ddc9ebafdc4` rejects private profiles before relationship checks in `api/controllers/user/post/get-all-other-user-post.js:97`, `get-all-other-user-flick.js:96`, and `get-all-other-feed.js:91`. The web therefore respects that restriction even for accepted connections. Mobile copy says connect to view; acceptance alone cannot unlock those current web endpoints until the backend contract changes. Do not fall back to legacy `GET user/profile/posts`, which lacks equivalent privacy checks. No backend/mobile files were changed. This display guard is not a replacement for server authorization or an application-wide privacy audit.

Validation: 23 profile tests passed, covering all three tabs, string/numeric privacy, accepted/pending connections, owner access and stale public response after a private-profile refresh. Two synthetic Chrome desktop/mobile tests passed with zero other-profile content requests and a nonempty lock asset. Build/lint passed with existing warnings; independent review cleared. Before evidence is the user's supplied screenshot showing the retry error; after captures are private under `outputs/private-profile-evidence`. Live private-connection unlocking and mobile runtime were not tested.

All-tab follow-up from `b604e31`: the private-account icon/copy is vertically centered alongside the bio column, with a 320px minimum content area. Mobile ordering remains unchanged; standalone Media/Posts styling is unaffected. Both desktop/mobile Chrome checks pass with geometry assertions for centering and minimum height. Independent review cleared; private before/after captures are under `outputs/private-profile-centering`.

## Connection card API details (2026-11-27)

From `98fcb59`, removed invented SocialKNKT member designation and zero-count fallback. Cards retain image/name/username, followed by actual `jobTitle` and numeric `totalNoOfConnections`, then city and country. Missing fields are omitted; a real zero count remains visible. Backend `api/controllers/user/profile/connections/get.js` supplies these fields, with current/first work and place records; no new profile requests or API changes are needed. The name/username row wraps at narrow widths.

Eight Connections unit checks pass (including populated, missing and zero-count details), along with both desktop/mobile Chrome connection-flow cases, build, lint and independent review. Existing warnings remain. Synthetic captures are in `outputs/connection-card-details`; no live connection was changed.

Visual review also found mobile action buttons squeezing card details. At ≤700px, the profile/details now occupy a full row with actions below; a browser geometry assertion prevents recurrence. Final desktop/mobile captures and independent review confirm the corrected layout.

## Add Professional / Personal parity (2026-11-27)

Baseline `419db1e`. Mobile main `bd262ab5e4cecb8bf1057f255e16d1abeb37e6e9` and development `51eb274a68a1125d5f19869344db171e4c4dbc56` have identical audited Connections behavior. `lib/view/screens/dashboard/profile/connections_list.dart:195–215,243–255` shows own-list actions: personal=false → Add Personal; otherwise professional=false → Add Professional; both=true → no Add. Missing flags are not interpreted as false. Both=false follows mobile's first Add Personal branch. Other users' lists expose no relationship mutations.

Add calls `POST /user/connection-request` with `{connectUserId: peerId, connectionType: 'personal'|'professional'}` through the existing action. It creates a separate status-0 request rather than immediately changing the accepted connection. The recipient uses `PUT /user/connection-request` with `{connectionId: requestId,status}` (1 professional, 2 personal, 3 both, 4 decline). Existing opposite-type connection remains until further server-side action. API source: `api/controllers/user/connection-request/create.js:65–130`. Mobile controller: `lib/controllers/connection_request_controller.dart:91–108,133–139`.

Professional filter uses `GET /user/profile/connections` with `filter=1`; Personal=2; All omits the filter (mobile sends 0, same unfiltered behavior). Mobile `connections_filter.dart:4–22` and `connection_list_controller.dart:28–54,88–105` hide the filter during search and reset searches to All. Web now follows that behavior and preserves page-zero reset.

Pending/success/error state and the synchronous send lock now belong to the session-keyed page, so filter/search row remounts cannot submit twice or forget a successful send. Failure permits retry; managing a completed request clears the local acknowledgement and refreshes the list. Account changes reset state. No new API module, persistence store or per-card reads were added.

Limitation: current connections list includes accepted flags only, not an outgoing pending-upgrade field. Profile-detail `connectionId` can be overwritten by another relationship record, so it cannot reliably restore pending direction. A full reload/navigation away loses the local acknowledgement; existing pending requests may then be rejected by the backend. Web does not infer direction from duplicate-request errors or claim acceptance from a successful send. Server duplicate prevention is read-before-create, not proof of atomic uniqueness. Mobile also does not persist/refetch pending upgrades. Backend/mobile remain unchanged.

Verification: 26 focused Connections/action tests pass, including both type payloads, exact CTA visibility, errors/retry, duplicate clicks, pending filter remounts, successful search/filter retention and account isolation. Both Chrome desktop/mobile cases pass with mocked writes. Build/lint and changed-file complexity check pass (existing build/lint warnings remain). Independent review cleared the pending-remount race after the state/lock move. No real connection request was sent. Synthetic before/after filter-state evidence is retained in `outputs/connection-upgrade-evidence`.


## Connected private profile content (2026-11-27)

Supersedes the blanket private-profile lock behavior above. Baseline `8d68034`. Mobile main `bd262ab5e4cecb8bf1057f255e16d1abeb37e6e9` gates private content by nullable accepted personal/professional relationship IDs; pending `connectionId` does not grant access. Web now uses these accepted flags for private profiles and retains the lock for unaccepted audiences or blocked relationships. Owner/public routes remain unchanged.

The legacy POST other-user posts/feed/flicks routes reject every private profile before relationship checks. Accepted private profiles now use the mobile `GET user/profile/posts` contract through `src/action/action.js`: userId, zero-based page, media=false, postType=1 professional or 2 personal. Each permitted audience has ten raw items per page. All merges accepted audiences, deduplicates shared posts, and orders accumulated results newest-first. Media separates image/video and flick entries from these authorized-audience results. Raw-page lengths control pagination even when a page contains no matching media. The existing web Posts filter uses reversed legacy values; the adapter explicitly maps them.

Backend limitation: the mobile GET handler currently does not enforce privacy, accepted relationship, block, or deleted-post restrictions server-side. Web gating does not fix that server authorization gap. Backend/mobile remain unchanged; backend needs independent remediation. Source: `api/controllers/user/profile/posts/get-one.js` at backend `f6cd6addc23a8dac4138c1706e0f4ddc9ebafdc4`.

Verification: 42 focused Profile/action tests pass, including owner access, unconnected/pending lock, accepted personal/professional/both, blocked relationships, filter gating, refresh, sparse media pagination, and cross-page chronology. Full suite before the final chronology regression: 368 tests passed; final focused suite includes that regression. Chrome desktop/mobile locked and accepted-private cases pass against controlled API responses. Build, complexity and diff checks pass; existing lint/build warnings remain. Independent review cleared the cross-page ordering finding.

Live read-only browser verification reached the deployed mobile profile/posts route successfully, but the available session's connected target is public; the exact live private-connected pair remains unverified. No live relationship or privacy setting was modified. Before evidence: reported connected-profile lock and baseline source guard. Synthetic after screenshots: `outputs/connected-private-profile/after-desktop.png` and `after-mobile.png` in the task workspace.


## Other-profile Manage Connection dropdown (2026-11-27)

Baseline `55dbf95` mounted ConnectionManager as a modal from the profile header. Accepted relationships now open an anchored dropdown. Mobile reference: `people_profile_screen.dart:301–395,482–531` at main `bd262ab5e4cecb8bf1057f255e16d1abeb37e6e9`. Personal-only: Remove Personal / Add Professional. Professional-only: Add Personal / Remove Professional. Both: Remove Personal / Remove Professional / Remove Both. Removal opens the mobile confirmation wording; opening Manage Connection itself does not open a dialog. Existing pending/unconnected request handling still uses the original manager.

Add uses existing POST sendConnection. Removal uses respective accepted IDs; same-ID both uses one DELETE with `connectionType: initial`; different IDs delete professional then personal sequentially. No ambiguous generic connectionId is used for accepted removals. Success and partial removal emit the existing relationship-change event and refresh profile state. Failures show the backend message through the shared top toast. During mutation dismissal and resubmission are locked; session/unmount checks prevent stale feedback. Backend ownership enforcement remains a server responsibility and was not changed.

Checks: 26 focused manager/header tests passed; 4 Chrome desktop/mobile cases passed using mocked mutation responses. Tests cover correct labels/payloads, confirmation, both-ID forms, partial failure, repeat clicks, error toast, stale completion, keyboard navigation and dismissal during a deferred request. Build/lint pass with existing warnings. New/changed functions meet complexity≤9; the unchanged legacy ConnectionManager still has its pre-existing complexity12 warning. Independent review found and cleared the pending-dismiss race. No real relationship was changed. Synthetic after screenshots: task workspace `outputs/profile-connection-dropdown/after-desktop.png` and `after-mobile.png`.


## Search Figma alignment (2026-11-30)

Baseline 0f57a91. Compared Final UI Search frames in the existing Figma browser: section 213:6893; All 213:6894; People 213:7187; Posts 213:7455; Media sibling frame. MCP design-context access was quota-blocked, so comparison was visual rather than extracted pixel measurements. Header-only search, four categories (All/People/Posts/Media), grouped people rows, and Posts/Media audience tabs now follow those screens. Existing PostCard, connection manager, actions, and pagination are reused. People details render only available API values.

Verification: six focused Search tests and six Chrome desktop/mobile cases pass, including stale query rejection, retry pagination, header submission, back navigation, trailing-slash URLs, 320px nav bounds, audience filtering and returning to unfiltered All previews. Build and lint pass with existing warnings. Complexity check passes for changed JSX. Browser APIs use synthetic fixtures, not live integration proof. After screenshots are in the private local task workspace outputs/search-figma; baseline source and prior work/search-check.png capture the previous layout.

Search backend does not accept an audience filter, so tabs filter returned postType values while pagination follows raw pages. Existing search uses media=true for feed posts; text-only post search is still a backend contract limitation. Backend/mobile were not changed.

Search color follow-up (2026-11-30, baseline 253f92b): selected categories, audience tabs, See All, and focus use the existing Profile accent #f72b8f; inactive text stays neutral and selected chip background is transparent. Hover feedback is scoped to hover-capable devices. Two Chrome desktop/mobile cases pass for computed colors and See All keyboard navigation; build passes with the existing bundle-size warning. Independent read-only review found no blockers. Synthetic after evidence: private task workspace outputs/search-colors; before evidence: outputs/search-figma. API behavior unchanged.


## Search second-page pagination verification (2026-11-30)

Product baseline 3b782b0; no application changes. Added parameterized Chrome tests through All → See All → Posts/Media using intercepted synthetic search API responses (10 rows, 10 rows including one overlap, then 3 rows). Each renders 22 unique results, retains page-one results while page two is pending, sends no duplicate page-two request under repeated scrolling, and removes the pagination sentinel/stops requests after the short final page. Asserts q, type, media, limit and exact page request sequence. Posts reuses All preview page zero; Media mounts independently, so its initial page-zero fetch follows All's preview fetch. Neither pagination sequence repeats pages one or two.

Command: `npm run test:e2e -- --grep 'pagination deduplicates pages'` — 4 passed (desktop and mobile Chrome, both categories). `git diff --check` passed. This verifies browser pagination against controlled API contracts, not live backend pagination. No backend data created, backend/mobile edits, UI changes, or push. Visual screenshots are not needed for this network/data-only acceptance check.

Final pre-push checks (2026-11-30): aggregate branch review against origin/feature/web-completion 55a9876 found no blockers at product head 21493de. Full unit run initially exposed a ConnectionRequestsPanel test timing race: row rendering can precede observer setup, and unconsumed one-shot mocks leaked after failure. Test now waits for observer readiness and resets mocks between cases; no application behavior changed. Full rerun: 31 files / 386 tests passed. Search plus profile-dropdown Chrome checks: 18 passed. Build, lint and diff checks passed (existing lint and bundle-size warnings). Push workflow is restricted to main; feature/web-completion push does not trigger that deployment.


Search gradient/clear follow-up (2026-11-30, baseline bcb73da): Figma MCP quota still blocked, but browser Properties inspected See All text 213:7007, selected All text 213:6997 and selected container 213:6996. All show Linear Gradient colors #FF6736, #FF19D7, #735DD0; container has 1px gradient border and 6px radius. Implementation uses those verified colors with 110deg/even stop positions and subtle 8% fill (angle/stop percentages/opacity were not extracted). Search focus uses the same gradient. Clear button uses existing ci_close-big.svg at native19px in #777, matching search.svg; native cancel hidden to prevent duplicate controls. Clearing preserves draft-only semantics, focuses input, and makes no request.

Six Chrome desktop/mobile cases and six focused Search unit tests passed; build passed with existing bundle-size warning. Independent review clear. Private synthetic after evidence outputs/search-gradient; baseline color evidence outputs/search-colors. Backend/API and pagination unchanged.


## Search connection request dropdown (2026-11-30)

Baseline 343988b: Search Connect previously mounted ConnectionManager modal. It now reuses ConnectionDropdown in request-only mode, anchored below Connect with existing connection-type-menu styling and Personal/Professional/Both options. Existing action sendConnection handles POST; Both maps to initial (backend ConnectionRequest model names initial/personal/professional). Profile add/remove behavior remains unchanged. Shared mutation preserves backend-message top toast, session checks and pending guard. Search owns request status keyed by auth token/user ID through category/query changes; state is scoped to the mounted Search page, not a new global cache. Successful requests show disabled Request sent; failures permit retry. Escape/outside focus dismiss only while idle.

Checks: 25 focused Search/ConnectionManager unit tests pass; 4 new desktop/mobile Chrome request cases pass (payload, error toast, no modal, keyboard/outside dismissal, pending lock, tab/query remount). Four existing profile-dropdown Chrome cases also pass. Build/diff checks pass. Search and modified dropdown complexity below10; pre-existing ConnectionManager modal complexity12 unchanged. Independent review cleared navigation-state finding. Only synthetic browser requests were sent; no real relationship changed. Before behavior recorded by baseline Search unit test/modal callsite; after screenshots privately in outputs/search-connect-dropdown.


## Search direct initial request (2026-11-30)

Supersedes the Search dropdown above; baseline 0528d06. Connect now directly calls sendConnection(userId, 'initial') through the existing action. No request-type dropdown or modal opens. Initial is a generic first request, not an accepted Both relationship; the recipient chooses the acceptance type. Existing accepted-profile Manage Connection behavior is unchanged. Removed unused request-only dropdown mode. Search preserves pending/sent guards across category/query navigation, retry after failure, backend-message top toast and stale completion suppression.

Verification: 22 focused tests passed (`npm test -- src/pages/search/Search.test.jsx src/components/modals/ConnectionManager.test.jsx`); 8 desktop/mobile Chrome checks passed (`npm run test:e2e -- --grep 'search Connect|search pending request|profile manage connection|pending profile connection'`). Build, Search complexity and diff checks passed; existing bundle-size warning remains. Independent read-only review found no blockers. Browser API responses were controlled fixtures; no live connection was created. Private before evidence: outputs/search-connect-dropdown; after: outputs/search-direct-connect. Backend/mobile unchanged.


## Edit Profile action verification (2026-11-30)

Product revision 918e181. Parameterized Chrome coverage exercises Basic Details, Work Experience, Education, Location, Name Pronunciation and Media on desktop (1440px) and mobile (390px). Each changes a draft, cancels without a write, edits again, checks same-row/equal-height buttons within viewport bounds, defers saving to check disabled buttons and normal cursor, then verifies one write and visible top-center success feedback without inline success copy.

Command: `npm run test:e2e -- --grep 'actions align and save feedback'`. Uses synthetic profile data and intercepted API responses; does not establish live backend persistence. Screenshots in private task workspace outputs/profile-actions-verification. No product changes or live profile writes. Independent review found no blocking issues.

Final result: all 12 Chrome cases passed. Initial Basic Details cases timed out on an exact active-tab label selector; corrected the test to use the initially active section, then reran all cases. No application defect found.


## Edit Profile dynamic forms (2026-11-30)

Baseline 4ac53c1. Work/Education/Location use compact draft cards with header edit/collapse/remove controls and a clear Add action; removed Done editing. Save still submits the full selected collection through action.js, preserving siblings, while Cancel restores saved data. Employment choices match mobile (Full Time, Part Time, Flex/Hybrid, Seasonal), preserving legacy saved values. Year selectors show current year through current year minus75 and preserve stored dates/years. Existing optional-date validation is retained for legacy records; this is not strict mobile validation parity. Country/state/city dependencies reuse existing helpers and reset child selections. No new endpoint or folder was introduced.

Reference: mobile main bd262ab5e4cecb8bf1057f255e16d1abeb37e6e9 (relevant files also match development 51eb274a68a1125d5f19869344db171e4c4dbc56); backend main f6cd6addc23a8dac4138c1706e0f4ddc9ebafdc4. PUT user/profile accepts workExperience/education/placesLived and returns workExperiences/educations/places. Pronunciation remains POST user/complete-profile without stepCount; audio removal remounts the recorder and revokes its preview URL. Media keeps signed uploads, array attachments and URL save semantics. Resume accepts up to15MB like mobile; other uploads retain10MB. Backend/mobile are read-only. Existing server replacement operations are not transactional; no server changes made.

Verification: focused settings/pronunciation tests cover payloads, cancel, error/retry, upload limits, sibling attachments and record/upload/remove cleanup. Chrome desktop/mobile tests cover all section action alignment/top toast (12 cases), collection add/edit/remove and dependent location parameters (6 cases), pronunciation save/clear (2 cases). Initial new collection cases exposed missing accessible select names; explicit labels fixed and all six reruns passed. Final editor regression run20 passed; build/complexity/diff pass, existing bundle warning remains. Independent review cleared the recording-preview finding. Live read-only geography returned250 countries,36 Indian states and4 cities for the selected state. No live saves/uploads were made. Before evidence: outputs/profile-actions-verification; synthetic after evidence: outputs/profile-dynamic-forms in the private task workspace. Media and form layout also visually inspected on local Chrome at390px.


## Live profile collection verification and legacy validation (2026-11-30)

Baseline 1062c3e. Real Chrome at localhost:5173 reproduced a valid new Work entry being blocked by an untouched saved record with blank title/company and reversed dates; a saved Location also had missing geography IDs. Validation now applies to new/modified collection entries. Unchanged saved entries are retained in the full replacement payload, so users can add valid entries without rewriting historical data. Invalid new/edited entries still fail required-field/geography/chronology checks.

With user authorization, real UI saves added a temporary Work entry, reloaded, edited its title, reloaded, and removed it. Education added a temporary school, then edited degree/end year in390px Chrome and reloaded. Location added India/Madhya Pradesh/Indore2001–2002, reloaded, edited Bhopal/end2003, reloaded, then removed it. All writes returned HTTP200/status true; top success toast appeared. Mobile Work field visibility/no overflow and Education same-row buttons were checked. Cleanup GET comparison confirmed original editable values and original counts (one each) for all three collections. Backend recreates collection records on save, so internal row IDs may change; editable content was preserved. Temporary session baseline was removed. No backend/mobile source edits or push.

36 focused editor/draft tests passed including untouched-legacy preservation and invalid new/edited regressions. Build, changed-file complexity and diff checks passed; existing bundle-size warning remains. Independent review found no blockers. Verification is live UI/API evidence, separate from the prior controlled-browser suite; no fresh screenshots needed for this validation-only behavior fix.


## Profile styled dropdown menus (2026-11-30)

Baseline `8ba9643`: native select menus. Country/State/City, Employment Type and Year fields now use a shared styled menu in the existing profile components, matching signup's dark options and inset arrow. Phone country continues using the existing signup phone control. Pending geography shows loading only inside an open menu and retains the saved label. Keyboard, outside-click and Escape dismissal are supported; selecting the existing country does not clear dependent fields. Loading-time typeahead cannot change the pending selection.

Verification: 21 editor unit tests pass, including delayed option replacement and saved-value reselection. All 12 desktop/mobile controlled-API browser cases pass and exercise collection add/edit/remove/save and slow Country/State/City responses. Build and lint pass with warnings; independent review cleared async keyboard selection findings. No backend/mobile changes or live profile writes. Synthetic browser evidence: private task workspace `profile-styled-dropdowns`; before evidence in `profile-dynamic-forms`.


## Pronunciation controls verification (2026-11-30)

At product revision `ae7c298`, desktop Chrome and mobile-emulated Chrome play/pause via pointer, seek the native timeline to 10 seconds in a 20-second WAV, and adjust volume down/up via the focused native slider. Timeline and expanded volume are checked in their respective visible states (Chrome may collapse the timeline during volume expansion); screenshots visually checked. Uses synthetic WAV and mocked profile responses, not a live profile mutation or physical phone test. Regression command: `npm run test:e2e -- --grep 'profile pronunciation'`. Native shadow controls are located through Chrome DevTools solely for browser testing. No product fix was required. Private screenshot evidence is in the task workspace `profile-pronunciation-controls`.

Final verification: all four desktop/mobile layout and control cases passed. Independent review cleared the seek assertion; only tests and verification notes changed.


## Edit Profile copy and highlights (2026-11-30)

Removed extra section introductions and save reminders from Work Experience, Education, Location, Pronunciation and Media. Kept field labels, empty states and validation. Figma MCP hit its seat limit; the Final UI page was inspected in Chrome at 50% zoom. Its Work Experience selection uses gradient text and a chevron without a pill border/fill. Sidebar follows that presentation. Add-entry buttons retain gradient outlined idle styling and now fill with gradient/white text on desktop hover or keyboard focus. Form/API behavior unchanged.

21 editor unit tests passed; final six desktop/mobile collection browser cases passed, including selected-tab styling and desktop hover assertions. Build passed with existing bundle warning. Independent source review found no blockers. Synthetic evidence: private task workspace `profile-edit-highlights`; previous form evidence remains in `outputs/profile-dynamic-forms`.


## Edit Profile date pairing (2026-11-30)

Signup references: onboarding WorkExperience requires title/company; Education requires school/degree; Location requires country/state/city. Signup currently allows dates to be omitted. Edit Profile retains these required fields and optional both-empty dates, and adds the requested paired-date rule: start requires end for non-current entries; end requires start. Current work/study/location entries do not require or validate their hidden end. Existing reverse-range check remains, with work ISO dates compared at day precision. Validation applies to newly added/edited entries so untouched legacy data does not block unrelated collection edits. Signup/backend/mobile are unchanged.

46 editor/draft tests and six desktop/mobile browser validation cases pass. Browser tests verify no PUT for an incomplete pair, hiding end after selecting current, and successful save. Build passes with existing chunk-size warning; independent review found no blockers. Evidence: private task workspace `profile-date-validation`.


## Red-only Edit Profile validation (2026-11-30)

Validation feedback now highlights invalid fields in signup red (#ff5b4d) with a subtle tinted background, without text validation messages or native browser validation bubbles. Native validity is still checked before writes. Required collection fields and date/year dropdowns expose aria-invalid; changed-entry rules and basic cannot-clear protections remain. Invalid collapsed/blank drafts remain visible with a red card border so Save cannot fail silently on hidden rows. Network/upload errors remain visible.

47 editor/draft tests, six desktop/mobile date validation checks, and two desktop/mobile required-field checks passed. Browser tests verify red computed borders, no validation alerts, blocked PUT, correction clearing red, and current-entry save. Build passed with existing bundle warning. Independent review cleared hidden-draft and CSS-specificity findings. Evidence: private task workspace `profile-red-validation`.

In #1330 and its follow-ups, Basic Details, Work Experience, Education, and Location show field-specific required messages below missing fields. The messages use regular-weight text in the same red as the invalid field borders. Field backgrounds retain their normal color. Saving reveals incomplete collection entries so their field errors are visible. The desktop and mobile Chrome regression covers empty and whitespace-only names, required text fields and location dropdowns, paired dates, blocked saves, and correction clearing an error.


## All Edit Profile sections: final action checks (2026-11-30)

Product revision `912d26f` verified in Chrome desktop and mobile emulation with controlled API responses. All six sections show Save/Cancel before any value change (collection editors explicitly opened). Cancel restores original drafts without a write; Save disables actions while pending, makes one write, and displays a top-center success toast. Required fields/date pairs turn red without validation text or PUT; correcting values/current toggles permits saving, and Cancel clears invalid styling.

22 browser cases passed; independent test review found no blockers. No product defect found, no live profile writes, no product code changes. Test coverage strengthened for initial action visibility and Basic validation reset. Private screenshots: `profile-all-section-check`. Physical mobile hardware was not tested.

## Edit Profile final review — 2026-11-30

Reviewed `2e23235` and the follow-up legacy-entry validation fix against
`origin/feature/web-completion` (`bcb73da`). Opening an unchanged incomplete saved
Work/Education entry must not block saving a valid sibling. Collection validation
is owned by `validateDraft`/`collectionFieldErrors`, including required fields and
paired date rules; native `required` must not bypass the unchanged-record exemption.
The component regressions cover both collections with the legacy entry expanded.

Verification used synthetic API responses, not fresh writes to the shared backend.
`npm test -- --maxWorkers=2`: 419 passed. An initial unrestricted parallel run had
three Chat/Connections timing failures; their isolated 48-test rerun passed.
`npm run test:e2e -- --grep 'profile|pronunciation'`: 72 Chrome desktop/mobile checks
passed. Lint and build completed with existing React/lint and bundle-size warnings.
Real microphone hardware and deployed upload persistence remain separate checks.
After the fix, 14 targeted desktop/mobile browser checks for collection add/edit/remove,
paired dates and red required-field feedback also passed. Independent review cleared
the source fix and its regressions before feature-branch delivery.

## Profile document viewers — 2026-11-30

Profile > Posts opens Headshot, Certificates and licenses, and Resume in the existing
modal shell. Multi-file arrays use arrows/dots; resume accepts the current single URL
or an array. Images are contained without cropping; PDFs use the existing PDF.js worker
and lazily render all pages in a scrollable region. Failure states offer retry and an
original-file link. Unsupported Office formats use the original-file fallback.

The signed-in Chrome Figma reference is Professional/Headshot, node `715:1120` inside
Profile section `240:2156`: 667px width, 48px padding, 8px radius, #1C1C1C, centered title,
image, side arrows and gradient active dot. MCP design context was rate-limited; browser
Properties and screenshots supplied the reference. Added an accessible close control.

Chrome desktop and emulated mobile coverage verifies 24 images, keyboard navigation,
focus return, wrapped selectors, image errors/retry, and three-page certificate/resume
PDFs. Live signed-in Chrome confirmed the last headshot and real certificate/resume PDFs;
the live documents have one page, so multipage proof uses synthetic PDFs. The original
profile data is unchanged by these viewers. Profile and modal unit checks: 49 passed.
Browser checks: 4 passed. Production build passes with the existing large-bundle warning.

Gallery stability follow-up: preview geometry is reserved during loading, errors and
file changes. The previous image remains visible until its replacement loads; loading
feedback waits 180ms to avoid flashing for cached files. Six desktop/mobile gallery
checks pass, including a delayed portrait-to-landscape switch with identical modal
bounds before/during/after loading. Live Chrome also retained 667×672 bounds and the
same top position across headshots. Independent review found no blockers; build passed.

Profile Posts sidebar alignment: the implicit grid track expanded the 270px sidebar
to 311px in live Chrome, placing cards 41px beyond the tabs/divider. The sidebar now
uses a shrinkable explicit track and carousel items can shrink within it. Live Chrome
confirmed all three card right edges match the layout at 1359.5px after the fix.
Desktop/mobile gallery checks (6) and production build pass (existing bundle warning).
The media-viewer test also checks card bounds against the layout and tabs after image
decoding; synthetic screenshots are in its ignored test-results profile-sidebar.png.
Independent review found no blockers. No API or profile data changes.

Other-user document visibility (2026-11-30): Chrome desktop and emulated mobile
checks use controlled API responses for public, private unconnected, pending,
personal-connected, professional-connected, and private blocked profiles. Locked
profiles render no document sidebar and make no media requests. Allowed profiles
open Headshot, Certificates and Resume, including the third page of synthetic PDFs.
An in-page connections-change refresh while a preview is open removes the preview
and sidebar, restores body scrolling, and makes no new media request after access
revocation; reload retains the lock. This verifies web behavior, not live backend
authorization. Run `npm run test:e2e -- --grep 'other profile documents respect'`.
No production code change was needed; coverage protects the existing privacy guard.

Missing-user-photo fallback (2026-11-30): Home/shared post cards, KNKT composer and
thread cards, Flicks, and comment/post-author headers now use the same neutral
profile_alt.avif icon as Header and the profile sidebar. All profile_avatar.png
sample-portrait references have been removed from application source. Supplied
user photos keep their existing precedence. Five new component regressions cover
the affected surfaces; all 65 tests across PostCard, Knkt, Flicks and CommentsModal
pass. Build passes with the existing bundle-size warning. Live signed-in Chrome
confirmed the reported test-account home post now uses the neutral icon matching the
header/sidebar. Independent review found no blockers. No backend changes.

Avatar browser follow-up: live signed-in Chrome KNKT showed the neutral icon for
Narendra's missing photo and the composer, while Nancy and other uploaded author
photos loaded. The thread Comments modal showed the neutral post-author icon and
loaded commenter photos. Current live Flicks feed was empty;
Flicks missing/uploaded-photo verification therefore uses controlled API fixtures.
`npm run test:e2e -- --grep 'flick avatars preserve'`: 2 passed (Chrome desktop and
emulated mobile), checking exact sources, visibility, decoded images, and no sample
portrait. Screenshot: ignored test-results flick-avatar-photos.png. No product
changes needed; independent test review found no blockers.

KNKT See All topics correction (2026-11-30): the overview intentionally calls
GET user/popular/topics (backend limits this list to eight). See All must call
GET user/topics for the complete alphabetically sorted catalog. Mobile reference:
SocialKNKT_Mobile_App lib/controllers/topics_controller.dart, fetchPopularTopics
versus getAllTopicsParticular, and lib/core/services/api_urls.dart at bd262ab.
Backend reference: api/controllers/user/topics/get-popular.js ($limit: 8) and
get.js (all topics sorted by topic) at d2a984e. Only the web See All caller changed;
existing actions, retry handling, deduplication and topic navigation are reused.
Live signed-in Chrome: eight overview topics, 74 See All topics; Youth Topics opens
its topic filter and correctly reports no threads. Unit regressions cover a
75-topic catalog, retry/empty results and unmount. Topic suites: 26 passed; build
passed with the existing bundle warning. Browser regression runs both desktop and
mobile: `npm run test:e2e -- --grep 'topics See All loads'`.

### Block List scrolling

`GET user/block` returns the complete list; it does not accept page/limit or return
pagination metadata (backend `api/controllers/user/blockuser/get.js`, revision
`d2a984e1f5688e3782237b9b72cec5652255403e`). Keep a single list read per mount
(subject to development StrictMode), with local search across all returned users.
Do not simulate server pagination with repeated requests to this endpoint.
The list has a keyboard-focusable internal scroll area capped at 430px / 60dvh.
Run `npm run test:e2e -- --grep 'long block list scrolls'` to verify 35 users,
last-row access, search/reset, and no extra API calls on desktop/mobile.

## Signup Add Content — 2026-11-30

Add Media accepts PNG/JPG content photos (10 MB each). **Select Photo** opens a
single-file picker. To add more photos, save the preview and select each photo in
turn. Preview keeps per-photo captions and Personal/Professional/Both audience.
Save commits the local selection, Cancel discards editor changes, and thumbnails
can be removed before publishing. Continue uses existing uploadFile/createPost actions to create one
image post per photo. Profile picture and banner behavior remains unchanged.
Figma reference: Add Media 563:518 and 536:1015, inspected read-only in Chrome;
MCP design context remains unavailable due to View-seat call limit.

Within the mounted setup session, successful uploads/posts are remembered and
submission is synchronously locked. A failed/lost create response is uncertain:
Continue checks the current user's feed for that exact uploaded URL, and never
blindly repeats that create. If not found in the returned feed, publishing stays
blocked with recovery feedback. Existing backend has no idempotency key; this is
not a durable exactly-once guarantee across reloads/new selections. Draft files
and progress are session-local. Backend/mobile/Figma unchanged; no live writes.

Acceptance: npm test -- src/pages/onboarding/AddMedia.test.jsx tests/action.test.js
and npm test -- src/pages/onboarding/AddMedia.test.jsx src/components/modals.
Browser: npm run test:e2e -- --grep '#1443|#1444|signup preview'. The #1443 check opens the native single-file picker and verifies sequential selection.
Controlled API cases run Chrome desktop and mobile emulation, covering captions,
audiences, local cancel/remove, separate posts and upload failure retry without
repeating completed posts. Unit checks additionally cover lost create responses,
double submit, unmount, and Escape closing Audience before the parent preview.
Synthetic picker screenshots are under ignored `test-results/1443-current` (before at `cfdf055`) and `test-results/1443-single-photo-after`.
Build/lint pass with existing warnings. Physical mobile and live publishing are
not tested. Independent review found an Escape handling issue, fixed with regression.

### Onboarding profile post count (PMS #1444)

After selected content photos publish, onboarding refreshes the signed-in profile before navigating to Home. The post count comes from the profile endpoint. The Playwright check tagged `#1444` uses synthetic upload and API responses and verifies that both posts and **2 Posts** appear on first opening My Profile. The stale count was reproduced at frontend revision `f0b9bf2`. Synthetic captures are under ignored `test-results/1444-local` and `test-results/1444-after`.

Signup content UI correction (2026-11-30): read-only Chrome Figma inspection of
563:652 confirms 667px preview width, 48px padding, 24px gaps, 8px radius and
#1C1C1C surface. Upload field 563:684 uses #858585 at 4%, #777 border at 0.5px,
120px height. Removed visible extra heading/count, compacted Audience with
higher-specificity rules to survive shared stylesheet load order, removed single
image arrows and added failed-avatar fallback. Image remains contained without
cropping and uses the same surface instead of a dark letterbox. Desktop/mobile
Chrome cases assert field fill, borderless 32px Audience and decoded fallback
avatar; screenshots inspected. 12 unit and 4 browser checks pass; build passes
with existing bundle-size warning. Independent review found no blockers.

Shared composer follow-up (2026-11-30): signup preview now reuses Header's Post
modal, author/audience menu (including existing icons) and text editor through
PostComposerContent. Removed signup-specific dropdown and editor styling. Shared
font is explicitly Home's Inter stack to prevent DM Sans inheritance on signup.
Save/Cancel remain local-draft actions; Continue's publish/retry logic is unchanged.
Nested thread/video-link dialogs temporarily replace the parent composer to avoid
backdrop overlap. Audience closes when focus leaves; Escape closes a focused menu
first and otherwise closes its parent. Browser parity compares computed font,
weight, color and background on the two entry points (desktop/mobile). Controlled
API coverage also exercises thread submission and signup retries. No live posts.
The shared dialog portals to document.body so signup form styles cannot override
its heading/editor. Final focused unit run: 78 passed (maxWorkers=2); an earlier
concurrent run hit a Comments timing failure, cleared on the controlled rerun.
Eight desktop/mobile browser cases passed before the final focus/portal isolation;
the four affected signup/parity cases passed again afterward. Build/lint passed
with existing warnings. Independent review cleared focus-leave Escape handling.

Compact signup media preview (2026-11-30): read-only Figma review confirmed no
Post heading/close control and no leading icon on the selected Both audience.
The shared composer exposes opt-in preview presentation, leaving Header defaults
unchanged. Caption placeholder is Add caption to this media. A viewport-bounded
680px-max grid reserves caption/actions and gives the remaining height to the
contained image; 12px desktop/8px small-screen gaps replace oversized spacing.
30 focused unit tests, 4 Chrome desktop/mobile cases and build pass. Browser
checks verify no internal overflow, decoded image, all actions within viewport,
and 844x390 landscape fit. Synthetic screenshots inspected; no live publishing.
Independent review found no blockers.

Saving recovery (2026-11-30): Chrome showed Add Media stuck in Saving with
all controls disabled. Both the shared API fetch and signed upload PUT lacked
request deadlines. API requests now abort after 30 seconds (including response
body consumption); signed uploads abort after 120 seconds. Timers are cleared.
Add Media retains selections, uploaded-file cache and uncertain-post protection.
441 unit tests and 4 desktop/mobile browser cases passed, including a stalled
upload, recovery, successful retry, and partial publication without duplicates.
Browser tests use controlled API fixtures; the exact cause of the user's pending
live network request was not established. Existing in-flight requests started
before this change do not acquire the new deadlines. Independent source review
found no blockers. Backend and mobile repositories are unchanged.

Live verification (2026-11-30): on localhost:5173 with the live backend,
selected Downloads profile photo (117 KB), banner (9.6 MB), and one content
photo (9.6 MB). Published caption “Media upload verification — 30 Nov 2026”.
Save completed and navigated Home. Reloaded Profile: profile photo, banner,
and the single new post persisted; checked decoded image dimensions and complete
loading. Larger images took time to upload/download. Used the native file chooser
because extension setFiles still reported missing file URL access. Removed the
Add Media 10 MB client check for profile, banner and content; PNG/JPEG checks
remain. 14 AddMedia tests pass, including selection/submission of a synthetic
25 MB image. No backend, mobile, or Figma changes; no Git push.

Delivery gate (2026-11-30): final pending media/UI changes passed 443 unit tests,
6 Chrome desktop/mobile checks, production build and lint (existing warnings).
Independent cumulative review against origin b500bd1 found no blockers; no
workflow/dependency changes. Profile-type selectors reuse User and Briefcase for
Both. Preview is capped at 600px, caption focus stays grey, image fills without
border/background, and content tiles are equal-sized. Only the feature branch
is being pushed; the unchanged deployment workflow triggers on main only.

Signup verification (2026-12-01, source 97ffd59): signed-in Chrome live geography
reads selected India > Madhya Pradesh > Bhopal and showed loading inside dropdowns.
Empty signup and work forms displayed required-field errors. Fresh live registration
is pending a user-supplied test email/phone, OTP and Terms acceptance; existing
account data was not overwritten. 95 signup/onboarding unit tests passed. Six
focused Chrome desktop/mobile checks passed: work > education > location > typed
pronunciation > Add Media navigation and save payloads, reloaded work/education,
profile/banner uploads, content publication and partial-failure retry. Those writes
use controlled APIs and do not establish a new live account's persistence. Added
one reusable browser regression for the complete onboarding route sequence. No
production code change or push in this verification task.

### Legal pages (1 Dec 2026)
- `/terms` and `/privacy` are public routes; Settings, account menu and signup links point to these pages.
- Content copied without wording changes from `Scaleupdevelopers/SocialKNKT_Mobile_App`, branch `feat/profile-editProfile`, commit `e11f2c7f8ea21c0f5a71b6e27bd09e0052d1da05`, files `lib/view/screens/dashboard/settings/{terms_conditions,privacy_policy}.dart`. Stored as structured text in `src/pages/legal/legalContent.json`.
- Source has 16 terms sections and 10 privacy sections. The source Terms section 13.1 contains `[Insert State / Country]`; this is preserved, not an approved jurisdiction chosen by the web implementation. Content owner should resolve it before publication.
- Run `npm run test:e2e -- tests/e2e/legal.spec.js` to verify public access, full sections, footer, reload, document navigation and mobile overflow.

### Web chat transport (1 Dec 2026)
- Backend reference: `codex/chat-socket-integration` commit `321203b9093209cd6483cd1b369c4cad5ce08e89`. This differs from the legacy mobile handoff.
- Text messages use REST `POST user/chat/messages`; Sails socket requests authenticate with Bearer headers for `POST user/chat/inbox/subscription`, `POST user/chat/room/subscription`, `POST user/chat/room/read` (roomId/messageId) and `DELETE user/chat/room/subscription`. Receive `chat:message` and `chat:inbox`.
- `chatTransport.js` adapts conversation commands to Sails socket request envelopes. Readiness waits for subscriptions, auth changes discard callbacks, and REST/event IDs merge through existing message state. No automatic message-write retries.
- Set matching `VITE_API_URL` (ending `/api`) and `VITE_SOCKET_URL` only after deployment confirmation. Prod HTTPS `/api/v1/check` returned 404 during this task; no authenticated live send was verified. Mobile-only message/join_room events are not sent by the web transport.
- Run `npm test -- src/pages/chat`; includes transport subscription failure, auth/disposal, message send and read contract checks. Full live moderation/media verification remains pending deployment confirmation.
- Sails hook uses Socket.IO 2.x; dedicated `socket.io-client-sails` alias pins client 2.5.0. Existing v4 dependency stays available to other callers. npm install reports 9 audit findings overall (3 moderate, 6 high); legacy socket dependency needs security review before release.

### Two-profile live chat verification (1 Dec 2026)
- Tested two separate Chrome test profiles against the configured test API; local ignored `.env.local` supplies the socket URL.
- Sent test messages in both directions; each appeared live without reload. Reloaded both profiles and reopened history; messages persisted once each.
- With the recipient viewing another room, the next test message produced Unread. Opening the conversation cleared it; after reload the unread marker stayed cleared.
- Verified received/own bubble alignment in the sender’s profile (left/right respectively). Removed animated room/history skeletons; retain plain initial loading text and preserve loaded messages during refresh/pagination.
- Chat unit/transport checks: 33 passed. No backend/mobile edits or push. Test messages remain in the test conversation.

### Staging WebSocket redeployment (2026-12-03)

Staging web at `dev.socialknkt.com` uses `/api` for REST and `https://api.socialknkt.com` as its Socket.IO origin. The staging API's exact `/socket.io/` Nginx location forwards the HTTP/1.1 Upgrade headers to Sails on loopback. The prior public request returned HTTP 400 while loopback upgraded. Nginx validation and reload passed, and the public route returned HTTP 101 with an Engine.IO open packet.

GitHub Actions repository variable `VITE_SOCKET_URL` was configured and [deploy run 47042880060, attempt 2](https://github.com/Scaleupdevelopers/SocialKNKT_Web/actions/runs/47042880060/attempts/2) successfully rebuilt and uploaded revision `37fc720899a0af3ab106c771588beb464a5d54d1`. The deployed chat asset `Chat-CQri2Jhh.js` contains the verified socket origin. Unit tests and the built frontend smoke test passed in the run.

Two signed-in QA accounts opened the same staging conversation in Chrome. One used the hosted URL and the other used an isolated localhost origin proxying the byte-identical deployed chat asset and the same authenticated staging API. Each account sent one synthetic message. The other account saw it once before any refresh, and each sender saw one copy. The test messages remain in the QA conversation.

The Nginx rollback copy is on the staging API at `/var/backups/socialknkt/api-nginx-before-ws-20261203T055130Z.conf`. The prior web assets are backed up on the staging frontend at `~/staging-deploy-backups/pre-chat-redeploy.8yyeq8`.

### Web chat photo sharing (2026-12-01)

In a conversation, choose **Attach photo**, select a JPG, PNG or WebP, then use the message send arrow. A removable preview appears above the message field. The field stays editable. Sending the photo preserves any typed text for the next message. The outgoing photo appears in history with **Sending…** during upload and delivery confirmation. The web client uploads through the existing signer and sends the resulting object URL as the message text. Chat participants see an inline photo on web and can open the original. The URL can be opened by anyone who has it. For another storage environment, set `VITE_CHAT_MEDIA_ORIGIN` to the HTTPS origin returned by its upload signer.

On local branch feature/web-completion (working tree based on 97ffd59), One test account sent a photo through the test API. The recipient’s open Chrome conversation received it live. After reloading both profiles and reopening the room, both histories contained one photo, both inboxes displayed “Photo”, and the original opened from the recipient’s history. The live message remains in the conversation. Run `npm test -- src/pages/chat` for selection, cancellation, upload failures, retry, room switching and history coverage.

The unified composer was exercised in Chrome at 1440 × 1024 and 390 × 844 with synthetic data. Delayed upload and message responses covered both pending stages. Cancel, send and reload produced one upload and one persisted photo in each run. The inbox places the timestamp beside the name and truncates a long last-message preview.

### Chat favorites, receipts and reconnect recovery

The web client uses the backend contract from PR #2 (`dac6325`). Stars persist per account through `PUT /user/chat/room/favorite`. Inbox updates refresh rooms and unread count. Outgoing messages use the peer's saved read position and `chat:read` events. On reconnect, cursor reads recover messages back to the last completed checkpoint before advancing it.

Run `npm test -- src/pages/chat` for the API contract, favorites, read receipts and interrupted recovery. Run the chat and inbox Playwright cases for desktop and mobile. The production WebSocket handshake returned HTTP 502 on 1 December 2026.

Local verification passed 46 chat tests, eight desktop/mobile Playwright checks, and the production build. The signed-in Chrome test verified star persistence after reload and restored the original star state. After the peer opened the conversation, the sender showed saved Read receipts after reloading. The live Sent-to-Read transition was not observed in that run.

### Header notification panel

The web panel follows the Figma Notifications frame at `213:6439`. It uses the existing paginated notifications API, groups activity by date, and displays image or video thumbnails supplied by the API. The Flutter notification screen supplies the request flow. Initial requests let users choose Personal, Professional, or Both, while typed requests show only the requested type under Accept. Acceptance and decline reuse the web connection-request endpoint and refresh the header count.

Run `npm test -- src/layouts/NotificationsPanel.test.jsx src/layouts/ConnectionRequestsPanel.test.jsx`. The desktop and mobile notification Playwright tests cover grouped activity, inline request acceptance, post and thread routing, and comment lookup recovery.

The Notifications and Connection Requests headings omit the three-dot menus. The Header icons open, switch, and close the panels. Escape also dismisses the open panel. Accept and Decline remain available on request rows.

Using baseline `a951c61`, the new heading regression reproduced both menu buttons in desktop Chrome and emulated iPhone 13. After the change, 18 Playwright checks passed in the frontend checkout, including notification routing and the earlier Profile header regressions. The two panel unit suites passed 23 tests. Tests use synthetic API responses. Before and after heading captures are under the ignored `test-results/header-panel-dots-before-a951c61` and `test-results/header-panel-dots-after-a951c61` directories. Lint and build passed with existing warnings. Independent review cleared the patch.

### Edit Profile Media posts (2026-12-02)

Edit Profile → Media shows the signed-in member’s published media and Flicks. Edit media opens the grid controls. **Add** stages a photo or video with its caption and audience. **Remove** stages deletion of that post. The grid **Save** applies the queued changes. **Cancel** discards unsaved changes. Profile photo, headshot, résumé, and certificate editors are outside the scope of this section.

Figma references `537:1193`, `537:1558`, and `580:639` were inspected read-only in the signed-in browser. Backend source `f4f9565` supplies the owner-scoped reads `get-my-all-post` and `get-all-my-flick`, signed upload, post creation, and owner-checked post deletion. Published posts support preview and removal. In-place editing is pending backend contract and authorization verification.

Run `npm run test:e2e -- tests/e2e/profile-media.spec.js tests/e2e/integration.spec.js --grep 'edit profile Media'` for desktop and emulated mobile Chrome. The synthetic API cases cover ownership filtering, staging and cancel, publication and removal, video preview, retry after a failed read, recovery from an unconfirmed publish, and switching accounts mid-save. Capture directories under ignored `test-results/` are `edit-profile-media-before-5a1235a` and `edit-profile-media-after-5a1235a`. The before browser used checkout `a951c61`, whose editor sources match baseline `5a1235a`. Verification uses local synthetic posts.

Before the attachment-editor removal, this flow passed 10 browser checks and 55 unit tests. Lint, build, the targeted complexity check, and `git diff --check` passed. Independent review cleared the runtime change.

After the attachment-editor removal, the regression passed in both grid modes on desktop Chrome and emulated iPhone 13 with existing attachments in the synthetic account. Captures are under the ignored `test-results/media-attachments-before-5a1235a` and `test-results/media-attachments-after-5a1235a`. The focused Playwright run passed 20 checks for Media and the remaining Edit Profile forms. The separate Profile document-viewer run passed on both viewports. `npm test -- src/pages/settings/components/EditProfileContent.test.jsx src/pages/settings/components/profileDraft.test.js src/pages/profile/Profile.test.jsx` passed 84 tests. Lint and build passed with existing warnings. Independent review cleared the removal.

Media uses square shimmer tiles in the grid during initial and next-page loading. The next page is requested as the scroll reaches the end of the grid. Loaded tiles stay visible. A failed page can be retried. The synthetic regression checks tile geometry, reduced motion, scroll-triggered requests and exhaustion on desktop Chrome and emulated iPhone 13. Captures are under ignored `test-results/edit-media-scroll-before-5a1235a` and `test-results/edit-media-scroll-after-5a1235a`. The final single-worker Playwright run passed 12 checks. The focused editor and Profile unit suites passed 63 tests. Lint, build, complexity, and diff checks passed. Independent review cleared the change.

The Edit Profile page scrolls to Media, then the focusable Media grid scrolls independently. The paging sentinel is inside the grid. The browser regression scrolls the outer page, moves focus to the grid, and checks that paging leaves the outer scroll position fixed. Before and after viewport captures are in the ignored `test-results/edit-media-pane-before-5a1235a` and `test-results/edit-media-pane-after-5a1235a` directories. The Media browser suite passed all 12 cases on desktop and emulated mobile. Lint, build, complexity, and diff checks passed. Independent review cleared the change.

The Media dialog uses the shared post composer and **Save** and **Close** actions. Drafts support caption, audience, and media replacement. Dialog Save stages changes, and grid Save publishes them. For published posts, the dialog displays the existing values, disables Save, and focuses Close. The current backend revision `f4f9565` was checked for the post-update contract. Published edits remain pending backend authorization verification. Dialog and dropdown captures are under ignored `test-results/edit-media-dialog-before-5a1235a` and `test-results/edit-media-dialog-after-5a1235a`. The focused suites passed 18 browser checks and 41 unit tests. Browser coverage used synthetic APIs, desktop Chrome and touch selection on emulated iPhone 13. Lint, build, complexity, and diff checks passed. Independent review cleared the change.


Published posts now support caption and audience edits, and existing image posts support image replacement. Open **Edit media**, select the post, and use dialog **Save** to stage the edit. Grid **Save** sends the original `postId` and only changed fields to `PUT /api/v1/user/post`. An explicit empty `description` clears the caption. Grid **Cancel** discards staged changes. A failed update keeps its draft and reuses the uploaded image URL on retry.

Backend main revision `acadc52` was inspected read-only. It checks post ownership and modifies the existing post record. It leaves stored thumbnails untouched, so Search or Comments may still display a legacy thumbnail when one exists. The installed staging revision and authenticated staging saves were unverified. The baseline browser regression reproduced the disabled caption field. All 16 Media browser checks passed in local desktop Chrome and emulated iPhone 13 using mocked APIs. All 483 unit tests, the build, lint with existing warnings, targeted complexity, diff checks, and independent review passed. Synthetic captures are in `test-results/edit-published-before-5a1235a` and `test-results/edit-published-after-5a1235a`, based on `5a1235a` with local changes.


The final Media flow opens a published post for editing from its tile. The caption and audience are editable, and dialog **Save** updates the same post directly. **Close** discards unsaved changes. The Media header has no edit or delete controls, and the grid ends after the last post without an Add tile. The displayed photo is a preview. Pagination and ownership filtering remain part of the grid.

Using the updated local web build connected to the live staging API, desktop Chrome verified a caption change, an explicit caption clear, and a Personal-to-Professional audience change on one existing QA post. The post ID, image URL, one like, and both comment texts matched the baseline. The original caption and audience were restored and read back. The hosted staging frontend served an earlier build during this QA run.

The baseline showed the Add tile at the end of the grid. All 10 final Media browser checks passed on desktop Chrome and emulated iPhone 13 with synthetic API responses, including pagination, retry and account switching during Save. All 484 unit tests, build, lint with existing warnings, targeted complexity, diff checks, and independent review passed. Synthetic UI captures are in `test-results/media-direct-before-5a1235a`, `test-results/media-direct-after-5a1235a`, `test-results/media-no-add-before-5a1235a`, and `test-results/media-no-add-after-5a1235a`.

### Profile Posts and Flicks headers (2026-12-02)

My Profile and Other User Profile omit **See All** from the Posts header and Media → Flicks, including Saved Flicks on My Profile. The Posts audience filters and Flicks previews remain available.

Local Chrome with synthetic API responses covered desktop (1440 × 1024) and emulated iPhone 13 (390 × 844). All six removal regressions failed as expected on baseline `a951c61`. With the patch, all 14 focused browser checks passed, including profile scrolling, Saved Flicks previews, Home Flicks placement, and Search and KNKT topic See All flows. Before and after captures are in the ignored local directories `test-results/profile-see-all-before-a951c61` and `test-results/profile-see-all-after-a951c61`.

`npm test -- src/pages/profile/Profile.test.jsx` passed 36 tests. `npm run lint` and `npm run build` passed with existing warnings. Independent review cleared the patch. Verification covered the local checkout and mocked responses.

### Horizontal Profile Media (2026-12-02)

My Profile and Other User Profile show **My Feed** and **Flicks** in separate horizontal rows under **Media**. Saved Flicks uses the same layout. Each row supports native horizontal scrolling and keyboard arrow keys. Approaching the end loads the next page and retains the existing tiles. Vertical scrolling moves through the profile page.

Local Chrome checks use synthetic API responses at 1440 × 1024 and emulated iPhone 13. The four horizontal row cases reproduced the vertical layout on baseline `5a1235a`. The final frontend checkout passed 16 browser checks, including the existing vertical pagination in Edit Profile, and 42 profile and pagination unit tests. Lint and build passed with existing warnings. Independent review cleared the change. Viewport captures are under the ignored `test-results/profile-horizontal-before-5a1235a` and `test-results/profile-horizontal-after-5a1235a` directories.

My Feed shows the first ten tiles in two rows of five. Later items fill columns top to bottom, so 11 sits above 12, 13 above 14, and an unpaired item occupies the top of the next column. Both rows scroll together. Flicks uses one row.

Four continuation regressions reproduced the earlier row-first placement and passed after the fix on desktop Chrome and emulated iPhone 13. The focused browser suite passed eight checks, and all 36 Profile unit tests passed. Lint and build passed with existing warnings. Independent review cleared the change. Synthetic captures are under the ignored `test-results/profile-feed-pairs-before-5a1235a` and `test-results/profile-feed-pairs-after-5a1235a` directories.

### Edit attachments from My Profile Posts (2026-12-02)

The owner can select the gradient **+** at the top right of the Headshot, Certificates and Licenses, and Resume cards. Placement follows the Professional frame in the Figma Profile section `240:2156`, inspected read-only. Each button opens a dialog with one upload box, a preview of the selected image or first PDF page inside that box, and Cancel and Save. The Headshot picker accepts image files of any format and rejects documents. Certificates and Resume accept documents, including non-PDF types. The pickers apply no file size cap and omit filenames and format hints. For files the browser cannot preview, the box shows a document icon.

The web uses the existing signed upload and `PUT /api/v1/user/profile` from backend revision `f4f9565`. The write contains only the selected field. New headshots and certificates append to their lists. The API stores one resume URL, so saving a resume replaces the current one. Retrying a failed save reuses the uploaded URL. The editor rereads the profile before writing and checks whether the resume changed while the dialog was open. Simultaneous array writes still depend on the backend's whole-field update semantics.

The broad browser suite passed 20 desktop and emulated iPhone checks with synthetic APIs, including upload, replacement, cancel, retry, previews, and profile visibility. The Profile unit suite passed 36 tests. Lint, build, complexity, and diff checks passed, and independent review cleared the change. Before and after captures are under ignored `test-results/profile-attachments-before-5a1235a` and `test-results/profile-attachments-after-5a1235a`.

The simplified dialogs passed eight local Playwright checks across desktop Chrome and emulated iPhone 13 with synthetic API responses. The baseline reproduced the extra Replace button on both viewports. Before and after captures are under the ignored `test-results/profile-simple-attachments-before-5a1235a` and `test-results/profile-simple-attachments-after-5a1235a` directories.

The upload dialog follow-up reproduced the visible filename on both viewports before the change. Eight local browser checks passed with mocked responses, including selection and save of a 16 MiB GIF. The two upload flow checks also passed with a PDF whose MIME type was generic. The Profile and upload action suites passed 40 unit tests. Lint, build, complexity, and diff checks passed, and independent review cleared the dialog changes. Synthetic captures are in the ignored `test-results/profile-attachments-unrestricted-before-5a1235a` and `test-results/profile-attachments-unrestricted-final-5a1235a` directories.

The image-only Headshot regression reproduced PDF selection on desktop Chrome and emulated iPhone 13 before the update. Afterward, eight local browser checks passed with mocked responses, including PDF rejection with Save disabled, a 16 MiB GIF Headshot upload, and document selection in Certificates and Resume. The Profile and upload action suites passed 40 unit tests. Lint, build, complexity, and diff checks passed. Independent review cleared the patch. Evidence is in the ignored `test-results/profile-headshot-image-only-before-5a1235a` and `test-results/profile-headshot-image-only-after-5a1235a` directories.

### Profile document preview loading

Certificate and Resume viewers use one full-area shimmer while the preview loads. PDF page placeholders remain in place until their canvases finish rendering. Offscreen pages and reduced-motion previews use a static placeholder. The modal controls stay available while the document loads.

The baseline regression showed the placeholder did not fill the preview on desktop Chrome or emulated iPhone 13. Both focused browser checks passed with delayed synthetic PDFs after the test fixture was adjusted to hold the response without requiring the PDF request to start within five seconds. Twelve companion viewer, recovery, gallery, and attachment checks passed. All 36 Profile unit tests passed. Lint and build passed with existing warnings. Complexity, diff checks, and independent review passed. Captures are in the ignored `test-results/profile-document-shimmer-before-5a1235a` and `test-results/profile-document-shimmer-final-5a1235a` directories.

### Delete attachments from My Profile Posts

The owner can use the red trash control on the Headshot and Certificates and Licenses cards to open a file list. Each row has its own Delete action and confirmation. Resume can be removed from its card or from below the Resume preview. Other profiles remain read-only. The card icons follow the red delete treatment in the Figma Professional frame `240:2700` and its Resume vector `676:1209`, checked in the browser because the Figma connector was rate-limited.

The web client rereads the signed-in profile and changes only the selected field through `PUT /api/v1/user/profile`. List fields preserve other items, including duplicate URL occurrences. The single-resume field is cleared with an empty string. The operation removes the profile reference. Simultaneous whole-field writes still depend on the backend update semantics.

Desktop Chrome and emulated iPhone 13 reproduced the missing controls before the patch. Both then passed the mocked attachment deletion journey, including cancellation, retry, focus restoration, persistence after reload, and preserving unrelated files. The 40 unit checks passed. Lint and build passed with existing warnings. Complexity, diff checks, and independent review passed. Captures are in ignored `test-results/profile-attachment-delete-before-5a1235a` and `test-results/profile-attachment-delete-after-5a1235a`.

The companion multipage viewer initially exceeded its five-second mobile PDF wait and passed on both viewports after the test used a longer render timeout. All 12 targeted browser scenarios passed across the main and viewer recheck runs.

The attachment-card trash controls sit inside the bottom-right corner of each preview. They use the Figma Certificate control dimensions, with a 13.5 px dark red glyph inside a 24 px control (nodes `240:3040` and `240:3039`). The background is transparent and the tap area is 44 px. Headshot and Certificate previews are at least 180 px tall. They show one centered dot per attachment up to five inside the bottom edge, with a transparent background behind the dots. The cards use swipe scrolling and dot navigation. The active dot wraps to the first slot on the sixth item. Dot clicks select the matching slot in the current group, with unavailable slots in a partial last group pointing to the previous group. The active dot follows horizontal scrolling, resizing and changes to the attachment count. The dot treatment follows the Headshot viewer in Figma (`715:1120`, with an 8 px inactive dot in `715:1159`), inspected in the browser because the connector was rate-limited. Headshot and Certificate removal use a scrollable list with a close control. Choosing a row opens an item-specific confirmation using the shared compact delete style. Cancel and Escape return focus to the selected row, and a failed request leaves Delete focused for retry.

The UI follow-up reproduced the old Done button on both viewports. All 10 mocked browser attachment scenarios passed on desktop Chrome and emulated iPhone 13, including the icon positions, a 16-headshot list, confirmation focus, cancellation and retry. The 40 unit checks, lint, build, complexity and diff checks passed. Independent review cleared the changes. Synthetic captures are in the ignored `test-results/profile-delete-polish-before-5a1235a` and `test-results/profile-delete-polish-after-5a1235a` directories.

The carousel follow-up reproduced the upper-corner icon on desktop Chrome and emulated iPhone 13. All six targeted mocked browser checks passed, covering transparent bottom-right trash controls, three Headshot dots, four Certificate dots, scroll and dot navigation, preview selection, and delete followed by add. The 40 unit tests, lint, build, complexity and diff checks passed. Independent review cleared the patch. Synthetic captures are in the ignored `test-results/profile-carousel-before-5a1235a` and `test-results/profile-carousel-after-5a1235a` directories.

The five-dot limit follow-up reproduced seven visible dots for seven attachments before the patch. All eight targeted mocked browser checks passed on desktop Chrome and emulated iPhone 13, including the single-dot state, fifth-to-sixth wrap, partial-group navigation, the measured trash treatment, and delete followed by add. The 40 unit tests, lint, build, complexity and diff checks passed. Independent review cleared the patch. Captures are in ignored `test-results/profile-five-dots-before-5a1235a` and `test-results/profile-five-dots-after-5a1235a`.

The carousel controls follow-up reproduced the red trash background on desktop Chrome and emulated iPhone 13. Eight targeted browser checks passed with mocked responses, covering gray trash styling, taller previews, dots inside the preview, side arrow navigation and endpoints, and the fifth-to-sixth dot wrap. The 40 unit checks, lint, build, complexity and diff checks passed. Independent review cleared the changes. Synthetic captures are in ignored `test-results/profile-carousel-controls-before-5a1235a` and `test-results/profile-carousel-controls-after-5a1235a`.

The color follow-up passed four mocked browser checks on desktop Chrome and emulated iPhone 13, including assertions for the light-gray trash circle and transparent dot tray. The build, diff check and independent review passed. Compare the previous `test-results/profile-carousel-controls-after-5a1235a` captures with `test-results/profile-carousel-colors-after-5a1235a`.

The medium-gray and arrow-removal follow-up passed four mocked browser checks on desktop Chrome and emulated iPhone 13. The tests cover the neutral gray, absence of card arrows, dot scrolling and the viewer's Next file control. The 40 unit checks, build, diff check and independent review passed. Compare `test-results/profile-carousel-colors-after-5a1235a` with `test-results/profile-gray-no-arrows-after-5a1235a` for the synthetic before and after captures.

The icon-only follow-up removes the card trash circle's fill. The darker red glyph has approximately 3.15:1 contrast against the document preview background. Both mocked deletion journeys passed on desktop Chrome and emulated iPhone 13, along with the build and diff check. Compare `test-results/profile-gray-no-arrows-after-5a1235a` with `test-results/profile-trash-icon-only-after-5a1235a` for the before and after captures.

### KNKT Ask a question card

The screenshot-based Ask a question card appears on the right of the KNKT feed on desktop and above it on mobile. It shows up to three questions from the loaded KNKT results, with See All when more questions are available. Question cards open the existing detail route.

The inline Send button passes the current draft into the shared Ask or Share composer. Posting uses the existing type-1 question API, which requires location and category. Cancel preserves the inline draft. On success, the card clears the draft, restores focus to the input and refreshes the current KNKT feed.

Four mocked Playwright checks passed on desktop Chrome and emulated iPhone 13, covering right-side placement, mobile layout, both composer entry points, failed request retry, and topic navigation. All 36 KNKT and Ask or Share unit checks, the build, targeted complexity and diff checks, and independent review passed. Synthetic captures are under the ignored `test-results/knkt-questions-before-5a1235a` and `test-results/knkt-right-question-after-5a1235a` directories.

The compact layout follow-up places the plus beside the heading and sizes question cards to one, two, or three lines. Longer previews show an ellipsis and keep their full accessible names. Both desktop and emulated iPhone 13 checks passed, along with the build, diff check and independent review. Synthetic captures are under `test-results/knkt-compact-before-5a1235a` and `test-results/knkt-compact-after-5a1235a`.

The header follow-up removes the plus from Ask a question. Both mocked browser checks passed on desktop and mobile, including the absence of the plus and the Send flow. The build, diff check and independent review passed. Compare the `test-results/knkt-compact-after-5a1235a` and `test-results/knkt-no-plus-after-5a1235a` captures.

The question input now shows focus on the outer field border. A system-color outline marks focus in forced-colors mode. Both desktop and mobile browser checks, the build, and the diff check passed. Synthetic captures are in `test-results/knkt-question-focus-before-5a1235a` and `test-results/knkt-question-focus-after-5a1235a`.

The question field focus border and See All text now use the shared Search gradient. In forced-colors mode the field uses a system focus outline and See All uses system button text. Question detail omits the in-page Back to threads button. Browser history returns to the feed. Six desktop and mobile browser checks and 40 unit checks passed, along with the build, diff check and independent review. Synthetic captures are in `test-results/knkt-question-focus-after-5a1235a` and `test-results/knkt-question-gradient-after-5a1235a`.

The Back to threads follow-up restores a compact button on question detail. It opens the KNKT feed from directly linked threads. Both mocked desktop Chrome and emulated iPhone 13 checks passed, including keyboard focus and activation. All 490 unit tests, the build, diff check and independent review passed. Compare the question detail captures in `test-results/knkt-question-gradient-after-5a1235a` and `test-results/knkt-styled-back-after-5a1235a` at base revision `5a1235a` with local changes.

The next KNKT follow-up anchors the thread options menu below the three-dot trigger, removes Back to threads, and renders the sidebar questions as static previews. On the baseline, opening Report widened the trigger from about 23 px to 138 px on desktop, and question previews changed color on hover and opened the thread. All 22 selected Playwright checks passed against mocked responses on desktop Chrome and emulated iPhone 13. All 490 unit tests, the build, lint with existing warnings, diff check and independent review passed. Compare synthetic captures under `test-results/knkt-menu-before-5a1235a` and `test-results/knkt-menu-after-5a1235a`. The previous Back to threads entry records the baseline button. All captures used base revision `5a1235a` with local changes.

The KNKT thread options menu now closes on an outside click or tap. The trigger still toggles the menu, and Report still opens its dialog. The baseline left the menu open in both browser projects. All four mocked KNKT browser checks passed on desktop Chrome and emulated iPhone 13, along with 490 unit tests, the production build, diff check and independent review. Synthetic before and after captures are under `test-results/knkt-dismiss-before-5a1235a` and `test-results/knkt-dismiss-after-5a1235a` at base revision `5a1235a` with local changes.

The Ask a question panel now uses a 328 px desktop column and a taller, independently scrollable list with a smaller viewport-relative height on mobile. It displays all loaded questions, including questions appended by the existing feed pagination. The composer stays below the scroll area. The baseline showed three of the ten returned questions until expansion. All six synthetic desktop and emulated iPhone 13 browser checks passed, including keyboard scrolling and second-page results. All 484 unit tests, the build, lint with existing warnings, diff checks and independent review passed. Compare captures in `test-results/knkt-questions-scroll-before-5a1235a` and `test-results/knkt-questions-scroll-after-5a1235a`.

### Cold-load frontend pass (2026-12-03)

Branch `codex/web-load-performance` is based on the local `dev` merge at `6ec4762`. Password recovery, account verification, support, legal, and KNKT Fund now load by route. The first Home card and direct post detail load media eagerly. Subsequent feed images, document thumbnails, and embeds use native lazy loading. Videos with posters defer media bytes until playback, and videos without posters retain metadata loading. Flick thumbnails use native lazy loading, and the video fallback is preserved.

Local production builds were compared with fresh Chrome iPhone 13 contexts, 4× CPU throttling, 150 ms network latency, 200,000 B/s download, and mocked API data. Initial gzip transfers for JavaScript and CSS fell from 137,210 to 106,444 bytes on sign-in and from 153,587 to 140,469 bytes on Home. Initial Home feed photo requests fell from eight to three. Local timing samples varied and do not establish production API latency. Synthetic viewport captures and raw results are in ignored `test-results/web-load-benchmark-6ec4762`.

Run `npm test -- --maxWorkers=4`, `npm run build`, and `npm run test:e2e -- tests/e2e/integration.spec.js --grep 'Home defers|Home puts Flicks|Home Flicks use|loads its OTP styles'`. Eight desktop and emulated mobile browser checks passed, along with the build, lint with existing warnings, diff check, and independent review. The tests cover the existing feed order, deferred video playback, lazy photos when scrolled into view, Flicks fallback, and OTP layout on a direct visit.

Staging cache headers and live authenticated API timings remain follow-up checks. Cache fingerprinted build assets independently of the HTML document and authenticated API responses. Compare live feed response timing and first visible post under the same network settings before changing pagination.

### Session-scoped header count cache (2026-12-03)

Phase 1 on `codex/web-load-performance` creates a TanStack Query client inside the authenticated route boundary. The Connections and Notifications badge queries are fresh for 15 seconds. Route changes share both cached and in-flight results. A stale focus or reconnect can refresh the badges, and connection changes supersede older reads. Opening Notifications still clears the unread badge through the existing notification-read event. Logout, account changes, and expired sessions discard read state and abort old count requests. The counts are stored in memory, and the query provider loads with the protected routes.

Run `npm run test:e2e -- tests/e2e/header-count-cache.spec.js tests/e2e/integration.spec.js --grep 'header count|header panels|notification panel|header highlights'`. The synthetic baseline at `6ec4762` made 16 badge requests across Home, Flicks, KNKT, and Home. The new path makes two until stale. Browser coverage uses desktop Chrome and emulated iPhone 13 and includes switching accounts from a separate tab, background refresh, and delayed replies after connection changes and reads. Before and after header captures are in ignored `test-results/header-count-cache-before-6ec4762` and `test-results/header-count-cache-after-6ec4762`.

### Session-scoped Home and Flicks feeds (2026-12-03)

Phase 2 reuses the authenticated TanStack Query client on `codex/web-load-performance`, based at `6ec4762`. Home posts and public Flicks are fresh for 30 seconds. Home's Flicks preview and the Flicks page share their first page and in-flight request. Cached cards stay visible while stale data refreshes on a return visit. Saved Flicks and direct post links use separate keys. Unused entries expire after the query client's five-minute default, and the entire in-memory cache is discarded when the authenticated session ends.

Stale paginated lists revalidate their loaded pages in offset order on a return visit. Focus and reconnect automatically revalidate single-page lists, which avoids issuing a long series of reads while the browser switches focus. Confirmed feed writes update or invalidate affected entries. Connection and block changes synchronously reset cached feed and post detail data before a new read.

Run `npm test -- --maxWorkers=2` and `npm run test:e2e -- tests/e2e/feed-cache.spec.js tests/e2e/profile-media.spec.js`. The mocked Home → Flicks transition issued two Home and three Flicks reads at the baseline. With Phase 2 it issues one of each, and additional visits while fresh issue neither request again. The browser coverage exercises stale refreshes with the old cards still visible, session isolation after a cross-tab account switch, and eviction after an access change. Synthetic desktop and emulated iPhone 13 captures are in ignored `test-results/feed-cache-before-6ec4762` and `test-results/feed-cache-after-6ec4762`. Staging was outside the verification scope.

All 486 unit tests, the production build, lint with existing warnings, the targeted complexity check, and independent review passed. The selected browser run passed 39 checks, including all Phase 2 checks on both browser projects. The existing desktop header-count screenshot detached during the run. Its isolated rerun passed and is in ignored `test-results/feed-cache-header-rerun-6ec4762`.

### Phase 3 — KNKT, Profile, and Search cache (2026-12-03)

KNKT caches topic/sort feeds, distinct thread links, and topic catalogs. Cached offset pages are reused only with their matching first-page generation. A stale revisit shows the cached first page during refresh. Confirmed writes update matching cached rows, resolve races with background reads, or invalidate affected list keys. Search caches by trimmed query and result category, while its audience filter still operates on the returned rows. Profiles cache posts and media by viewed user and permitted audience. The signed-in profile provider owns current-user metadata. When an other-profile access check becomes stale, content stays hidden during revalidation and after any access error.

Run `npm test -- src/pages/knkt/Knkt.test.jsx src/pages/profile/Profile.test.jsx src/pages/search/Search.test.jsx` and `npm run test:e2e -- tests/e2e/discovery-cache.spec.js`. The focused run passed 104 unit checks and 16 browser checks across desktop Chrome and emulated iPhone 13, including topic switches, stale revalidation, late like responses, private profile locks, distinct searches, and pagination. Browser artifacts are under ignored `test-results/cache-phase3-final`.

### Phase 4 — Header panels and chat inbox cache (2026-12-03)

Connection requests share a 15-second session cache. Answering a request invalidates the list and refreshes badge counts. Notifications show the cached first page on open. The backend marks notifications read during the list GET, so each explicit open performs one first-page read even if the last count was zero. Scrolling requests additional pages. Reopening supersedes an older pagination request, and simply visiting another route or reconnecting with the panel closed does not fetch the notification list. [Backend notification controller at verified revision](https://github.com/Scaleupdevelopers/SocialKNKT_Backend/blob/acadc52ecf3f3edb0503acaf54e813aea33b1eab/api/controllers/user/notifications/get.js#L287-L294)

The inbox shows cached room previews for 15 seconds and refreshes on live events, reconnect, and visibility return. A warm reopen also schedules a catch-up for the end of that freshness window if the snapshot is still unchanged. History, sends and read receipts still use the existing conversation transport. Confirmed favorite updates reach the cache even if Chat closed during the write. Session and access changes discard the affected cache.

The focused run passed 78 unit checks and 16 desktop and emulated iPhone 13 browser checks. Run `npm test -- src/layouts/NotificationsPanel.test.jsx src/layouts/ConnectionRequestsPanel.test.jsx src/pages/chat` and `npm run test:e2e -- tests/e2e/inbox-panel-cache.spec.js`. Browser captures are in ignored `test-results/cache-phase4-final`. The socket tests use simulated transport events and requests.

### All-phase regression and cold-load comparison (2026-12-03)

The final local build on `codex/web-load-performance` is based at `6ec4762`. All 490 unit tests, the production build, production login smoke test, lint with warnings, and `git diff --check` passed. The full Playwright run covered 294 desktop Chrome and emulated iPhone 13 scenarios. It passed 284 on the first run. The ten failures all passed in the focused rerun after sharing the KNKT full-topic catalog and correcting the PDF scroll and KNKT feed test selectors. A separate mobile access-check rerun exposed navigation timing in the test. With the test waiting for Home to mount before returning, the profile access check passed three times on each browser profile. Independent review cleared the final changes. Artifacts are in ignored `test-results/all-cache-phases-final`, `test-results/all-cache-phases-rerun`, and `test-results/cache-phase3-access-rerun`.

The final cold-load Chrome comparison used emulated iPhone 13, 4× CPU throttling, 150 ms network latency, 200,000 B/s download, and mocked API responses. Gzipped JS and CSS changed from 137,210 to 106,652 bytes on sign-in and from 153,587 to 154,428 bytes on Home. Home's initial photo downloads fell from eight to three. The single-run first-visible-post times were 2.40 s and 2.80 s. These timings describe the local samples. Captures and raw results are in ignored `test-results/cache-phases-benchmark`. Staging verification and live chat delivery remain pending for this branch.

### KNKT latest questions sidebar (2026-12-03)

The Ask a question sidebar reads the authenticated `GET /api/v1/user/threads/latest-questions` route, mapped to the `get-latest-questions` controller. It preserves the API's newest-first order, shows the first five, and expands to at most ten using the same response. See All and See Less appear below the question input. The list grows with the page, and See Less restores the first five. Selecting a preview marks it current and opens the matching thread, bringing it into view and moving keyboard focus to the thread. The panel hides the toggle when five or fewer questions are available. Successful question creation and deletion refresh the list, and a block or unblock discards the cached results.

The mocked desktop and mobile regression checks five-to-ten expansion, toggle placement, page scrolling, collapse, keyboard selection, one latest-questions request across the toggles, and refreshing after publish or deletion. Synthetic captures for this layout change are under ignored `test-results/latest-questions-final` (before) and `test-results/knkt-sidebar-links-after` (after). Staging responded with HTTP 401 to an unauthenticated request to the registered endpoint. The frontend checks run locally.

The selected question preview gets the gradient border and keeps its standard text color. The matching thread opens with its standard card styling. The selection regression checks both surfaces and compares the question text color before and after selection. Synthetic captures for the text color adjustment are available under ignored `test-results/knkt-sidebar-gradient` (before) and `test-results/knkt-sidebar-text-after` (after).

Opening a sidebar question replaces the thread heading with the Back to Threads button. The button restores the list for the current topic and filter, clears the selected preview, and returns keyboard focus to the restored heading. The desktop and mobile selection regression covers the heading swap and return flow. Synthetic captures are under ignored `test-results/knkt-back-to-threads` (before) and `test-results/knkt-thread-heading-swap` (after).

The collapsed preview stays on the five newest questions until the user expands it. The mocked desktop and mobile browser tests advance the clock to verify the preview stays in API order. Synthetic captures are under ignored `test-results/knkt-question-rotation` (before) and `test-results/knkt-static-questions` (after).

Activating Post while the category menu remains open keeps the submit target stable through the click or tap. The dialog stays open with a disabled Posting… button while the request is pending. A failed request preserves the question, location and categories for retry. The dialog closes after confirmed success. The mocked desktop and mobile regression reproduced the missed click before the fix, then exercises click or tap, keyboard retry, pending feedback, dismissal protection and success. Synthetic evidence is under ignored `test-results/knkt-posting-before` and `test-results/knkt-posting-after`.

### Header notification date groups

The web header groups notifications by the browser's local calendar day using the existing notification timestamp. Headings show Today, Yesterday, or a specific date for older groups. Each group uses the existing heading divider, and additional pages join the matching date group. Notifications with no usable timestamp are grouped under Date unavailable. The panel unit tests cover pagination and timestamp handling. The desktop and mobile browser tests cover group headings, dividers, and inline request actions. Synthetic captures are under ignored `test-results/cache-phase4-final` (before) and `test-results/notification-date-groups` (after).

### Queued likes

Posts, Flicks, comments, replies, and KNKT threads update the heart and count immediately. The web client sends each tap in order for the same item and session through the existing like endpoints. Home and Flicks share the queue for the same post, and each cached copy keeps its own current aggregate count. A failed request clears its remaining taps and restores the last confirmed state, since a redundant unlike can decrement the backend count. Changing accounts discards pending taps from the old session.

The focused browser checks cover repeated taps during a held write, navigation between Home and Flicks, background refresh, account switching, and recovery. Comment unit tests cover queued comment and thread-reply writes and failure handling. Synthetic captures of the pending state are under ignored `test-results/queued-likes`.

### New Post validation and text-only rendering (2026-12-04)

PMS #1077 and #1079 were reproduced at `39262ae` and fixed on `feature/bug-fixing`. The Header, Home and My Profile composers keep an empty or whitespace-only draft open and show “Add text or an attachment before posting.” No create request is sent unless the draft has text, a selected file or an explicitly submitted video link. Post cards use `media` for attachments. The feed response's `image` field duplicates the author's `userImage`, which remains visible on the author row.

Run `npm run test:e2e -- tests/e2e/integration.spec.js --grep 'rejects an empty post|a text-only post|shows a top success toast|composer previews photos'`. The eight new desktop Chrome and emulated iPhone 13 checks reproduced the two bugs before the patch. This local suite intercepts API requests. Synthetic screenshots are under ignored `test-results/composer-qa-before-39262ae` and `test-results/composer-qa-after`. The component tests also cover cancelling a video link and preserving a real photo attachment. Authenticated staging verification remains pending.

On Node 22.22.2, the full unit suite passed 496 tests and the focused Chrome suite passed 20 checks. The production build and lint passed with existing warnings. The changed functions passed the maximum complexity check of nine, and independent review cleared the patch.

### Home feed scroll pagination (2026-12-04)

Home used a zero-height loading marker with a viewport-based observer. The feed scrolls inside its own panel, whose clipping could keep that marker outside the observed area and stall pagination. Home now uses the shared scroll-container-aware pagination control. The query cache, page size, error recovery and direct post behavior retain their existing rules.

Run `npm run test:e2e -- tests/e2e/feed-cache.spec.js`. The new regression stalled at 10 posts on desktop and emulated iPhone 13 before the fix. It verifies requests for pages 0, 1 and 2, a warm Flicks-to-Home return with the first 20 posts retained, and completion at 28 after the short final page. Before and after captures from the `39262ae` working baseline and patched checkout use synthetic posts and are in ignored `test-results/home-pagination-before` and `test-results/home-pagination-after`.

On signed-in Chrome at `localhost:5173/home`, the patched app rendered 10 posts after reload, 20 after the first scroll, kept 20 after visiting Flicks and returning, and rendered 28 after the next scroll. Staging verification of the patch remains pending.

On Node 22.22.2, 18 focused browser checks, the production build, lint and the Home complexity check passed. An existing Chat pagination test failed on the first full unit run while waiting for its observer. The full rerun with `npm test -- --maxWorkers=2` passed all 496 tests. Independent review cleared the Home patch.

### Comment and reply menu dismissal (2026-12-04)

The open comment or reply menu closes on an outside click or tap inside the Comments dialog. The Comments dialog stays open, and the three-dot trigger, Report and Delete remain actionable. The focused component suite passed 49 tests. The `three-dot action menus share` Playwright check reproduced the open menu before the fix and passed on desktop Chrome and emulated iPhone 13 after it. Synthetic captures from the `39262ae` working baseline and patched checkout are in ignored `test-results/comment-menu-dismiss-before` and `test-results/comment-menu-dismiss-after`.

### Report-first comment moderation (2026-12-07)

PMS #1078 applies to comments and replies on Posts, Flicks and KNKT. The shared web menu reads the viewer-specific `isReportedByViewer` and `canDelete` booleans on existing GET endpoints. The comment or reply author can delete immediately. A successful report updates only the selected item from the returned flags and displays the disabled **Reported** label on one line. Changing accounts discards viewer-specific menu state and ignores late responses. If permissions are absent on an older response, the menu offers direct deletion only to the item author.

The contract was inspected at backend `cbb19c6c18d53b611823c99423452f6fe2e6a88d`. Deployment requires that backend contract before the frontend. A `COMMENT_NOT_FOUND` delete response refreshes the affected list and reconciles the server count. Retryable report and delete failures keep their respective dialogs available for retry. Reply count recovery preserves a concurrent local reply change.

Run `npm test -- --maxWorkers=2` and `npm run test:e2e -- tests/e2e/comment-moderation.spec.js tests/e2e/integration.spec.js --grep 'unlocks Delete|three-dot action menus share'`. The baseline at `1d12b91` showed Delete before a report on desktop Chrome and emulated iPhone 13. The patched browser suite covers Home, Flicks and KNKT with mocked APIs, including exact-item permissions and reload persistence. Component coverage includes replies, failed and repeated reports, account switches, and already-deleted count recovery. Synthetic captures are under ignored `test-results/comment-moderation-1078-before` and `test-results/comment-moderation-1078`. Authenticated staging writes remain unverified.

On Node 22.22.2, 503 unit tests and eight focused browser checks passed. The production build, lint, diff check and independent review also passed. Lint and the production build retain their existing warnings.

### Back to Feed control

Home post detail uses the same gradient-outline style as KNKT’s **Back to Threads** button. **Back to Feed** links to `/home` and uses an inset keyboard focus ring so the Home scroll panel does not clip it. The focused notification and KNKT browser checks cover navigation and appearance on Chrome desktop and emulated iPhone 13. Synthetic captures are under ignored `test-results/back-to-feed-before` and `test-results/back-to-feed-after`.

### Home post reporting (#1312)

On Home, **Report** appears in the top-right three-dot menu for another member’s post. The action row contains **Like**, **Comments**, and **Share**. The Playwright check named `Home reports another member’s post from the three-dot menu` covers dismissal by clicking outside, submission through the mocked report endpoint, and the owner's **Delete Post** menu. Chrome desktop and emulated iPhone 13 reproduced the extra action before the fix and passed after it. Synthetic screenshots are under ignored `test-results/1312-before` and `test-results/1312-after`.

### Search post reporting (#1435)

Search post cards in **All** and **Posts** use the same three-dot menu as Home. The bottom row contains **Like**, **Comments**, and **Share**. The Playwright check tagged `#1435` verifies the action row, opens **Report**, submits through the mocked endpoint, and checks the owner’s **Delete Post** menu. The extra action was reproduced at `f01ce30`. Synthetic captures are under ignored `test-results/1435-local` and `test-results/1435-after`.

### Media visibility, report validation and comment counts (#1434, #1439, #1438)

Media search uses the signed-in viewer’s results. For a Personal image, check that an unconnected viewer receives an empty Media result and an unavailable post detail. With an accepted Personal connection, the same viewer should receive the image and open the post. The backend routes passed both cases against disposable local MongoDB at revision `190a7f0`. The Search component regression checks that a connection change clears the cached thumbnail while results reload.

In Search, open another member’s post menu and choose **Report**. **Post** stays disabled until a reason is selected. **Other** requires an explanation containing more than whitespace. Submitting sends the trimmed explanation once. In post detail, one comment displays **1 Comment** and one reply displays **View 1 Reply**. Opening the latter shows the reply.

Run `npm run test:e2e -- --grep 'Search reports another member|a post with one comment'` for both browser profiles. The before and after runs use synthetic API responses. Local captures for frontend base `29acb69` are under `test-results/1438-1439-before` and `test-results/1438-1439-after`.

### KNKTFund layout and scrolling (#1313)

KNKTFund scrolls below the shared header and adapts to the available width. The Playwright check named `KNKTFund fits the viewport and scrolls to the last paragraph` uses the local route with mocked authentication. It verifies mouse-wheel scrolling at 1440 × 600, touch scrolling at 390 × 700, keyboard Home and End, and horizontal fit down to 320 px. The last paragraph was clipped before the fix and fully visible after scrolling on both profiles. Synthetic screenshots are under ignored `test-results/1313-before` and `test-results/1313-after`.

### Home unread Messages badge (#1320)

The shared header reads the signed-in account’s unread conversation count from `GET /api/v1/user/chat/count`. Inbox events refresh the badge without loading the room list on Home. Chat refreshes the same count after a confirmed read. For local two-account verification, point `VITE_SOCKET_URL` at the same backend as `DEV_API_PROXY_TARGET`, for example `http://localhost:8080` with the local API.

Aman and Abhay sent test messages in both directions on localhost. Abhay’s Home badge was absent before the fix, showed one after refresh with the fix, and cleared after opening Aman’s unread message. The unit test simulates inbox events, and the desktop and emulated iPhone Playwright tests cover refresh and a cleared inbox with mocked APIs. Synthetic captures are under ignored `test-results/1320-after`.

### Unsave Flicks (#1324)

Flicks and Profile → Media → Saved Flicks send the desired bookmark state through `POST /api/v1/user/post/saved`. Both screens share the saved list cache. A confirmed removal takes the Flick out of the list and clears the bookmark in the feed. Release the backend support for `isSaved: false` before the web control.

Desktop Chrome and emulated iPhone 13 verified feed and Profile unsave, re-saving, and persistence across reloads against a local Sails API with disposable MongoDB data. The mocked regression also covers a failed Profile unsave. Before and after browser captures are under ignored `test-results/1324-before-real` and `test-results/1324-after-real`.

Profile → Saved Flicks places the Unsave bookmark on each tile. The desktop and mobile Playwright checks cover the feathered light effect on a white poster, the 44 × 44 px tap target, and unsave from the tile. Captures are under ignored `test-results/1324-bookmark-light`.

### Flick captions in Media search (#1325)

Search → Media opts into Flick caption results via `includeFlicks=true`. The result uses a video preview when there is no thumbnail and opens the existing post detail player. Release backend support for the flag before the web change.

The local Sails API regression reproduces the legacy result and checks eligible Flicks, blocked and unrelated viewers, deleted posts and authors, and pagination. Desktop Chrome and an emulated iPhone both found `flicks test 5` and opened the video against a disposable local dataset. Before and after screenshots are in ignored `test-results/1325-before-real` and `test-results/1325-after-real`.

### Text-only posts in Search (#1328)

Search → All and Search → Posts opt into text-only caption matches through `includeTextPosts=true`. The All tab uses a separate cached Media result set so text-only Posts cannot displace matching media from the preview. Release backend support for the flag before the web change.

The local Sails tests cover full and partial captions, audience permissions, blocked viewers, deleted posts, and pagination. Desktop Chrome and emulated iPhone tested `QA Dec 16` and `text-only regression` on both tabs against a disposable local dataset. Before and after screenshots are under ignored `test-results/1328-before-real` and `test-results/1328-after-real`.

### Clear search and refresh (#1326)

Clear Search removes `q` from the current URL and keeps the selected category. The browser checks cover `Aman` in People and `flicks test 5` in Media on desktop Chrome and an emulated iPhone. They verify that focus returns to the empty field, the cleared search makes no replacement request, reload keeps the field empty, and Back skips the removed search URL. Captures are under ignored `test-results/1326-before` and `test-results/1326-after`.

### Outgoing requests in Connections (2026-12-09)

The signed-in user's Connections list displays a disabled **Requested** action for rows with `isRequested: true` from `GET /api/v1/user/profile/connections`. The list checks again on window focus and every 15 seconds while a reported request is pending and the page is visible. A declined request restores the relevant Add action. An accepted request leaves an Add action only when a connection type is still available. Older responses without `isRequested` retain the current-session send feedback.

Run `npm test -- src/pages/connections/Connections.test.jsx src/pages/home/Composer.test.jsx` and `npm run test:e2e -- tests/e2e/integration.spec.js --grep 'connections persist requests|connection requests accept'`. Desktop Chrome and emulated iPhone 13 use synthetic accounts and mocked request transitions. The baseline at `96212ae` and the updated working tree captures are in `test-results/connections-is-requested-before-96212ae` and `test-results/connections-is-requested-after`.

### Home and Connections load failures (2026-12-09)

Home feed and Flicks preview reads retry once after a failure. Home and Connections omit the inline retry cards, retain any loaded rows, and expose list failures to assistive technology. Returning to the tab refreshes Connections and lets a failed Home feed recover, including after a pagination failure. Shared post links and the connection management menu retain their own retry controls.

The mocked outage and recovery check passed in desktop Chrome and emulated iPhone 13. Before captures use `96212ae`. After captures are in the ignored `test-results/home-connections-retry-after` directory, with the baseline in `test-results/home-connections-retry-before-96212ae`.

### Connections background refresh and menu recovery (2026-12-09)

Connections keeps loaded rows in place during focus and request-status refreshes. Shimmer still appears on the initial load and when scrolling loads a new page. If connection options fail to load, the menu closes, restores trigger focus, and shows a toast. Reopening fetches the relationship again.

Run `npm run test:e2e -- tests/e2e/loading.spec.js --grep 'keeps rows steady on refresh|shimmer replaces initial and pagination'`. The mocked desktop Chrome and emulated iPhone 13 screenshots are under ignored `test-results/connections-refresh-menu-before-8507880` and `test-results/connections-refresh-menu-after`.

The cross opens an anchored dropdown with a spinner and **Loading connection…** while the profile request loads. Repeat clicks or taps leave the pending request active. Escape and interaction outside the dropdown dismiss it. When the response arrives, the available connection options replace the loading row in the same position. Failed or incomplete responses dismiss the dropdown and show a toast so the user can reopen it.

Run `npm run test:e2e -- tests/e2e/loading.spec.js --grep 'opens the cross menu|keeps rows steady on refresh'`. The browser checks hold the profile response and exercise repeat clicks or taps, loading, opening, closing, and retry after a failure with synthetic data. Captures are under ignored `test-results/connections-dropdown-before-64ea8e6` and `test-results/connections-dropdown-after`.

## Private post images (PMS #1447)

The web app requests private post images with its current session and releases the browser object URL on logout, account change or unmount. The rendering path supports private images even while the opt-in upload flag `VITE_PRIVATE_POST_IMAGES` is unset. Existing published URLs still use their current rendering path. Enable private web image uploads only after storage and compatible readers are ready. The backend README owns the bucket, legacy-object revocation and rollout procedure.

Run `npm test -- src/components/common/PostImage.test.jsx` and `npm run test:e2e -- tests/e2e/private-post-image.spec.js`. Browser coverage uses synthetic data on desktop and mobile to check rendering and logout. Backend integration covers current audience authorization with private storage mocked.

Local verification on `codex/bug-fixes-2026-12-24` passed 521 frontend unit tests, the production build, two Chrome viewport checks, and 16 backend integration tests using a disposable MongoDB replica set and mocked image storage. Browser captures are under ignored `test-results/private-post-image-*`. Legacy storage access and the dev rollout were outside these local checks.

## Messages drafts (PMS #1437)

Unsent text is kept in memory per conversation while Messages is open. Switching conversations or returning to the conversation list preserves each draft. Sending clears the active draft and the existing unconfirmed-send recovery still applies. The inbox resets when the account changes or the Messages page unmounts.

Run `npm test -- src/pages/chat/Chat.test.jsx` for draft isolation, confirmed send, and account switching with a mocked socket. Run `npm run test:e2e -- tests/e2e/chat-drafts.spec.js` for desktop chat switches and mobile Back to conversations using synthetic inbox data.

The browser regression reproduced the empty composer on desktop and mobile at `ffd1f33`. Before and after captures use mocked inbox data and are under ignored `test-results/1437-before` and `test-results/1437-after`.

## Edit Profile photo (PMS #1436)

The avatar and cover pencil controls on My Profile and Edit Profile open a file picker for JPG, PNG, or WebP. Selecting a file opens a preview dialog. The **Update** button shows **Updating…** while saving, and the confirmed image appears without reloading. **Cancel** discards the preview. Retrying a failed profile write reuses a completed upload.

Edit Profile keeps the current section and its draft when either image changes. The image dialog saves the avatar via `PUT /api/v1/user/profile` with only `image`, or the cover via `POST /api/v1/user/update-banner-image` with only `banner_image`. Section **Save** submits details independently.

Run `npm test -- src/pages/settings/components/EditProfileContent.test.jsx` for retry and draft preservation. Run `npm run test:e2e -- tests/e2e/profile-photo.spec.js` for desktop and mobile add, replace, cancel, progress, and refresh checks using synthetic API and storage fixtures. The Edit Profile regression was reproduced at `51cc95a`. Captures are under ignored `test-results/1436-edit-photo-before` and `test-results/1436-edit-photo-after`.

The banner switches to the selected file as soon as the cover API confirms the save. The browser replaces that preview with the stored image once it loads. The Playwright cover checks hold the image download open on both profile pages and verify that the selected file is already visible. The delay was reproduced at `6812822`. Captures are under ignored `test-results/1436-cover-delay-before` and `test-results/1436-cover-delay-after`.

## Forgot Password email validation (PMS #1448)

A blank or malformed email shows an error below the email field before the browser requests a code. A valid email is trimmed and lowercased before submission. The API response for no verified account shows **No account found for this email.** Other send failures show the generic retry message. A successful request opens the code-entry page.

Run `npm run test:e2e -- tests/e2e/integration.spec.js -g '#1448'` for desktop and mobile checks with a mocked OTP endpoint. The check verifies zero requests for invalid input, a safe message for a rejected request, and navigation after a successful retry. The original diagnostic was reproduced with the local backend at frontend revision `10b8aaf`. Synthetic browser captures are under ignored `test-results/1448-local` and `test-results/1448-after`.

Run the browser check matching `Forgot Password distinguishes` for the account-not-found and delivery-error responses. Chrome captures are under ignored `test-results/forgot-password-account-before` and `test-results/forgot-password-account-after`.

## Blank comments (PMS #1441)

The shared comments composer disables **Send** for an empty or whitespace-only draft and enables it once the draft has text. The Playwright check tagged `#1441` uses an owned synthetic post and a mocked comment endpoint to verify both disabled states, successful submission of trimmed text, and the return to a disabled button after the input clears. The enabled blank button was reproduced at `6c45f6b`. Synthetic captures are under ignored `test-results/2026-12-28-three-bugs` and `test-results/1441-after`.

## Other profile post availability (PMS #1445)

When another profile reports a positive post count and the current post list is empty, **All** and **Posts** show **No posts available to you**. The displayed count still comes from the profile endpoint. The browser check tagged `#1445` verifies the message, the Media empty state, a visible post after an accepted Personal connection, and the zero-count empty state with synthetic API data. The mismatch was reproduced at `a6fab16`. Synthetic captures are under ignored `test-results/1445-after`.

## KNKT question text (PMS #1442)

The **Send question** button requires a Unicode letter or number. The question dialog uses the same rule when posting, so punctuation can accompany Hindi, English, or other text. The Playwright check tagged `#1442` verifies blank and punctuation-only drafts, keyboard submission, and Hindi and English questions on desktop and mobile. The modal unit test covers editing a valid draft back to punctuation. The original enabled state was reproduced at `93a969c`. Synthetic captures are under ignored `test-results/1442-after`.

## Connection request audience descriptions (PMS #1440)

The acceptance choices in Connection Requests, Notifications, and the profile connection manager describe which of each other’s posts the connection lets users see. Single-audience requests in the header panels still offer only the requested choice. The current acceptance status values and post visibility rules still apply.

Run `npm run test:e2e -- tests/e2e/integration.spec.js --grep '#1440|notification panel groups|three-dot action menus share'` for local desktop Chrome and mobile emulation with synthetic requests. The checks cover visible descriptions, keyboard focus, and the submitted Both status. Run `npm test -- src/components/modals/ConnectionManager.test.jsx src/layouts/NotificationsPanel.test.jsx` for the profile and notification cases. Synthetic captures show the labels-only menu at `cf5ba9d` under ignored `test-results/1440-before` and the updated menus under `test-results/1440-after`.

## Sign Up required field validation (PMS #1472)

Submitting an empty registration shows an inline error for each missing required field and for unchecked Terms and conditions. Each error is associated with its input for assistive technology. Correcting an input clears its error. The regular registration form still requires passwords, and social registration keeps its passwordless flow.

Run `npm run test:e2e -- tests/e2e/integration.spec.js --grep '#1472'` in local Chrome with synthetic APIs. It covers the empty form, the terms-only failure, and the valid transition to verification on desktop and mobile. Run `npm test -- src/pages/signup/AuthFlow.test.jsx` for the existing authentication paths. Chrome screenshots are under ignored `test-results/1472-before` for the Dev baseline (`a71a6a1`) and `test-results/1472-after` for the local fix.

The Sign Up username check completes silently when the username is available. The duplicate-user response shows an error toast and an inline username error. A failed availability check shows an inline retry message. Run `npm run test:e2e -- tests/e2e/integration.spec.js --grep 'username toast'` for the two availability outcomes with synthetic API responses. The auth unit suite covers ignoring an outdated duplicate response. Chrome screenshots are under ignored `test-results/1472-username-before` and `test-results/1472-username-after`.

## Onboarding Work Experience required fields

Submitting an incomplete work experience displays **Job title is required.** and **Company name is required.** under the missing inputs. The messages clear individually as the user edits the fields. Invalid inputs use the same red border and focus ring as Sign Up. **Skip for now** still opens Education.

Run `npm run test:e2e -- tests/e2e/integration.spec.js --grep 'skip Work Experience|onboarding work education location'` for local Chrome with synthetic APIs. It covers the required-field messages, clearing an error, saving a valid experience, and skipping. Chrome captures are under ignored `test-results/work-experience-required-before` and `test-results/work-experience-required-after`. The browser check tagged by `invalid field highlight` compares both pages, with captures under `test-results/work-experience-matched-highlight`.

Work Experience saves with just a job title and company name. The onboarding request omits empty optional fields so Waterline can apply the model defaults. The backend model was verified with an in-memory adapter to reject empty location IDs and a null start date, and to accept the minimal entry. Run `npm run test:e2e -- tests/e2e/integration.spec.js --grep 'only job title|onboarding work education location'` to check Continue and the preserved location IDs on desktop and mobile Chrome with synthetic APIs. Captures are under ignored `test-results/work-minimal-save-before` and `test-results/work-minimal-save-after`.

## Onboarding Education required fields

**Save Education** shows an inline message for a missing School / Institution Name or Degree / Program. Their red borders and focus rings match Sign Up and Work Experience. Optional location IDs are omitted when blank. The Education model accepts the minimal payload and rejects empty location IDs, as verified with an in-memory Waterline adapter.

Run `npm run test:e2e -- tests/e2e/integration.spec.js --grep 'Education explains|onboarding work education location'` for the required messages, highlight styles, saving with only the required fields, and keeping selected location IDs and years. Local Chrome uses synthetic APIs. Captures are under ignored `test-results/education-required-before` and `test-results/education-required-after`.

## Onboarding Location required fields

**Save Location** shows an inline error for each missing Country, State, or City. The dropdowns use the same red border and keyboard focus ring as the earlier onboarding forms. Making a valid selection clears its error. Changing a parent selection makes its cleared dependent dropdowns show their errors again after validation has been attempted.

Run `npm run test:e2e -- tests/e2e/integration.spec.js --grep 'Location explains|onboarding work education location|signup /location'` for desktop and mobile Chrome with synthetic APIs. It checks the three errors and their styling, valid selections, an optional-year save, and the existing dropdown loading flow. Captures are under ignored `test-results/location-required-before` and `test-results/location-required-after`.

## Onboarding Name Pronunciation validation

**Save Pronunciation** requires nonblank Phonetic Spelling and trims it before saving. A recording can accompany the spelling. **Skip for now** still opens Add Media without saving. The inline error uses the same red invalid-field styling as the other onboarding forms.

Run `npm run test:e2e -- tests/e2e/integration.spec.js --grep 'requires phonetic spelling'` for empty, whitespace-only, and valid input in local Chrome with synthetic APIs. Run `npm test -- src/pages/onboarding/Pronunciation.test.jsx` for recording, retry, and skip behavior. Screenshots are under ignored `test-results/pronunciation-required-before` and `test-results/pronunciation-required-after`.

## Onboarding progress indicator

The five profile onboarding pages show **Step 1 of 5** through **Step 5 of 5** for assistive technology and fill the visual bar from 20% to 100%. Location is step three, Name Pronunciation is step four, and Add Media is step five.

Run `npm run test:e2e -- tests/e2e/integration.spec.js --grep 'onboarding work education location'` to check each rendered progress width as Chrome navigates through the full onboarding flow. Screenshots are under ignored `test-results/onboarding-progress-before` and `test-results/onboarding-progress-after`.
