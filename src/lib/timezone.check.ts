// Autoverificación de inicioDeSemanaMx. Uso: npx tsx src/lib/timezone.check.ts
import assert from "node:assert/strict";
import { inicioDeSemanaMx } from "./timezone";

const lunes = "2026-11-30T06:00:00.000Z"; // lunes 30-nov 00:00 MX
assert.equal(inicioDeSemanaMx(Date.parse("2026-12-03T16:00:00Z")).toISOString(), lunes); // jueves 10:00 MX
assert.equal(inicioDeSemanaMx(Date.parse("2026-12-07T05:00:00Z")).toISOString(), lunes); // domingo 23:00 MX (en UTC ya es lunes)
assert.equal(inicioDeSemanaMx(Date.parse("2026-11-30T06:30:00Z")).toISOString(), lunes); // lunes 00:30 MX
assert.equal(inicioDeSemanaMx(Date.parse("2026-11-30T05:59:00Z")).toISOString(), "2026-11-23T06:00:00.000Z"); // domingo 23:59 MX
console.log("ok inicioDeSemanaMx");
