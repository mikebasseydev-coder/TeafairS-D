// node --test scripts/adb-tunnels.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { missingTunnels, reversedPorts } from "./adb-tunnels.mjs";

const PORTS = [8081, 54321, 8097];

test("reads the device-side ports from adb reverse --list, new and old adb", () => {
  assert.deepEqual([...reversedPorts("UsbFfs tcp:8081 tcp:8081\r\nUsbFfs tcp:54321 tcp:54321\n")], [8081, 54321]);
  assert.deepEqual([...reversedPorts("host-19 tcp:8097 tcp:8097")], [8097]);
  assert.equal(reversedPorts("").size, 0);
});

test("after a USB reset every tunnel is missing; with all up none is", () => {
  assert.deepEqual(missingTunnels("", PORTS), PORTS);
  assert.deepEqual(missingTunnels("UsbFfs tcp:8081 tcp:8081\nUsbFfs tcp:54321 tcp:54321\nUsbFfs tcp:8097 tcp:8097\n", PORTS), []);
  assert.deepEqual(missingTunnels("UsbFfs tcp:8081 tcp:8081\n", PORTS), [54321, 8097]);
});

test("a reverse to another host port does not count as the tunnel", () => {
  // the device side is the first port; only that one is checked
  assert.deepEqual(missingTunnels("UsbFfs tcp:9000 tcp:54321\n", [54321]), [54321]);
});
