# Ensto radiators over Bluetooth (findings 2026-12-16)

The Ensto Beta radiators have a built-in Bluetooth LE thermostat (model
**EPHE5-BT**). It can be read and controlled directly over BLE, without
Ensto's phone app. This was tested from a laptop on site against one radiator.

## Plan

- **Upstairs radiators and the toilet radiator:** an **ESP32** talks to their
  EPHE5-BT thermostats directly over BLE. No relay is added in front of these
  radiators; the thermostat built into each radiator does the switching.
- **Downstairs:** the **Shelly Pro 3** (contactors, see [HEATING.md](HEATING.md))
  stays as planned. How it talks to the ESP32 is still open: BLE, Wi‑Fi
  (local HTTP RPC or the existing MQTT broker), or something else. Decide
  when the hardware is on the bench.
- The ESP32 links to kolo the same way the other devices do: the signed
  MQTT/HTTP contract in [../devices/README.md](../devices/README.md).

## Radiators found

Scanned from the meeting-room side, 2026-12-16. Which radiator is which is not
mapped yet.

| BLE name | Address | Signal | Location |
|---|---|---:|---|
| EPHE5-BT b296bd | D8:7A:3B:B2:96:BD | −69 dBm | ? (tested) |
| EPHE5-BT ed4be5 | probably D8:7A:3B:ED:4B:E5 | −86 dBm | ? |
| EPHE5-BT 0b20fe | probably D8:7A:3B:0B:20:FE | −88 dBm | ? |

The name suffix is the last three bytes of the MAC address.

## Verified on the real device

Tested with `devices/ensto/ensto.py` (Python + bleak, macOS):

1. **Pairing:** hold the radiator's Bluetooth button until the blue LED
   blinks, connect, read the 4-byte *factory reset ID*. It is only non-zero
   while the LED blinks.
2. **Every later connection:** write that ID back to authenticate. No button
   press needed. Keep the ID secret; it is the key to the thermostat.
3. **Read:** setpoint 21.7 °C, room 22.5 °C, relay off, active mode.
4. **Control:** boost +3 °C / 5 min raised the target to 24.7 °C and the relay
   switched on within seconds. Boost off restored 21.7 °C.

## Protocol notes

Source: [ExMacro/hass_ensto_ble](https://github.com/ExMacro/hass_ensto_ble)
`const.py`, which quotes Ensto's *BLE Interface Description*. All integers are
little-endian.

| Characteristic | UUID | Format |
|---|---|---|
| Factory reset ID | `f366dddb-ebe2-43ee-83c0-472ded74c8fa` | u32 ID + 6 B MAC. Read in pairing mode, write to authenticate |
| Real-time indication | `66ad3e6b-3135-4ada-bb2b-8b22916b21d4` | 1 header byte, then: u16 target ×10, u8 %, i16 room ×10, i16 floor ×10, u8 relay, 4 B alarms, u8 active mode, u8 heating mode, u8 boost, u16 boost set min, u16 boost left min, u8 dial % |
| Boost | `ca3c0685-b708-4cd4-a049-5badd10469e7` | u8 on, i16 offset °C ×100, i8 offset %, u16 minutes, u16 remaining |
| Heating mode | `4eb1d6a2-19e0-4809-ba55-4a94e7d9b763` | u8: 2 Room, 4 Power, 5 Force control (on EPHE5) |

The full list (calendar, vacation, calibration, child lock, energy data) is
in `const.py` of the project above.

Gotchas:

- **One client at a time.** While Ensto's app (or a laptop) is connected, the
  ESP32 cannot connect. Uninstall or log out the app before installing.
- **The setpoint itself is the knob on the radiator.** Remote control is done
  with a boost offset (±20 °C, up to 65535 min). When the offset expires the
  radiator falls back to its knob setting. That is the fail-safe: if the
  ESP32 or the network dies, the radiators keep heating to the knob setting.
  Set the knobs to the wanted *fallback* temperature.
- Read values can be garbage right after connecting (hass_ensto_ble ignores
  out-of-range temperatures). The first byte of a real-time read is a
  split-packet header (`0x40` = last packet), not data.

## ESP32 options

- **[jumakki/esphome-ensto](https://github.com/jumakki/esphome-ensto):**
  ESPHome config, tested by its author on a Beta 10 BT. One `ble_client` per
  thermostat. ESPHome's default limit is 3 simultaneous BLE connections per
  ESP32, which fits two upstairs + the toilet radiator.
- **Native ESP-IDF**, like the door controller in `devices/esp32-c3/`: port
  the handful of characteristics above. Fits the existing signed MQTT link
  code better than ESPHome.

## BLE radio budget (decided 2026-12-18)

One ESP32-C6 radio serves Wi‑Fi (MQTT/TLS, HTTP), the Yale lock, three Ensto
thermostats and three temperature sensors. Wi‑Fi + BLE on one radio is
normal and already proven on the C3 (`CONFIG_ESP_COEX_SW_COEXIST_ENABLE`).
Keep BLE light:

| Device | How | Why |
|---|---|---|
| Yale lock | Connect only for a command (as now) | The door has priority; the radio is free when someone arrives |
| Ensto ×3 | One at a time every few minutes: connect, read, set boost, disconnect | Heating needs no fast response; a held connection costs radio time and blocks Ensto's app (one client only) |
| Sensors ×3 | Passive scan with a duty cycle (e.g. 30 ms window / 300 ms interval), paused while a connection is open | Broadcasts repeat every few seconds; a missed one costs nothing |

At most two connections are open at once (lock + one radiator): raise
`CONFIG_BT_NIMBLE_MAX_CONNECTIONS` from 1 to 2–3. Leave Wi‑Fi modem sleep
on (ESP-IDF requires it with BLE).

## Open questions

- Which radiator is which (b296bd tested; map the other two by pressing their
  buttons or reading the room temperature).
- Shelly Pro 3 ↔ ESP32 link technology.
- ~~Does this replace the two Shelly 1 Gen4 + BLU H&T units?~~ Yes for the
  Shellys. The zone sensor is a separate BTHome sensor, not the
  thermostat's own reading (it sits at the radiator). See
  [HEATING.md](HEATING.md) *Temperature sensors*.
- Whether pairing a new client (the ESP32) changes the factory reset ID, or
  whether the old ID keeps working. Not tested.
