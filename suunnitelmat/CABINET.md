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
| K2 | ESMI auxiliary relay, 220 V coil, 2 changeover contacts | Old control relay. **Kept**: its NC contact is the fail-on path (below) |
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

## Target design: existing parts + Shelly Pro 3, fail-on through K2

```
Shelly O1 ─→ K2 coil             ("setback allowed")
K2 NC contact ─→ K3 coil         (stage 1, base heat)
Shelly O2 ─→ K4 coil             (stage 2, extra heat, normal NO logic)
Shelly O3 ─→ K1 or spare
```

- The Pro 3 relays are NO only, so the fail-on contact comes from **K2**, the
  old ESMI relay, which has changeover contacts. K2 **stays** (earlier plans
  replaced it).
- Normal: the Shelly holds K2 pulled in, K3 is off, the building is in
  setback. To heat, the Shelly releases K2 and K3 pulls in.
- Shelly dead, its fuse blown, network or script down: K2 drops out, its NC
  contact energizes K3, radiators heat to their own thermostats' setting.
  This is HEATING.md's "in a fault state, heating remains on".
- The setback command is time-limited: the controller renews it with
  `Switch.Set?id=0&on=true&toggle_after=900` about every 5 min. If renewal
  stops, the output drops and heat comes on.
- **Radiator thermostats at the highest normal temperature, about 21–22 °C**,
  not at maximum. In a fault the building heats to exactly that, and the
  thermostats also cap the temperature if a contactor sticks on and keep
  one room from overheating because of another (K3/K4 switch all radiators
  at once).
- **The K3 coil circuit has its own fuse**, separate from the Shelly's
  supply. On a shared fuse, one blown fuse would kill the Shelly *and* K3:
  no heat.
- Contactors are still needed: the Pro 3 has three 16 A outputs and there
  are eight radiator conductors. Coils are inductive loads: Shelly requires
  an **RC snubber** across each.
- Zones: K3/K4 are power stages, not rooms. Room-by-room control would need
  per-group contactors; the Pro 3's three outputs allow at most three zones.
- Mechanical frost thermostats in parallel with the coils were considered and
  **dropped** (2026-12-16) to keep to existing parts. What they would have
  covered is listed under *Risks*. If wanted later: one Ensto ECO910 (DIN,
  sensor on the coldest pipe) in parallel with the K3 coil.

### Wiring

- Control wiring (Shelly → K2/K4 coils, K2 NC → K3 coil, control fuses,
  cover switches): **1.5 mm²**, sized by the control-circuit fuse (6–10 A).
- **MKEM** (flexible) with ferrules for anything that bends, and always for
  the cover switches since the cover is opened. MK (solid) only for straight
  runs inside the cabinet.
- Radiator power conductors stay as they are; if K3/K4 are replaced, the old
  conductors move to the new terminals.
- Label the control wires: K2's inverted logic will surprise the next
  electrician.
- Check the Pro 3 terminal range from its installation guide.

### Cover switches

Probably reusable once disconnected from their old circuits and their present
function is known:

- **Rotary 1‑0‑2:** position 1 → Shelly input S1 (home), 2 → S2 (away),
  0 → automatic. Inputs in *detached* mode; the script decides what they do.
- **Toggle:** a manual "heat on" override independent of the Shelly: wired in
  series with the K2 coil, opening it drops K2 out and base heat comes on.
- Check input voltage and phase requirements from the Pro 3 installation
  guide.

## Control logic (Shelly script or ESP32)

- Setback (K2 pulled in) only while the room sensor reading is fresh and
  plausible. **Hard rule, independent of mode and schedule: below 7 °C or a
  stale reading → release K2.**
- Renew the setback with `toggle_after` (above); never hold it without a
  time limit.
- Hysteresis 0.3–0.5 °C and at least 5–10 min on/off periods, to spare the
  contactors.
- Stage 1 to maintain temperature; stage 2 (K4) too when more than 1 °C below
  target.
- Shelly outputs set to power up **off** (= K2 released = heat on); connect
  the Pro 3 by Ethernet.
- The ESP32 is optional: a Shelly script reading the BTHome room sensors over
  BLE does the same with one part fewer (see
  [../devices/shelly/kolo-heating.js](../devices/shelly/kolo-heating.js)).

## Risks with existing parts + Shelly only

No heat (freezing):

| Risk | Likelihood | Mitigation |
|---|---|---|
| **Script bug:** Shelly alive and renewing setback for the wrong reason (wrong clock, stuck state, sensor reading too high) | Highest | The hard 7 °C / stale-reading rule above |
| **Users:** radiator rocker off, thermostat at minimum, over-temperature cut-out tripped | Real: many people use Kolo | Labels at every radiator; lock or limit the thermostat knob if possible |
| **Power cut or main fuse** | Rare, possible in winter storms | No wiring fix. Kolo sees the Shelly go silent; someone must go and check |
| **Shared fuse** for Shelly and K3 coil | Installation error | K3 coil circuit on its own fuse (above) |
| **K2's old NC contact oxidized or K2 stuck** | Low, but the relay is old | Test at installation and yearly: power off the Shelly → heat comes on |
| **Shelly O1 relay welded** → K2 held in | Very low (tiny coil current) | The Shelly cannot see it; only a low-temperature alarm catches it |
| **K3 coil burns out** | Low | Stage 2 (K4) still works via the Shelly |

Too much heat (cost only):

- Shelly offline for long: the building heats to the radiator thermostats'
  setting (~21–22 °C) until someone notices.
- Contactor welded on: radiator thermostats cap the temperature.
- Radiator thermostat stuck on: its over-temperature cut-out trips.

The frost thermostat would have covered exactly the cases where the Shelly
*looks* healthy but heat is off: script bug, welded relay, stuck K2. Without
it, those rely on alarms and on someone reacting.

### Alarms that close the gap

1. **Device silent > 30 min.** Covers power cut, network loss, dead Shelly;
   Vercel notices the silence even with no power on site. *Exists*
   (`app/api/cron/heartbeat`), but on Vercel Hobby it runs **once a day**
   and only emails admins.
2. **Room temperature below 8 °C.** Covers script bug, welded relay, K2
   fault, users' fiddling. **Does not exist yet.** The reading must reach
   Kolo **not through the Shelly** (the BTHome sensors → ESP32), or a welded relay
   or a script bug would hide it too.

Both must reach the phone of someone who can be on site within a day. A
heated building does not freeze in hours; there are usually days, depending
on frost and insulation.

## Electrician checklist

1. Measure and confirm K3 = stage 1, K4 = stage 2, and which pair feeds which
   radiator (five radiators, four pairs).
2. Find out what K1, K2, the rotary and the toggle switch do today.
3. Read the contactor coil voltage.
4. Inspect the connections below K4 for signs of overheating (conductors
   looked brownish in the first photo; likely just colour).
5. General condition check of the cabinet.
6. Find out K2's coil voltage and check its NC contact; it becomes the
   fail-on path.
7. Acceptance test: cut power to the Shelly and confirm K3 pulls in and the
   radiators heat; blow the Shelly's fuse and confirm the same; force heating
   on and confirm the radiator thermostats cap the temperature.

Safety: contact terminals can be live even when a contactor is released, and
different contacts can have different supplies; pulling one fuse does not
necessarily make the cabinet dead. Keep the cover on and do not vacuum it.
