# Kolo

[![ci](https://github.com/pitvaeltajat/kolo/actions/workflows/ci.yml/badge.svg)](https://github.com/pitvaeltajat/kolo/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Door access and heating control for the clubhouse ("kolo") of
[Pitkäjärven Vaeltajat](https://pitkajarvenvaeltajat.fi), a Finnish scout troop.

The front door has a Yale Doorman L3 smart lock. It holds at most 30 PIN codes,
and the troop has around 50 members who need to get in. Kolo replaces the PIN
codes: an ESP32 next to the door talks to the lock directly over Bluetooth, and
anyone in the troop's Google Workspace group can open the door from their phone.
Giving or taking away access is a group membership change. Nothing is stored on
the lock itself.

This repository holds the web app (`kolo.pitva.fi`, on Vercel), the ESP32
firmware (moving from the ESP32-C3 to the **ESP32-C6** for OTA + concurrent
BLE/MQTT/HTTP; see [FIRMWARE.md](suunnitelmat/FIRMWARE.md)) and the design notes.
The web app is the "policy, logs and UI" layer that the plans in
[`suunnitelmat/`](suunnitelmat/) describe ([PLAN.md](suunnitelmat/PLAN.md) for the
door, [HEATING.md](suunnitelmat/HEATING.md) for heating).

Sign-in is the shared `kompassi.pitva.fi` Google login (same cookie as Klapi and
Tukki).
**Authorisation is Google Group membership**: a member of `ACCESS_GROUP` can
open the door and set the heating; nobody else can. There is no user database.

## Tech stack

| Part | Built with |
|---|---|
| Web app | Next.js (App Router), TypeScript, Tailwind CSS, Auth.js (Google) |
| Data | PostgreSQL with Prisma (door log, tags, heating plan) |
| Device link | MQTT over TLS; every message HMAC-SHA256 signed |
| Door controller | ESP32 (C3, moving to C6), C++ on ESP-IDF, Bluetooth LE to the lock |
| Heating | Shelly Pro 3 relays + ESP32-driven Ensto BLE thermostats, scheduled from Google Calendar |
| Hosting | Vercel, with Vercel Cron for schedules and health checks |

## How it fits together

```mermaid
flowchart LR
    P["phone"] -->|"signed cmd"| MQTT
    K["kolo.pitva.fi"] -->|"signed cmd"| MQTT
    MQTT -->|"signed cmd"| E["ESP32-C6<br/>BLE → Yale lock"]
    E -->|"BLE"| Y["Yale lock"]
    E -->|"BLE"| HH["BLE heaters<br/>upstairs ×2 + toilet"]
    E -->|"events POSTed back<br/>signed"| K
    T["tag"] -->|"offline allowlist"| E
    S["admin setpoint · 3 h boost · Google Calendar"] -->|"plan"| K
    K -->|"setpoint/schedule<br/>signed"| MQTT
    MQTT -->|"signed"| SH["Shelly Pro 3"]
    SH -->|"heat"| H["entryway · kitchen · +2 rooms"]
```

The broker is untrusted and only relays: **every command is HMAC-SHA256 signed**
([`lib/sign.ts`](lib/sign.ts)) and every device report verified the same way,
with timestamp-skew and single-use-nonce replay protection.

## Routes

| Route | What |
|---|---|
| `POST /api/unlock` · `/api/lock` | member → signed command → wait for ack → log |
| `GET /api/status` | last door state (locked / open / battery) |
| `GET /api/heating` · `POST /api/heating/setpoint` · `/api/heating/boost` | room temps + plan; admin per-area setpoint; any member starts a 3 h boost |
| `POST /api/state` · `/api/log` | device reports state / door events (signed) |
| `GET/POST/DELETE /api/tags…` · `POST /api/tags/enroll` | tag admin + on-reader enrol |
| `POST /api/allowlist` | push the signed tag allowlist to the reader |
| `GET /api/cron/{heating,allowlist,heartbeat}` | Vercel Cron (see `vercel.json`) |

## Repository layout

```
app/            Next.js pages and API routes (door, heating, tags, crons)
components/     UI components
lib/            Signing, MQTT, door and heating logic, Google integrations
prisma/         Database schema and migrations
devices/        ESP32 firmware, Shelly scripts, Ensto/Yale tooling
suunnitelmat/   Design notes and plans (in Finnish: "plans")
```

## Develop

```bash
pnpm install
cp .env.example .env            # works as is for local development
docker compose up -d --wait     # local Postgres (kolo/kolo); matches DATABASE_URL
pnpm exec prisma migrate dev    # create the schema
pnpm run dev                    # http://localhost:3000, sign in with any email
pnpm test                       # pure-logic checks (signing, heating maths)
```

New to the project? [`DEVELOP.md`](DEVELOP.md) is a friendly, step-by-step
walk-through of the architecture and every command above.

With `MQTT_URL` unset, the door/heating commands return a clear "transport not
configured" instead of pretending to work — nothing fakes a successful unlock.

## Status

The web app is complete. The **door** path is working end-to-end (Nov 2026): an
ESP32-C3 drives the Yale lock over BLE (the board is moving to an ESP32-C6 for
OTA + concurrent BLE/MQTT/HTTP), and a signed unlock from this app travels
`web → signed MQTT → device → lock → ack + state`, all verified. Remaining there:
the NTAG 424 tag reader hardware and a leaders' pilot. The **heating** side is
built in the app but its hardware isn't installed yet: one Shelly Pro 3 for the
four entryway/kitchen/+2 rooms and BLE switching for the two upstairs radiators
and the toilet (see HEATING.md).
The signing contract here ([`lib/sign.ts`](lib/sign.ts),
[`devices/README.md`](devices/README.md)) is what the firmware and Shelly scripts
implement against.

## License

[MIT](LICENSE)
