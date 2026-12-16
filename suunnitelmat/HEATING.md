# Heating control — Phase 1 (2027)

This is Kolo's heating system. It controls the existing electric radiators
over the building's existing Wi‑Fi network; no new 4G router or separate
internet connection is needed.

The goal is centralized, dependable temperature control with an optional
remote-control path. The heating system must fail safely for the building, and
must keep heating even while the door path is down.

![flow](heating.svg)

## Hardware and wiring

Three of the radiators are switched over **BLE** by the on-site controller; the
rest share one **Shelly Pro 3**.

### Downstairs

- Add a **Shelly Pro 3** to the electrical cabinet. The old control relay
  K2 stays as the fail-on path: the Shelly holds it to allow setback, and
  when the Shelly fails K2 drops out and base heat comes on.
- The Pro 3's three power relays drive the existing contactors, which switch
  the four downstairs rooms: **entryway, kitchen, and two further rooms**.
- The radiator in the **downstairs toilet** is not on the Pro 3 — it is
  switched over **BLE** (see below).
- Cabinet inventory, inferred wiring (K3/K4 as two power stages), the
  fail-on design, risks and the electrician checklist:
  [CABINET.md](CABINET.md).
- One downstairs temperature sensor controls the downstairs heating zone.

### Upstairs

> **Changed 2026-12-16:** the upstairs radiators and the toilet radiator are
> controlled by an ESP32 over their built-in Ensto Bluetooth thermostats
> instead of the Shelly 1 Gen4 units originally planned. See
> [ENSTO-BLE.md](ENSTO-BLE.md).

- The two upstairs 2 kW radiators switch themselves via their built-in
  **Ensto EPHE5-BT** thermostats, driven over BLE by the controller; no
  per-radiator Shelly 1 Gen4.
- One upstairs temperature sensor controls the upstairs zone.
- The radiator safety cut-outs remain in place.

### BLE switching

The three BLE-controlled radiators (two upstairs + the downstairs toilet) are
driven by the on-site ESP32-C6 over their Ensto thermostats; the same board
drives the door lock, so the schedule and setpoints reach them over the same
signed link (see [FIRMWARE.md](FIRMWARE.md), [ENSTO-BLE.md](ENSTO-BLE.md)).
The Shelly Pro 3 covers the grouped downstairs rooms wired back to the cabinet.

### User controls and safety sensor

- The web app has a **Lämpö 3 tunniksi** button. Every signed-in user may use
  it; it immediately requests normal operating temperature for three hours and
  overrides the calendar schedule.
- A sensor beside the coldest pipe forces heating on below **+5 °C**.
  This is software only (no separate frost thermostat). Downstairs the
  hardware fails on through K2, and a low-temperature alarm must reach Kolo
  through a path other than the Shelly. Risks: [CABINET.md](CABINET.md).
- In a fault state, heating remains on. Fault handling must not silently leave
  the building unheated.

## Control program

- Monday–Thursday, 17:00–21:00: normal operating temperature.
- At all other times: **10 °C**.
- Wall boost: normal operating temperature for three hours.
- The downstairs and upstairs zones use their own temperature sensors.
- The implementation should expose the current temperatures, zone states and
  active override in the web UI.
- Only administrators may set the downstairs and upstairs target temperatures
  in the web app. There is no general-purpose manual temperature slider.
- The web app shows Google Calendar bookings and the resulting heating plan,
  including when pre-heating begins (two hours before each booking).
- Local scheduled control must continue without remote access.

## Control principles

- Centralized control improves comfort and avoids independent radiator
  thermostats fighting one another.
- Keep the existing electrical protection and radiator over-temperature
  protection.
- Test the system after power loss, sensor failure, Shelly or BLE-switch
  failure, and loss of network access.
- Fixed electrical installation work must be carried out by a qualified,
  registered professional in Finland (Tukes requirements).

## Estimated cost

| Item | Estimate |
|---|---:|
| Shelly Pro 3 | 100 € |
| Ensto BLE thermostats (built into the radiators) | 0 € |
| Temperature sensors ×2 | 50 € |
| Wall boost button | 23 € |
| Installation materials | 30 € |
| **Total** | **about 200 €** |

Expected saving is approximately **4.5 MWh / 850 € per year**, giving a
payback period of under one year.

## Phase 1 acceptance tests

1. Verify the four downstairs rooms (entryway, kitchen and two more) follow
   the downstairs sensor through the Pro 3's relays and the existing
   contactors.
2. Verify the downstairs toilet radiator follows the downstairs sensor over
   BLE.
3. Verify both upstairs 2 kW radiators follow the upstairs sensor over BLE.
4. Verify the Monday–Thursday schedule and 10 °C setback.
5. Verify the wall button provides exactly three hours of normal temperature.
6. Verify the coldest-pipe sensor forces heating below +5 °C.
7. Verify the defined fault behavior leaves heating on.
8. Verify operation after power loss and during Wi‑Fi/Vercel unavailability.
