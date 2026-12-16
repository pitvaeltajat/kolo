# Door access via Google accounts — plan

Goal: stop handing out Yale PIN codes (max 30 slots) for the PitVan kolo front
door (`Etuovi`, a **Yale Doorman L3**). Instead, anyone in a Google Workspace
group can open the door from their phone or with a personal NFC tag. Access is
granted and revoked by editing group membership — nothing on the lock itself.

![flow](flow.svg)

Firmware: fork of `apple-homekey-yale`, see [FIRMWARE.md](FIRMWARE.md).

Status (Nov 2026): phases 1–3 done and verified end-to-end. The ESP32-C3
supermini drives the Yale Doorman L3 directly over BLE (offline key), and the
full cloud link works — a Google-group member unlocks from the web app via
signed MQTT, with the lock's ack and door/battery state reported back. ESP32-only
is confirmed (the BLE go/no-go passed), so the Raspberry Pi 5 + Home Assistant
and Lightsail fallbacks below were not needed. Remaining: the NTAG 424 tag reader
(hardware) and tag rollout — phase 4. The board is moving to the **ESP32-C6**
(see [FIRMWARE.md](FIRMWARE.md)): the C3 is RAM-tight once OTA and concurrent
BLE/MQTT/HTTP land.

Current usage for reference (30 days of `yale_activity_full.csv`, Mar–Apr
2026): 37 PIN unlocks, 66 manual (inside) unlocks, mostly weekday evenings.

## Site facts

Door building only. The heating project ([HEATING.md](HEATING.md)) is a
**separate building with no internet**.

- ✅ Yale Connect bridge installed.
- ✅ Mains socket and Wi-Fi at the door.
- ✅ Inside is heated; outside goes down to ~–30 °C.

## Architecture (ESP32 only)

```mermaid
flowchart LR
    TAG["tag"] -->|"NFC"| P["PN532 outside"]
    P -->|"cable through wall"| E["ESP32 inside"]
    E -->|"BLE"| L["Doorman L3"]
    PH["phone"] -->|"HTTPS"| V["Vercel"]
    V -->|"signed cmd"| MQTT["MQTT broker"]
    MQTT -->|"TLS, opened by ESP32<br/>signed cmd"| E
```

- **Yale has no public API.** Locally the lock speaks the August/Yale BLE
  protocol; anyone holding the lock's **offline key + slot** can lock/unlock it
  directly, no Yale cloud involved.
- **ESP32 does everything on site:** BLE to the lock, NTAG 424 tag checks,
  cached allowlist, MQTT client, log queue. Tags work without
  internet.
- **Vercel is where policy and logs live:** Google sign-in, group check, tag
  admin, log sheet.
- **Yale's own log will not show who opened** (only the key/slot used), so the
  Vercel log is the real audit trail.

### Offline key

- Doorman L3 is not on HA's official Yale Access Bluetooth list, but works over
  BLE per community reports (lock, unlock, door state; doorbell events don't).
- Fetch once from the Yale cloud: a small `yalexs` script in this repo (we
  already have token handling in `export_yale_oauth.py`) reading the lock
  detail's offline key, slot and MAC. Alternatively let HA's Yale integration
  provision it and read it from `.storage/core.config_entries`.
- **Use a dedicated Yale owner account for this** (e.g. `ha@<domain>`), never
  logged into the Yale Home app — app logins can rotate the key and break BLE.
- If keys don't sync, HA docs: may need a fresh owner-level account invited to
  the lock to force it.

### ESP32 firmware

`yalexs-ble` itself is Python (built on `bleak`) and cannot run on the ESP32 —
the chip can do the protocol (BLE central + hardware AES), but the library
can't. So base on an existing **C++** port of the handshake, don't rewrite the
protocol:
- [marcusadolfsson/apple-homekey-yale](https://github.com/marcusadolfsson/apple-homekey-yale)
  — ESP32-C6, PN532, C++ Yale BLE driver (offline-key handshake, unlock).
  Closest to this design; also offers Apple Home Key tap-to-unlock.
- [splitice/esphome-yale-smartlock](https://github.com/splitice/esphome-yale-smartlock)
  — ESPHome external component, lock/unlock/door/battery, manual credentials.

**One ESP32-C6 controller for everything** (BLE — the lock plus the
BLE-switched heaters from [HEATING.md](HEATING.md) — Wi-Fi/MQTT, tags, OTA).
Watch RAM: TLS + BLE + Wi-Fi on one chip is tight without PSRAM, which is why
the board moved up to the C6. If the C6 runs out of memory, use an ESP32-S3
with PSRAM (port the BLE driver) — still one board.

Our additions:
- NTAG 424 DNA SUN check: AES decrypt PICC data → UID + counter, AES-CMAC
  verify (mbedTLS has both), counter must increase (stored in NVS).
- Per-tag keys diversified from a master key + UID.
- Allowlist cached in NVS (UID → member id), replaced whenever Vercel pushes a
  new one; tags keep working offline with the last list.
- MQTT over TLS to the broker; accepts only commands HMAC-SHA256-signed by
  Vercel with timestamp (±30 s) and nonce (no replays).
- Enrol mode: on a signed "enrol next tag for X" command, the next blank tap is
  programmed (keys + SDM settings) and reported back. No separate programmer.
- Log queue in flash, flushed to Vercel when online.
- Flash encryption enabled (offline key, master key and HMAC key live there).
- Signed OTA updates triggered from Vercel.

### Vercel web app

- Next.js + Auth.js (Google provider). Sign-in restricted to the Workspace
  domain (`hd` claim checked server-side).
- Authorisation = membership in Google Group `ovi@<domain>` (name TBD), checked
  via Admin SDK Directory API (`members.hasMember`) with a service account with
  domain-wide delegation, scope `admin.directory.group.member.readonly`.
- `POST /api/unlock` (and `/api/lock`): session + group → publish signed
  command → wait ≤5 s for the ESP32 ack → log → "opened"/"failed".
- `GET /api/status`: last reported lock/door/battery state.
- `POST /api/log`: from the ESP32 (HMAC-signed).
- Admin page: tag list (UID → member), "enrol next tag", revoke, push allowlist.
  Group changes → allowlist re-pushed (cron every few minutes + on admin edits).
- Log: Google Sheet `Door log` (time, member, phone/tag, result)
  via the same service account. Readable by the board.
- UI: one big button with confirmation, status line, add-to-home-screen.
- Rate limit per user; denied attempts are logged too.
- Vercel Hobby is free but terms say personal/non-commercial — an association
  is a grey area; Pro is 20 $/mo if it matters.

### MQTT broker

- Managed free tier: HiveMQ Cloud Serverless or EMQX Serverless. Zero upkeep.
- Treated as untrusted: it only relays. Every command is signed (see above),
  so a compromised broker account can't open the door.
- Alternative: Mosquitto on the existing Lightsail (0 € extra, but upkeep).
- Polling Vercel instead of MQTT is possible but adds ~1 s lag and eats into
  Hobby request limits.

## NFC tags and reader

### Tags

| Tag | Price | Clone-resistant? | Verdict |
|---|---|---|---|
| 125 kHz EM4100 / T5577 | ~0.2 € | No — copied in seconds with a 10 € cloner | avoid |
| MIFARE Classic 1K | ~0.3 € | No — crypto broken, magic clone cards cheap | avoid |
| NTAG213/215 (UID only) | ~0.3 € | No — UID can be emulated | avoid |
| **NTAG 424 DNA** | **~1.5–2 €** | **Yes — AES-128, every tap gives a fresh signed message + counter (SUN)** | **use** |
| MIFARE DESFire EV2/EV3 | ~2–4 € | Yes, but needs mutual auth | more work, no gain |

The tag is only a pointer to a person; removing them from the Google Group
removes the tag from the next allowlist push.

### Reader and mounting

**Split layout: dumb reader outside, ESP32 inside.** The PN532 must be outside
(it reads through only ~1–2 cm); the ESP32 need not be. Mount the ESP32 indoors
and run the PN532's bus out through the wall. Strictly better than one outdoor
box:
- **BLE and Wi-Fi are interior** — the ESP32 reaches the lock's inner unit and
  the router from inside, so the "radio through the door" problem is gone. This
  removes the main go/no-go risk.
- **No secrets outside.** The outdoor box holds only reader + LED + buzzer; pry
  it open and you get a dumb NFC frontend that can't open anything.
- **Electronics stay warm.** Only the PN532 (chip –30…+85 °C) sees the cold;
  the dev board with its iffy regulator/USB chip lives indoors.

- **PN532 module** (Elechouse V3 or clone): supports ISO-DEP, needed for
  NTAG 424. RC522 is cheaper but poor at ISO-DEP.
- **Bus over the wall: UART (HSU) mode, not I²C.** HSU is push-pull and robust
  over a cable run; I²C is open-drain and goes flaky past ~1 m. Keep the run
  short (wall thickness + slack, well under 2 m). **Ordinary Cat5e/6 works** and
  is ideal: of its 4 pairs use TX+GND in one pair and RX+GND in another (the
  twist cancels interference near mains), and double up the 4th pair for VCC to
  cut sag. One cable carries everything out to the box — the same wall
  penetration the old layout used for power. Conductor budget on 8 wires:
  VCC ×2, shared GND ×1, TX, RX = 5; the **3 spare** carry the status LED,
  the buzzer, and the tamper switch (all sharing that one GND return).
- **The reader draws no local power** — the PN532 is fed from indoors over that
  same cable (the breakout's onboard 3.3 V regulator runs off the ESP32's 3.3 V
  or 5 V pin; on a longer run send 5 V so it can't brown out).
- Outdoor box: **clear/see-through** polycarbonate, IP65+ (not metal — it blocks
  NFC; a clear PC lid is RF-transparent), breather vent against condensation,
  conformal-coated PN532, cable gland. PC stays tough at the door's −30 °C where
  ABS turns brittle.
- Power and the ESP32 stay inside, in a **clear** indoor box too; only the
  low-power PN532 is outdoors.
- **State feedback (LED + buzzer).** No special board peripheral — the indoor
  ESP32 drives both on plain GPIO; the PN532's own power LED isn't usable. Use
  a single **WS2812/NeoPixel** — **SparkFun 12986**, Digi-Key
  **1568-12986-ND** (5 mm diffused THT, 5-pack, ~$4.75, plain WS2812) — one
  data pin, any colour → more states, one fewer conductor than a discrete
  red/green LED. It is RGB-ordered, not GRB; set the firmware byte order and
  add a 330–470 Ω series resistor plus 0.1 µF across the pixel. Pair it with
  an **active** buzzer
  (self-oscillating: one GPIO high/low, a flat ~2–4 kHz beep, no tone code).
  Both live in the outdoor box, driven from indoors over the spare cable
  conductors. Map:

  | State | LED | Buzzer |
  |---|---|---|
  | Idle / ready | dim green or off | silent |
  | Tag accepted, unlocking | green | one short beep |
  | **Door confirmed unlocked (BLE ack)** | green flash | short double-beep |
  | Denied (valid tag, not on allowlist) | red | three quick beeps |
  | Bad / unknown tag, read error | red | one long beep |
  | Enrol mode waiting for tap | blue pulsing | silent |

  Beep on the lock's **confirmation**, not just a valid tap — else it chirps
  "yes" when BLE failed and the door never moved. WS2812 data wants ≥3.3 V
  logic; over this short run a 3.3 V pin is fine (if powered at 5 V and it
  flickers, run the pixel at 3.3 V). A piezo sealed in the box is muffled —
  mount it flush to the wall or use a louder active buzzer.
- **Physical attack:** the outdoor box is reachable but holds no keys and no
  radio to the lock, so prying it open does not open the door. Add a tamper
  switch → alert via Vercel. Still enable **flash encryption + secure boot** on
  the indoor ESP32 as defence in depth — the offline key and tag master key
  never leave that board.

## Fallback: Raspberry Pi 5 + Home Assistant

If the ESP32 BLE port is unreliable:
- Pi 5 (onboard Wi-Fi + BT) inside near the door, HA OS, official **Yale
  Access Bluetooth** integration with the offline key, passive case,
  HA backups to Google Drive.
- Vercel reaches HA via Tailscale Funnel (free, `*.ts.net`, no open ports)
  using a non-admin HA user's long-lived token.
- ESP32 stays outside as the tag reader and calls a local HA webhook to unlock.
- HA Green is not an option at the door: no Wi-Fi or Bluetooth.

Last resort (no on-site computer): HA on the existing AWS Lightsail + Caddy,
Yale cloud + Connect bridge for unlocking. Works, but depends on Yale cloud and
is slower; see git history (`e2d2682`) for the full write-up.

## Shopping list

Rough Finnish/EU retail estimates (Oct 2026); AliExpress cheaper but slower.

**Phase A — ESP32 BLE spike (~5 €, board on hand)**

| Item | Qty | ~€ | Note |
|---|---|---|---|
| ESP32 dev board | 1 | 8 | C3 supermini on hand (the proven reference); **C6 is the target** |
| USB power supply + cable | 1 | 5–10 | |

**Phase B — reader pilot (~75 €)**

| Item | Qty | ~€ | Note |
|---|---|---|---|
| PN532 NFC module V3 (HSU/UART-selectable) | 1 | 10 | |
| NTAG 424 DNA key fobs | 5 | 10 | pilot batch; rewritable, so reuse for testing |
| WS2812 LED (**SparkFun 12986** / **1568-12986-ND**) + active buzzer + jumper wires | 1 set | 8 | 5 mm diffused THT, 5-pack; RGB order; one-pin status + flat-beep feedback |
| **Clear** polycarbonate IP65 box + breather vent + cable gland | 1 | 20 | outdoor reader; PC lid is RF-transparent + cold-tough |
| **Clear** small ABS/PC box | 1 | 5 | indoor ESP32 unit |
| Conformal coating spray | 1 | 12 | |
| Cat5e/6 cable, ~3 m | 1 | 5 | carries VCC+GND+TX+RX; reader powered from indoors over it |
| Tamper microswitch | 1 | 2 | box-open alert |

**Phase C — rollout (~40–60 €)**

| Item | Qty | ~€ | Note |
|---|---|---|---|
| NTAG 424 DNA key fobs | 25 | 40–60 | ~1.5–2.5 € each |

**Total: ~135 €. Running cost 0 €.** (ESP32 already on hand; no BT dongle —
the BLE spike runs on the ESP32 itself, not a Linux host.)
No tag programmer needed — the PN532 enrols tags on site, and NTAG 424 is
rewritable (~200k cycles) so the same tags serve for testing and rollout.
Fallback adds Raspberry Pi 5 4 GB + PSU + passive case + high-endurance
microSD ≈ 110 €.

## Failure modes

| Fails | Phone | Tag | Mitigation |
|---|---|---|---|
| Site internet | ✗ | ✓ (cached allowlist) | logs queued |
| MQTT broker / Vercel / Google | ✗ | ✓ | PIN fallback |
| ESP32 | ✗ | ✗ | 2–3 PINs for leaders; spare board |
| Outdoor box vandalised | ✓ | ✗ | only the reader is outside; ESP32 + keys indoors stay safe |
| Offline key rotated | ✗ | ✗ | dedicated owner account; re-fetch script |
| BLE contention with Connect bridge | flaky | flaky | test; unplug bridge if needed |
| Power cut | ✗ | ✗ | lock runs on batteries: PIN + key still work |
| Lock batteries | — | — | lithium AAs if needed; battery level in status |

## Phases

1. ✅ **Offline key.** Dedicated Yale owner account invited to the lock;
   [`devices/yale/fetch_offline_key.py`](../devices/yale/fetch_offline_key.py)
   fetches key/slot/MAC (confirmed still un-rotated on a Nov 2026 re-fetch).
2. ✅ **ESP32 BLE spike.** Done with a from-scratch ESP-IDF/NimBLE firmware on
   the ESP32-C3 supermini ([`devices/esp32-c3/`](../devices/esp32-c3/README.md)),
   not the `apple-homekey-yale` fork — the C3 is the board on hand. (The board
   moves up to the **C6** for phase 4, for OTA + concurrent BLE/MQTT/HTTP room —
   [FIRMWARE.md](FIRMWARE.md).) Scan →
   connect → GATT → secure handshake → command channel all work against the real
   L3; `status` returns live lock/door/battery; `unlock`/`lock` actuate the bolt.
   Go/no-go **passed** — interior BLE drives the L3. Still to do: 100-cycle soak,
   latency/battery over a week.
3. ✅ **Vercel + MQTT.** Google sign-in, group check, signed commands, ack, log
   — all live. The C3's `net/` module closes the loop: a signed `kolo/door/cmd`
   from the web app drives the lock and returns a signed ack + `/api/state` POST,
   verified end-to-end. Broker is Mosquitto on Lightsail (`mqtt.pitva.fi:8883`,
   TLS + private CA). Still to do: the ~2-week leaders' pilot.
4. **Reader** (remaining). ESP32 + PN532 outside, NTAG 424 verify + enrol,
   allowlist push. Cold-night test. Roll out tags, cut PINs to 2–3 fallback codes.
   The SUN verify + tag-decision crypto is already written and host-tested
   (`devices/esp32/ntag424_sun.h`, `kolo_door_tags.h`); only the PN532 ISO-DEP
   read and enrol remain, and those are hardware-gated.

## Open questions

- Workspace domain + group name; who administers the group and tags.
- Door material: does BLE/Wi-Fi get through from the outside mounting spot?
- Time-limited access (e.g. only meeting evenings)? Easy in the Vercel policy,
  skipped until asked for.

## Sources

- HA Yale integration: https://www.home-assistant.io/integrations/yale
- HA Yale Access Bluetooth: https://www.home-assistant.io/integrations/yalexs_ble
- yalexs-ble: https://github.com/Yale-Libs/yalexs-ble
- Doorman L3 over BLE (blog): https://www.henriksommerfeld.se/yale-doorman-l3-with-home-assistant-through-bluetooth-proxy/
- ESP32 Yale BLE + PN532: https://github.com/marcusadolfsson/apple-homekey-yale
- ESPHome Yale component: https://github.com/splitice/esphome-yale-smartlock
- Yale Zigbee module (not for L3): https://community.home-assistant.io/t/yale-doorman-zigbee-module/1004348
