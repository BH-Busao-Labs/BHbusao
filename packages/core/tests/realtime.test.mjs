import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseJsonFeed, parseCsvFeed, parseLogFeed } from "../dist/index.js";

// Real samples captured from the official PBH feed on 2026-12-17 (CC-BY).
const now = Date.UTC(2026, 11, 17, 21, 52, 0); // 18:52 BRT, within freshness window
const dir = new URL("../../../tests/fixtures/realtime/", import.meta.url);

const json = parseJsonFeed(readFileSync(new URL("feed.json", dir), "utf8"), now);
assert.equal(json.length, 3);
assert.ok(json.some((v) => v.lineCodeRaw === "639"));
// Records without NL must not fall back to EV ("105") as the line code.
const noNl = json.find((v) => v.sourceVehicleId === "17");
assert.ok(noNl);
assert.equal(noNl.lineCodeRaw, "");

const csv = parseCsvFeed(readFileSync(new URL("feed.csv", dir), "utf8"), now);
assert.ok(csv.length >= 3);
assert.equal(csv[0].sourceVehicleId, "1");
assert.equal(csv[0].lineCodeRaw, "3740");

const log = parseLogFeed(readFileSync(new URL("feed.log", dir), "utf8"), now);
assert.equal(log.length, 3);
assert.deepEqual(log.map((v) => v.sourceVehicleId).sort(), ["1", "21083", "31131"]);
assert.equal(log.find((v) => v.sourceVehicleId === "21083").lineCodeRaw, "639");
console.log("realtime tests passed");
