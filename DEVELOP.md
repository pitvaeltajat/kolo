# Developing Kolo's web side — an ELI5 guide

This walks you from "nothing installed" to "dev server running" and explains how
the website is put together, in plain words. If you just want the tour of the
folders, skip to [The parts](#3-the-parts-what-lives-where).

Kolo is the little website at `kolo.pitva.fi`. It does two jobs:

1. **Opens the clubhouse front door.** A member taps a button on their phone
   and the Yale lock opens.
2. **Runs the electric heating.** It reads the troop's Google Calendar and keeps
   the radiators at the right temperature.

The website is only the **brain**. The muscles live on site: an ESP32 chip
drives the door lock over Bluetooth, and a Shelly relay + the radiators' own
thermostats run the heating.

---

## 1. The 30-second version

- Someone signs in with their Google (PitVa) account.
- The website checks they are in the right **Google Group**. That group is the
  whole permission system — no user list is stored anywhere.
- Press **"Avaa"** (open) and the website writes a small **signed** note into an
  MQTT message board. The on-site ESP32 reads it, unlocks the lock, and writes
  a signed reply back. The website waits for that reply and writes it in the log.
- It also stores the latest door/heating state in a database, and shows it on
  the page.

That's it. Everything below is the detail behind those four sentences.

---

## 2. The big picture

```mermaid
flowchart LR
    P["member's phone"] -->|"HTTPS"| W["kolo.pitva.fi<br/>(this website)"]
    W -->|"Google sign-in + group check"| G["Google Workspace"]
    W -->|"signed command"| M["MQTT broker<br/>(untrusted, just relays)"]
    M -->|"signed command"| E["ESP32 door box"]
    E -->|"Bluetooth"| L["Yale lock"]
    E -->|"signed report"| W
    M -->|"signed setpoint"| S["Shelly Pro 3 + radiator thermostats"]
```

Two ideas make this whole thing click:

- **The website is the receptionist.** It decides *who is allowed* and *what
  should happen*, and keeps the paperwork (the log).
- **The devices are the workers.** They can do exactly one thing each (open a
  lock, switch a relay) and they don't know who anyone is.

They talk through an **MQTT broker**, which is like a public noticeboard: it
just pins messages up for anyone listening. It is treated as *untrusted* —
anyone could read it, and someone nasty could try to pin a fake message. That's
why **every message has a wax seal** (a signature) so a fake one is ignored.

---

## 3. The parts: what lives where

```
app/            The pages and API "endpoints" (Next.js App Router)
  page.tsx        the home page: door + heating cards
  login/          the sign-in page
  admin/          the key (NFC tag) management page
  api/            the server endpoints the browser and the devices call
components/     The clicky bits of the UI (client React components)
lib/            The brains: signing, MQTT, heating maths, Google helpers
prisma/         The database schema and its history of changes (migrations)
types/          A couple of TypeScript type declarations
```

A little more on each:

- **`app/` — the pages.** Each folder under `app/` is a URL. `app/page.tsx`
  is `/`, `app/login/page.tsx` is `/login`, and `app/api/.../route.ts` are the
  JSON endpoints. Next.js runs the `page.tsx` files on the *server* first
  (so it can check who you are before showing anything).
- **`app/api/` — the endpoints.** This is where the browser sends its button
  presses, and also where the on-site devices POST their reports. Every file
  here exports a function named after the HTTP method (`GET`, `POST`, ...).
- **`components/` — the UI.** These are `'use client'` React components. They
  run in the browser, fetch data with **SWR** (a tiny "fetch and keep it fresh"
  helper), and show buttons/cards.
- **`lib/` — the brains.** Pure logic and helpers, imported by both pages and
  endpoints: `sign.ts` (signing), `mqtt.ts` (talking to devices), `heating.ts`
  (the heating maths), `authz.ts` (who is allowed), Google helpers, etc.
- **`prisma/` — the database.** `schema.prisma` describes the tables;
  `migrations/` is the ordered history of every change ever made to them.

---

## 4. Getting it running, step by step

### Step 0 — what you need

- **Node.js 26** (the version pinned in `package.json` → `"engines"`, used by
  CI and Vercel). If you use `nvm`: `nvm install 26 && nvm use 26`.
- **Docker** (for a throwaway local database). Optional if you already have a
  Postgres somewhere.
- **pnpm** — the package manager. Node ships Corepack, so just run
  `corepack enable` once and it will use the exact version pinned in
  `package.json` → `"packageManager"` (no global install needed).

### Step 1 — get the code and install

```bash
git clone git@github.com:pitvaeltajat/kolo.git
cd kolo
pnpm install
```

`pnpm install` also runs `prisma generate` (it builds the typed database client).

### Step 2 — make your own settings file

```bash
cp .env.example .env
```

Use `.env` (not `.env.local`): both Next.js and the **Prisma CLI** read it, and
Prisma only reads `.env`. It's git-ignored, so you can't accidentally commit
secrets. See [section 5](#5-the-environment-variables) for what to fill in.
For a quick local start you only *must* set `NEXTAUTH_SECRET` (any long random
string) — everything else has a fallback.

```bash
# make a random secret:
openssl rand -base64 32
# paste it as:  NEXTAUTH_SECRET=<that value>
```

### Step 3 — start the database

```bash
docker compose up -d
```

This starts a throwaway Postgres that matches the `DATABASE_URL` already in
`.env.example` (`postgresql://kolo:kolo@localhost:5432/kolo`). Run it in the
background; stop it later with `docker compose down`.

### Step 4 — create the tables

```bash
pnpm exec prisma migrate dev
```

This applies the migrations in `prisma/migrations/` so the database matches the
schema. (Handy extra: `pnpm exec prisma studio` opens a little database browser.)

### Step 5 — run the dev server

```bash
ENABLE_DEV_LOGIN=true pnpm run dev
```

Open <http://localhost:3000>. The `ENABLE_DEV_LOGIN=true` bit turns on a
password-free sign-in box on the login page so you don't need real Google
credentials while developing (see below).

### Step 6 — sign in

On the login page:
- With the env above, type **any email** into the "Kehityskirjautuminen" box and
  sign in. That's the dev login. It also **skips the production gates**
  (Workspace domain, Google Group, admin allowlist), so a made-up address like
  `me@example.com` works and counts as admin — see the `DEV_LOGIN` note in
  `lib/config.ts`.
- Without it, you'd use **"Kirjaudu Google-tilillä"**, which needs real Google
  OAuth credentials.

You should now see the door and heating cards.

### What works without any devices

With `MQTT_URL` unset, pressing **Open** does **not** pretend to succeed — the
API returns a clear *"transport not configured"* error. That's on purpose:
nothing in Kolo ever fakes a successful unlock. You'll need a broker and the
on-site hardware to see a real door/heating change.

---

## 5. The environment variables

`.env.example` is the full list, with comments. The ones that matter:

| Variable | Needed for | Local dev |
|---|---|---|
| `NEXTAUTH_SECRET` | signing your login cookie | **required** — any random string |
| `DATABASE_URL` | the database | set by `docker compose` |
| `ENABLE_DEV_LOGIN` | password-free sign-in | `true` (local only!) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | real Google sign-in | skip with dev login |
| `GOOGLE_WORKSPACE_DOMAIN` | only allow `@pitva.fi` | skip locally |
| `ACCESS_GROUP` | the Google Group that grants access | skip (unset = any signed-in user) |
| `ADMIN_EMAILS` | who may manage tags | skip (empty = everyone may) |
| `GOOGLE_WORKSPACE_SA_KEY`, `GOOGLE_DIRECTORY_SUBJECT` | reading the group/calendar/sheets via a service account | skip locally |
| `MQTT_URL` / `MQTT_USERNAME` / `MQTT_PASSWORD` | talking to devices | skip (commands just error) |
| `DEVICE_HMAC_KEY` | signing device messages | skip unless testing signing |
| `CRON_SECRET` | protecting the cron endpoints | skip |
| `RESEND_API_KEY` / `NOTIFY_*` | alert emails | skip (it logs instead) |

Two rules to remember:

- **Unset ≠ insecure.** When a gate isn't configured, the code picks the
  *safe-for-local* behaviour but the comments say exactly when you must set it
  in production (e.g. `ACCESS_GROUP`).
- **Secrets never go in git.** Real values live in the deployment environment
  or a private operator runbook — see `DEPLOY.md`.

---

## 6. How a request flows (three little stories)

### Story A — a member opens the door

1. The phone `POST`s to `/api/unlock` (`app/api/unlock/route.ts`).
2. `requireAccess()` (`lib/authz.ts`) checks: signed in? right domain? in the
   access group? If not, it returns `401`/`403` and we stop here.
3. `operateDoor()` (`lib/door.ts`) asks `command()` (`lib/mqtt.ts`) to send the
   command. `command()` **signs** the message (`lib/sign.ts`), subscribes to the
   device's reply topic, and publishes to `kolo/door/cmd`.
4. The ESP32 unlocks the lock and publishes **`kolo/door/ack`**, signed.
5. `command()` verifies the reply's signature and that it's the reply to *this*
   command (matching nonce), then returns success/failure.
6. Either way, `recordDoorEvent()` (`lib/doorlog.ts`) writes a row in the
   `DoorEvent` table and best-effort mirrors it to a Google Sheet.
7. The phone shows "Ovi auki" or an error.

### Story B — a member boosts the heating

1. The phone `POST`s to `/api/heating/boost`.
2. `requireAccess()` checks the member; `startHeatingBoost()`
   (`lib/heatingControl.ts`) sets a 3-hour override in the `HeatingState` row.
3. `refreshHeating()` recomputes the setpoint and **publishes** the current
   setpoint + the next 7 days of comfort periods to the heating devices (signed,
   fire-and-forget — no reply needed).
4. The radiators/Shelly keep heating to that setpoint, and even if the internet
   drops they keep the last schedule they were given.

### Story C — a device reports in

1. The device `POST`s a **signed** report to `/api/state` (or `/api/log`).
2. `readInbound()` (`lib/inbound.ts`) verifies the signature, checks the
   timestamp is fresh (±30 s), confirms the device name matches, and spends its
   **nonce** so the same message can't be replayed (`lib/nonce.ts`).
3. `/api/state` upserts the latest state into the `Device` table (and appends a
   `HeatingReading` for temperatures). `/api/log` writes a `DoorEvent`.
4. The page's `SWR` polling picks the new state up on the next refresh and the
   card updates.

---

## 7. The security model, in plain words

The broker is a public noticeboard, so we never trust a message just because it
arrived.

- **Wax seal (HMAC-SHA256).** Every message is a little envelope
  `{ payload, sig }`. `sig` is a fingerprint made from the message **and a
  secret key shared only with that device**. Change one character of the message
  and the fingerprint no longer matches — so fakes are thrown away.
  (`lib/sign.ts`)
- **A wax seal also proves *who*.** Because each device can have its own key
  (`DEVICE_HMAC_KEY_<ID>`), a message signed with the door's key can't be
  replayed as a heating command.
- **A clock window.** A signed message older than ±30 s is rejected, so an old
  capture isn't useful later.
- **A one-time ticket (nonce).** Every message carries a random nonce; the
  database remembers which ones it has seen and rejects a second use. Even a
  message captured *and* re-sent within the 30 s window fails. (`SeenNonce`
  table, `lib/nonce.ts`)

Login is separate and simpler: **Google sign-in + Google Group membership**.
No user table, no passwords in Kolo. Removing someone from the group removes
their access everywhere (and their NFC tags drop off the next allowlist push).

---

## 8. The database, in plain words

Defined in `prisma/schema.prisma`. Six small tables:

| Table | What it holds |
|---|---|
| `Tag` | an NFC fob enrolled to a person (UID → email) |
| `DoorEvent` | the audit trail: who opened/locked, when, how, and the result |
| `Device` | the **latest** state each device reported (`door`, heaters, …) |
| `HeatingReading` | a small time-series of temperatures, for the little chart |
| `HeatingState` | the **one** row of heating settings (setpoints, boost timer) |
| `SeenNonce` | one-time tickets already spent, to block replays |

There is deliberately **no users/sessions table** — identity comes from the
Google cookie, and permissions from the group.

Changing the schema? Edit `schema.prisma`, then `pnpm exec prisma migrate dev` to
create a new migration file. That file gets committed and is the source of truth.

---

## 9. The robots (scheduled jobs)

Vercel runs a few URLs on a timer (`vercel.json`):

| Path | When | What |
|---|---|---|
| `/api/cron/heating` | daily 03:00 | read the calendar, recompute the heating plan, push it |
| `/api/cron/allowlist` | daily 03:30 | re-push the tag allowlist (so group removals take effect) |
| `/api/cron/heartbeat` | daily 04:00 | email the admins if a device has gone quiet > 30 min |

They're protected by `CRON_SECRET` (`lib/cron.ts`): Vercel sends
`Authorization: Bearer <secret>`, and if the secret isn't set the endpoints are
**closed**, not open.

---

## 10. Checks before you push

CI (`.github/workflows/ci.yml`) runs these on every push:

```bash
pnpm run lint        # eslint
pnpm run type-check  # tsc --noEmit
pnpm test            # vitest — the pure logic (signing, heating maths)
```

Run them locally too. There's also `pnpm run test:devices` for the Shelly
scripts under `devices/`.

---

## 11. Troubleshooting

- **"Port 3000 is in use" / "Another next dev server is already running."**
  You already have a dev server. Use it, or stop it
  (`pkill -f "next dev"`) and start again.
- **`[auth][error] MissingSecret`** — `NEXTAUTH_SECRET` is empty in
  `.env`. Set it (Step 2).
- **Dev login "works" but you're sent straight back to the login page** —
  `AUTH_COOKIE_DOMAIN` is set in `.env`. That scopes the session cookie
  to another domain (`__Secure-…`), which localhost rejects, so you never stay
  signed in. Leave it **unset** locally — it's production-only, for the shared
  cross-app cookie.
- **APIs return `500` with "Can't reach database server"** — the Postgres
  container isn't reachable. Run `docker compose up -d` and, if it was already
  running, `docker compose up -d --force-recreate db` (Docker Desktop sometimes
  fails to publish the port on the first run).
- **Prisma CLI says `Environment variable not found: DATABASE_URL`** — Prisma
  only reads `.env`, not `.env.local`. Keep your settings in `.env` (Step 2).
- **Hydration / "script tag" errors in the browser console** — usually a
  client component rendering something the server can't (a theme, a clock, a
  random number). Render it only after `useEffect` mount.
- **`pnpm run lint` / `type-check` complains about weird `.ts` files under
  `devices/esp32-c3/...`** — those are ESP-IDF build artifacts, not TypeScript.
  They're already excluded in `tsconfig.json` and `eslint.config.mjs`; if you
  add a new build folder, add it there.
- **Press Open and get "transport not configured"** — `MQTT_URL` is unset. That
  is expected locally.
- **Google sign-in fails locally** — use `ENABLE_DEV_LOGIN=true` instead of
  setting up real OAuth.

---

## 12. Where to read more

- [`README.md`](README.md) — the short overview and the route list.
- [`DEPLOY.md`](DEPLOY.md) — how it's deployed and where the secrets live.
- [`devices/README.md`](devices/README.md) — the signing contract and the
  MQTT topics/endpoints, from the devices' side.
- [`suunnitelmat/PLAN.md`](suunnitelmat/PLAN.md) — the door design.
- [`suunnitelmat/HEATING.md`](suunnitelmat/HEATING.md) — the heating design.
- [`suunnitelmat/FIRMWARE.md`](suunnitelmat/FIRMWARE.md) — the ESP32 firmware.
