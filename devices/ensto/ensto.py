"""Ensto BLE thermostat, no app. Bench tool; protocol from github.com/ExMacro/hass_ensto_ble const.py.
Needs: pip install bleak. See ../../suunnitelmat/ENSTO-BLE.md.

usage: ensto.py scan | pair ADDR | status ADDR | boost ADDR OFFSET_C MINUTES | boost-off ADDR
Pair once while the blue LED blinks; the factory reset ID is kept in ensto_ids.json.
"""
import asyncio, json, struct, sys
from pathlib import Path
from bleak import BleakClient, BleakScanner

IDS = Path(__file__).with_name("ensto_ids.json")
RESET_ID = "f366dddb-ebe2-43ee-83c0-472ded74c8fa"
REALTIME = "66ad3e6b-3135-4ada-bb2b-8b22916b21d4"
BOOST = "ca3c0685-b708-4cd4-a049-5badd10469e7"
MODEL = "00002a24-0000-1000-8000-00805f9b34fb"


def ids():
    return json.loads(IDS.read_text()) if IDS.exists() else {}


def boost_bytes(on, offset_c, minutes):
    return struct.pack("<BhbHH", on, round(offset_c * 100), 0, minutes, 0)


def parse_realtime(d):
    d = d[1:]  # split-packet header byte (0x40 = last packet); one packet is enough here
    target, pct, room, floor, relay = struct.unpack_from("<HBhhB", d)
    boost, bset, bleft = struct.unpack_from("<BHH", d, 14)
    return dict(target=target / 10, room=room / 10, floor=floor / 10, relay=relay,
                mode=d[13], boost=boost, boost_set_min=bset, boost_left_min=bleft, dial_pct=d[19])


async def scan():
    found = await BleakScanner.discover(timeout=10, return_adv=True)
    for addr, (dev, adv) in found.items():
        name = adv.local_name or dev.name or ""
        print(f"{addr}  {adv.rssi:>4} dBm  {name}")


async def session(addr, fn):
    async with BleakClient(addr, timeout=20) as c:
        await fn(c)


async def pair(addr):
    async def go(c):
        rid = int.from_bytes((await c.read_gatt_char(RESET_ID))[:4], "little")
        if rid == 0:
            sys.exit("ID 0: thermostat is not in pairing mode (hold BT button until blue LED blinks)")
        store = ids(); store[addr] = rid; IDS.write_text(json.dumps(store, indent=1))
        await c.write_gatt_char(RESET_ID, rid.to_bytes(4, "little"), response=True)
        print("paired, model", (await c.read_gatt_char(MODEL)).decode(errors="replace"))
    await session(addr, go)


async def auth(c, addr):
    rid = ids().get(addr)
    if rid is None:
        sys.exit(f"no stored ID for {addr}, run pair first")
    await c.write_gatt_char(RESET_ID, rid.to_bytes(4, "little"), response=True)


async def status(addr):
    async def go(c):
        await auth(c, addr)
        print(parse_realtime(await c.read_gatt_char(REALTIME)))
    await session(addr, go)


async def boost(addr, offset_c, minutes):
    async def go(c):
        await auth(c, addr)
        await c.write_gatt_char(BOOST, boost_bytes(minutes > 0, offset_c, minutes), response=True)
        print(parse_realtime(await c.read_gatt_char(REALTIME)))
    await session(addr, go)


if __name__ == "__main__":
    assert boost_bytes(1, -2.5, 60) == bytes([1, 0x06, 0xFF, 0, 60, 0, 0, 0])  # -250 LE
    cmd, *a = sys.argv[1:] or ["scan"]
    asyncio.run({
        "scan": lambda: scan(),
        "pair": lambda: pair(a[0]),
        "status": lambda: status(a[0]),
        "boost": lambda: boost(a[0], float(a[1]), int(a[2])),
        "boost-off": lambda: boost(a[0], 0, 0),
    }[cmd]())
