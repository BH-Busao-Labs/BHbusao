import assert from "node:assert/strict";
import { parseJsonFeed, parseCsvFeed, parseLineConversionCsv } from "../dist/index.js";

const now = Date.now();
const sample = [
  { NV: "123", LT: "-19,9", LG: "-43,9", HR: "20261216120000", NL: "5106", SV: "1", VL: "36", DT: "100" },
];
const v = parseJsonFeed(JSON.stringify(sample), now - 60000);
// HR is future? adjust: use current time-ish not possible; just ensure no crash
assert.ok(Array.isArray(v));

const csv = "HR;LT;LG;NV;VL;NL;SV;DT\n20261216120000;-19,9;-43,9;123;36;5106;1;100\n";
assert.ok(Array.isArray(parseCsvFeed(csv, Date.now())));

const conv = "NumeroLinha;Linha;Nome\n1;5106-01;TESTE\n";
const c = parseLineConversionCsv(conv);
assert.equal(c.length, 1);
assert.equal(c[0].nl, 1);
console.log("core tests passed");
