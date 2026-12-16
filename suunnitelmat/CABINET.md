# Downstairs heating cabinet: what is there and how to modernize it

Findings from photos of the electrical cabinet (2026-12). Nothing here has been
measured. Everything marked *inferred* must be verified by the electrician
before parts are ordered. Fixed installation work belongs to a registered
electrical contractor (Tukes).

Part of [HEATING.md](HEATING.md) (downstairs zone). Upstairs and toilet
radiators: [ENSTO-BLE.md](ENSTO-BLE.md).

## Inventory

| Part | What it is | Role |
|---|---|---|
| K1, K3, K4 | Strömberg **OKYM 0 R 40** auxiliary contactor: 4 × NO contacts, 0 × NC. Rated AC1 20 A, AC11 10 A / 220 V, 6 A / 380 V. Coil normally A1/A2; coil voltage is printed on the coil, not on the rating plate (the plate's 220–660 V is the contact table) | K3, K4 switch the radiators (*inferred*). K1 unclear; its lower terminals look empty |
| K2 | ESMI auxiliary relay, 220 V coil, 2 changeover contacts | Old control relay. Replaced by the Shelly Pro 3 in the plan |
| Rotary switch 1‑0‑2‑0 | On the cabinet cover | Probably selects heating control mode |
| Toggle switch | On the cabinet cover | Unknown |
| Switch L1–L3 | | Probably the main switch. Its supply side stays live in position 0 |
| N bar | Neutrals | Also carries a green/yellow conductor: never remove it |

## Inferred wiring

- The top terminals of K3 and K4 are daisy-chained in pairs, so both get the
  same four supplies.
- Below K3 leave four **black** conductors, below K4 four **brown**: four
  black + brown pairs. Each radiator likely gets one black (K3) and one brown
  (K4) switched phase, plus blue neutral and green/yellow earth.
- Five radiators, four pairs: two radiators may share a pair, or one is fed
  from elsewhere.
- Each radiator has a two-part rocker switch. Most likely each half switches
  its own heating element: **two power stages**, stage 1 via K3, stage 2 via
  K4. A radiator half heats only when both its rocker and its contactor are
  on. (Alternative: one conductor is a night/setback circuit.)
- Test without opening anything: with heating on, try one radiator with only
  rocker 1, then only rocker 2. If each heats on its own, the two-stage model
  holds.
- Every radiator has its own thermostat and over-temperature cut-out.

## Target design

```
K3 coil  <-  Shelly Pro 3 O1  OR  frost thermostat A (closes below 8 °C)
K4 coil  <-  Shelly Pro 3 O2  OR  frost thermostat B (closes below 8 °C)
```

- **K3 and K4 stay normally-open (NO).** The radiator thermostats are turned
  up, so a fault that forces heating on must not be the default state. (An
  NC "base heat on unless told otherwise" design was considered and rejected
  for this reason. It is only safe if the radiator thermostats are left at a
  sensible temperature.)
- **Radiator thermostats at about 23–24 °C**, 2–3 °C above the target, not at
  maximum. K3/K4 switch all radiators at once, so the thermostats are what
  keep one room from overheating because of another, and they cap the
  temperature if a contactor sticks on.
- **Mechanical frost thermostats wired in parallel** with the Shelly outputs,
  one per chain, in the coldest room that has water pipes. They keep working
  when the Shelly, the ESP32, Wi‑Fi or the script fail. Two separate chains
  also cover a single contactor or thermostat failure.
- **Separate fuses** for the K3 and K4 control circuits, separate from the
  Shelly's supply, so that one fuse cannot take everything out.
- Contactors are still needed: the Pro 3 has three outputs of 16 A max and
  there are eight radiator conductors. Coils are inductive loads: Shelly
  requires an **RC snubber** across each.
- The old contactors are decades old. Consider replacing K3/K4 with new NO
  contactors at the same time. K1 and K2 can probably go once their role is
  known.
- Zones: K3/K4 are power stages, not rooms. Room-by-room control would need
  per-group contactors; the Pro 3's three outputs allow at most three zones.

### Cover switches

Probably reusable once disconnected from their old circuits and their present
function is known:

- **Rotary 1‑0‑2:** position 1 → Shelly input S1 (home), 2 → S2 (away),
  0 → automatic. Inputs in *detached* mode; the script decides what they do.
- **Toggle:** a manual override wired in parallel with the Shelly outputs, like
  the frost thermostats, independent of the Shelly.
- Check input voltage and phase requirements from the Pro 3 installation
  guide.

## Control logic (Shelly script or ESP32)

- Every *on* command has a time limit, so heating does not stay on if the
  controller dies:
  `http://<shelly-ip>/rpc/Switch.Set?id=0&on=true&toggle_after=900`
  turns the output off after 15 min unless renewed. Renew about every 5 min.
- Hysteresis 0.3–0.5 °C and at least 5–10 min on/off periods, to spare the
  contactors.
- One stage to maintain temperature; both stages when more than 1 °C below
  target.
- Reject a sensor reading that is stale or impossible.
- Shelly outputs set to power up **off**; connect the Pro 3 by Ethernet.
- The ESP32 is optional: a Shelly script reading Shelly BLU H&T sensors over
  BLE does the same with one part fewer (see
  [../devices/shelly/kolo-heating.js](../devices/shelly/kolo-heating.js)).

## Fault behavior

| Fault | Result |
|---|---|
| Shelly / ESP32 / Wi‑Fi / script down | Frost thermostats switch heat on below 8 °C |
| Shelly relay welded on | Radiator thermostats cap the temperature at ~23–24 °C |
| One contactor coil or frost thermostat fails | The other chain still heats |
| Power cut, main fuse, or radiator rockers off | **No heat** |

The last row cannot be fixed with electric heating. For it:

- a battery-backed **GSM temperature alarm**, independent of the building's
  network;
- a note at the radiators that the rockers must always stay on;
- for long absences, water shut off and pipes drained.

## Electrician checklist

1. Measure and confirm K3 = stage 1, K4 = stage 2, and which pair feeds which
   radiator (five radiators, four pairs).
2. Find out what K1, K2, the rotary and the toggle switch do today.
3. Read the contactor coil voltage.
4. Inspect the connections below K4 for signs of overheating (conductors
   looked brownish in the first photo; likely just colour).
5. General condition check of the cabinet.
6. Acceptance test: cut power to the Shelly and confirm the frost
   thermostats bring heat on; force the Shelly output on and confirm the
   radiator thermostats cap the temperature.

Safety: contact terminals can be live even when a contactor is released, and
different contacts can have different supplies; pulling one fuse does not
necessarily make the cabinet dead. Keep the cover on and do not vacuum it.
