// The `adb reverse` tunnels of a device session, kept up (Redmi check,
// 2026-12-10). Turning Airplane Mode off re-enumerated the Redmi's USB link
// (USB tethering on: the gadget's functions are rebuilt), adbd restarted, and
// every reverse tunnel went with it: Metro, the local API and the fake Resend
// were out of reach until `pnpm dev:redmi` was run again, so the app's reads
// failed and its queue waited. `watchTunnels` checks the list every few
// seconds and puts back whatever is missing.
import { execFile } from "node:child_process";

/** The device-side ports `adb reverse --list` shows ("UsbFfs tcp:8081 tcp:8081", older adb "host-19 …"). */
export function reversedPorts(listOutput) {
  const ports = new Set();
  for (const line of String(listOutput).split(/\r?\n/)) {
    const m = line.match(/\btcp:(\d+)\s+tcp:\d+/);
    if (m) ports.add(Number(m[1]));
  }
  return ports;
}

/** The ports of `wanted` the device no longer forwards. */
export function missingTunnels(listOutput, wanted) {
  const have = reversedPorts(listOutput);
  return wanted.filter((p) => !have.has(p));
}

const run = (adb, args) =>
  new Promise((resolve, reject) => {
    execFile(adb, args, { encoding: "utf8", timeout: 5000, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });

/**
 * Every `everyMs`, lists the device's reverse tunnels and restores the missing
 * ones. `say` reports a drop and a restore once each. Returns the stop.
 */
export function watchTunnels({ adb, serial, ports, say, everyMs = 2000 }) {
  const base = serial ? ["-s", serial] : [];
  let busy = false;
  let down = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const missing = missingTunnels(await run(adb, [...base, "reverse", "--list"]), ports);
      if (missing.length) {
        for (const p of missing) await run(adb, [...base, "reverse", `tcp:${p}`, `tcp:${p}`]);
        say(
          `the phone's adb link was reset (USB re-enumerated); tunnels ${missing.join(", ")} restored. ` +
            `If the app shows "Disconnected from Metro", reload it (shake → Reload) for live reload; its data and queue recover by themselves.`,
        );
      }
      if (down) say("the phone is back over adb");
      down = false;
    } catch {
      if (!down) say("the phone is not answering over adb (unplugged, or its USB link is resetting); tunnels come back when it does");
      down = true;
    } finally {
      busy = false;
    }
  };
  const id = setInterval(() => void tick(), everyMs);
  return () => clearInterval(id);
}
