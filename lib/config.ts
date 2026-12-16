/**
 * Every environment knob kolo reads, in one place. Values that are policy
 * (temperatures, timings) are constants; values that are secrets or per-deploy
 * (domain, keys, broker URL) come from the environment.
 */

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

export function optionalEnv(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

// --- Access policy ---------------------------------------------------------

/**
 * Password-free local sign-in: only in non-production AND when explicitly opted
 * in (`ENABLE_DEV_LOGIN=true`). When it is on, the gates below are treated as
 * unconfigured, so any typed email works locally without a Workspace account,
 * a Google Group or a service account — see lib/authz.ts.
 */
export const DEV_LOGIN = process.env.NODE_ENV !== 'production' && process.env.ENABLE_DEV_LOGIN === 'true';

/** Google Workspace domain members sign in with. Used as the `hd` hint and the server-side gate. */
export const WORKSPACE_DOMAIN = DEV_LOGIN ? undefined : optionalEnv('GOOGLE_WORKSPACE_DOMAIN');

/** The one Google Group whose members may open the door and set the heating. */
export const ACCESS_GROUP = DEV_LOGIN ? undefined : optionalEnv('ACCESS_GROUP');

/**
 * Comma-separated emails allowed to administer tags/devices. Empty = every
 * member may (the troop runs one shared access group — see HEATING.md open
 * questions). Narrow this the day tag admin needs to be restricted.
 */
export const ADMIN_EMAILS = DEV_LOGIN
  ? []
  : (optionalEnv('ADMIN_EMAILS') ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);

/** The address directory reads impersonate (domain-wide delegation needs a real admin). */
export const DIRECTORY_SUBJECT = optionalEnv('GOOGLE_DIRECTORY_SUBJECT');

// --- Heating policy (HEATING.md "Control rules") ---------------------------

export const SETPOINT_MIN_C = 5;
export const SETPOINT_MAX_C = 24;
export const FROST_C = 10; // normal setback; heating hardware fails on if control is unavailable
export const COMFORT_C = 20; // during/before an event
export const IDLE_C = 10; // otherwise
export const PREHEAT_HOURS = 2; // start heating this long before an event
export const SCHEDULE_DAYS = 7; // how far ahead to push periods to the Shellys

// --- Timings ---------------------------------------------------------------

export const COMMAND_SKEW_MS = 30_000; // ESP32 accepts commands within ±30 s
export const ACK_TIMEOUT_MS = 15_000; // wait for the lock's ack; the ESP32 may
// retry a BLE connect (up to ~2×5 s) when the Yale Connect bridge is holding
// the lock's single slot, so this must exceed the device's worst-case retry.
export const DEVICE_SILENT_MS = 30 * 60_000; // no report in 30 min → heartbeat alert

export function clampSetpoint(c: number): number {
  return Math.min(SETPOINT_MAX_C, Math.max(SETPOINT_MIN_C, c));
}
