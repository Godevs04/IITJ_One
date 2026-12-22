# IITJ One — Project Handoff

For the next working session (same tooling: Claude Code in the desktop app). Snapshot taken **9 Dec 2026** on the branch below.
Run `git status` and `git log -5` first; anything here may have moved on.

> **IITJ One is live on the App Store and Google Play (since Sept 2026). Treat `apps/mobile` as production code.**

---

## 1. Where things stand (read this first)

| | |
|---|---|
| Branch | `feature/app-full-redesign` (tracks origin, clean, pushed) |
| Last commit | `541b3e9` feat(mobile): add Academic Calendar to Quick Links; disable PostHog in dev |
| Open PRs | **#34** `feature/app-full-redesign` → `feature/iitj-one-home-redesign` (redesign, Screens 01–15) · **#33** `feature/iitj-one-home-redesign` → `main` (release 1.0.4) · #32 Dependabot |
| Merge order | Merge **#33 into `main` first**, then retarget/merge **#34**. Both were MERGEABLE with green checks at last look. |
| App version | `1.0.4` (`apps/mobile/app.json`, `runtimeVersion.policy = appVersion`) — **not yet built or submitted to the stores** |
| Uncommitted work | none |

### What happened most recently
1. Blue Matcha redesign, Screens 01–15 (Home, Reminders, Mess Menu, QR, Quick Links, Bus Schedule, Map, Cab & Auto, Events/Clubs, Timetable, PHC) — committed on this branch. Spec: `docs/design-system/BLUE_MATCHA_DESIGN_SYSTEM.md`, `docs/design-system/SCREEN_SPECS.md` (has a per-screen status table).
2. Performance fixes on Home / Transportation / Map list (`bd65053`).
3. PostHog is **disabled in `__DEV__`** (`src/config/posthog.ts`) — it threw red "Error while flushing PostHog" screens when the dev phone had no network. Production analytics unchanged.
4. **Academic Calendar** card added as the 11th Quick Link (`src/services/homeServices.ts` → `/calendar`).
5. A Figma-based Home redesign ("IITJ 1" file, indigo palette) was built and then **reverted at the user's request — it was never committed**. Do not resurrect it unless asked. The user may share a new design later.
6. Presentation screenshots (17, phone size, live data) were captured to `../presentation-screenshots/` (outside the repo).

---

## 2. Architecture

npm-workspaces monorepo (`apps/*`, `packages/*`), Node **24.x** (`engines`), npm 11.

| Workspace | Role |
|---|---|
| `apps/api` (`@iitj1/api`) | Express 4 REST API + Socket.IO. MongoDB in production, in-memory fallback store with no DB. Public routes `/api/v1/...` (open CORS), admin routes `/api/v1/admin/...` (JWT + restricted CORS). |
| `apps/admin` (`@iitj1/admin`) | Next.js 15 admin panel (port 3000). Production: `https://admin.iitjone.in` (inferred from CORS config — confirm). |
| `apps/web` (`@iitj1/web`) | Public website, Next.js 15 (port 3002). Production `https://www.iitjone.in`. |
| `apps/mobile` (`@iitj1/mobile`) | Expo SDK **58** / React Native **0.88** / React 19.3, expo-router. |
| `packages/types` (`@iitj1/types`) | Shared zod schemas/types/helpers. **Rebuild after edits:** `npm run build -w @iitj1/types`. |

Production API: `https://api.iitjone.in/api/v1`.

Backend layering (keep to it): `admin route → service (apps/api/src/services/*) → store (store/index.ts) → Mongo | fallback`. Every write goes through `bumpVersion(...)`, which bumps `meta.versions` (mobile sync), writes the audit log and invalidates cache. AI Admin (`services/ai/*`, admin `/ai` page) is committed; see its design rules in §7. Actions: notices, mess prices, temporary mess updates, transport alerts, bus cancellation, holidays, academic-calendar events (add/move/rename/remove) and e-rickshaw fares. Read-only questions: mess prices, mess menu, buses, PHC doctors, calendar ("end sem" → Major, "mid sem" → Minor), e-rickshaw, notices, holidays, alerts. Production runs the built-in `rules` interpreter unless `AI_PROVIDER`/`AI_API_KEY` are set. Test it locally with `npm run dev:isolated -w @iitj1/api` (in-memory) and the admin pointed at it via `NEXT_PUBLIC_API_URL`.

Mobile data flow: `SyncEngine` pulls modules by version; a 404 = `not_found` (not a failure). "Sync failed — using cached data" appears only when global sync status is `failed` (usually: API URL unreachable from the device).

Mobile UI conventions:
- Design tokens in `src/theme/tokens.ts`; use `useThemeColors()` — avoid hard-coded colours (≈17 files still have some).
- Floating bottom pill nav is `src/components/BottomTabBar.tsx`, shared by all five tabs (Home, Map, Search, PHC, Transport).
- `react-native-svg` is installed (used for gradients/illustrations); there is no `expo-linear-gradient`.

---

## 3. Running it

```bash
npm install                                   # also builds @iitj1/types
npm run build -w @iitj1/types                 # after any packages/types change

npm run dev:api        # port 6002 — WARNING: apps/api/.env = PRODUCTION Mongo + real FCM
npm run dev:admin      # 3000
npm run dev:web        # 3002
cd apps/mobile && npx expo start --port 6001
```

`npm run dev:api` runs `scripts/set-lan-ip.js` first, which rewrites `.env` files with the current LAN IP and CORS origins.

**Safe local API (no production data):** `npm run dev:isolated -w @iitj1/api` (in-memory, port 6013; needs `ISOLATED_ADMIN_EMAIL` / `ISOLATED_ADMIN_PASSWORD` env). Prefer this for anything that writes.

### Phone over USB (user's Android phone often has no Wi‑Fi/data)
```bash
ADB=~/AppData/Local/Android/Sdk/platform-tools/adb.exe
$ADB reverse tcp:6001 tcp:6001     # Metro
$ADB reverse tcp:6002 tcp:6002     # API
cd apps/mobile && EXPO_PUBLIC_API_URL=http://localhost:6002/api/v1 NODE_OPTIONS=--max-old-space-size=8192 npx expo start --localhost --port 6001
$ADB shell am start -a android.intent.action.VIEW -d exp://localhost:6001 host.exp.exponent
```
If Expo Go hangs on the spinner: force-stop Expo Go and relaunch. If `adb` says no devices: replug / re-allow USB debugging.

### Phone over Wi‑Fi (QR)
`REACT_NATIVE_PACKAGER_HOSTNAME=<LAN IP> EXPO_PUBLIC_API_URL=http://<LAN IP>:6002/api/v1 npx expo start --lan --port 6001`, then QR for `exp://<LAN IP>:6001`. Phone must be on the same network.

### Web screenshots / browser preview (no device needed)
The Expo **web dev server runs out of memory** here (static SSR per request). Use a static export instead:
```bash
cd apps/mobile
EXPO_PUBLIC_API_URL=https://api.iitjone.in/api/v1 NODE_OPTIONS=--max-old-space-size=10240 CI=1 \
  npx expo export --platform web --output-dir <scratch>/web-export
```
- A **release** export refuses a non-HTTPS API URL → point it at production (public routes allow any origin, read-only).
- `--dev` exports fail in the browser ("Requiring unknown module").
- Serve with any static server that maps `/foo` → `foo.html`. Launch configs for this live in `C:\Users\sukes\Downloads\IITJ_One\.claude\launch.json` (`iitj-web-export`, `iitj-api`, `iitj-mobile-web`) — outside the repo.

---

## 4. Checks

| Check | Command | Last known |
|---|---|---|
| Mobile typecheck | `cd apps/mobile && npx tsc --noEmit` | pass |
| API typecheck | `npm run typecheck -w @iitj1/api` | pass (runs on push via husky) |
| DB-free API tests | `cd apps/api && node --import tsx --test --test-concurrency=1 src/tests/<file>.test.ts` | pass except below |
| Admin / web | `npx tsc --noEmit && npx next lint` in each | pass |
| Mobile lint | `npx expo lint` | **broken** — ESLint `ERR_PACKAGE_PATH_NOT_EXPORTED './config'` |

Tests must import `./helpers/isolatedEnv` **first** (blanks Mongo/Redis/FCM/AI keys). Suites that need a live server/DB are intentionally not run.

Verification builds of Next apps: use `NEXT_DIST_DIR=.next-verify` so running dev servers aren't clobbered, then `git checkout -- apps/admin/tsconfig.json apps/web/tsconfig.json apps/web/next-env.d.ts`.

---

## 5. Known bugs / open issues

- **11 date-dependent B2 bus-cancellation tests fail on Fridays/Saturdays** (they assume a weekday timetable). Fix the tests to pin the date.
- Mobile ESLint crash (above).
- Home bus widget (`TransportHomeWidget`) may ignore schedule exceptions → could show a cancelled trip as "next bus"; existing bus reminders are not cancelled when a trip is cancelled. Re-verify before relying on it.
- Reminders: notification scheduling and delete flow need a check on a real device.
- ~17 mobile files still hard-code colours instead of tokens.
- PHC tab roster can show "Duty schedule not available" when the scraped roster is stale; the Health Center screen shows the doctor list correctly.
- Production has **no Events or Clubs** data right now — those screens are empty.
- `apps/api/src/tests/setup.ts` is a stale Jest file (unused).

---

## 6. Next steps (in order)

1. **Merge PR #33 → `main`, then PR #34** (retarget to `main` after #33 merges).
2. **Deploy the API before shipping the app** (new endpoints/indexes the 1.0.4 app expects).
3. Build and submit **1.0.4** with EAS from the **Godevs (godevs) EAS account**: `npm run eas:android:production` / `eas:ios:production`. Needs the user's go-ahead.
4. Fix the date-dependent B2 tests; fix mobile ESLint.
5. Optional content from the user's email archive (see §8): FretBox steps for Veg Mess are already in the app (`/veg-mess-entry`); candidates are a monthly "mess selection window" reminder, PHC visiting-doctor schedule, counselling 24×7 contacts, winter-vacation hostel notice, exam/holiday dates.
6. If the user provides a new Home design (Figma), implement it — the Figma connector here can't read design files; ask for exported assets/screenshots.

---

## 7. Rules — do NOT

- **Production**: no deploys, store builds, seeding (`seed`, `mess-pricing:seed`), calendar re-imports, data writes or real push notifications without explicit user approval. `apps/api/.env` = production Mongo + real FCM. Running `dev:api` and writing from the app/admin **writes to production**.
- Commit/push only when the user asks. Commit messages end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; PR bodies end with
  `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- Never put credentials (test admin passwords in `.claude/launch.json`, `.env` values, FCM keys) into chat, commits or docs.
- AI Admin boundary: LLM output is untrusted and limited to `aiInterpretationSchema`; backend resolves entities, validates, previews; HIGH-risk actions need the Confirm button; confirm re-validates the `previewToken`; atomic claim + revision guard in `transitionAiCommand` stay; no second audit system; never expose `AI_API_KEY` to clients.
- Bus cancellation: keep `mode` default `replace` and exact (bus + time + direction) matching.
- Don't wire the schedule-exception "Send push / Create notice" checkboxes without product approval.
- Run `npm run build -w @iitj1/types` after any `packages/types` change.

---

## 8. Reference material outside the repo

- `E:\email\` — Google Takeout mbox (10,891 emails; only the first 500 were extracted to `data/markdown`). **Its generated summaries (`iitj_one_campus_data.json`, `iitj_one_latest_news.*`) contain errors** — e.g. wrong ID-card contact (real: Raghuveer Singh Bhati, `idcard@iitj.ac.in`, 0291‑2801594), a bus timetable that doesn't match the official PDF, and phone numbers that appear in no email. Verify against the raw `.eml`/markdown before using anything.
- Official bus timetable: Office order `IITJ/Transport/2026-27/01` (from 3 Nov 2026), `Bus_Schedule.pdf` in the email archive — the app's schedule already matches it.
- Academic calendar PDF: `iitj.ac.in/PageImages/Gallery/06-2026/Academic-Calendar-AY-2026-27-639178076336417495.pdf` (207 events already imported to production).
- Figma: "IITJ 1" file `TMty0I9SDthfQlsW5xUiGs` (needs the user's sign-in).
- `../presentation-screenshots/` — 17 phone-size screenshots for the presentation.
