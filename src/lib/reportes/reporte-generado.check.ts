// Autoverificación de la lógica pura de las fotos del reporte. Uso: npx tsx src/lib/reportes/reporte-generado.check.ts
import assert from "node:assert/strict";
import { nuevoTokenReporte, revivirFechas, leerConfigReporteGenerado, agruparTendencia } from "@/lib/reportes/reporte-generado";

const token = nuevoTokenReporte();
assert.match(token, /^[A-Za-z0-9_-]{32}$/);
assert.notEqual(token, nuevoTokenReporte());

const original = { desde: new Date("2026-12-07T06:00:00.000Z"), lista: [{ fecha: new Date("2026-12-01T18:30:00.000Z"), texto: "2026-12-01" }], n: 3 };
const vuelta = revivirFechas<typeof original>(JSON.parse(JSON.stringify(original)));
assert.ok(vuelta.desde instanceof Date && vuelta.desde.getTime() === original.desde.getTime());
assert.ok(vuelta.lista[0].fecha instanceof Date);
assert.equal(vuelta.lista[0].texto, "2026-12-01"); // un día suelto sigue siendo texto
assert.equal(vuelta.n, 3);

// Sin alcance guardado no se concede ninguno; null explícito = toda la flota.
assert.deepEqual(leerConfigReporteGenerado({}).alcanceProyectoIds, []);
assert.equal(leerConfigReporteGenerado({ alcanceProyectoIds: null }).alcanceProyectoIds, null);
assert.deepEqual(leerConfigReporteGenerado({ alcanceProyectoIds: ["a", 1] }).alcanceProyectoIds, ["a"]);
assert.equal(leerConfigReporteGenerado({ incluirGeneral: false }).incluirGeneral, false);
assert.ok(!leerConfigReporteGenerado({ ordenSecciones: ["inventada"] }).ordenSecciones.includes("inventada" as never));

// Tendencia: una lista por bloque, en el orden en que llegan las fotos (cronológico).
const punto = (token: string, sla: number | null) => ({ token, desde: new Date(0), hasta: new Date(0), sla, gasto: 1, ocMonto: null, diarioPct: null, semanalPct: null, disponibles: 3 });
const tendencia = agruparTendencia([
  { clave: "general", ...punto("a", 80) },
  { clave: "SYM-293 Chiapas", ...punto("a", 70) },
  { clave: "general", ...punto("b", null) },
]);
assert.deepEqual(Object.keys(tendencia).sort(), ["SYM-293 Chiapas", "general"]);
assert.deepEqual(tendencia.general.map((p) => [p.token, p.sla]), [["a", 80], ["b", null]]);
assert.ok(!("clave" in tendencia.general[0]));
assert.deepEqual(agruparTendencia([]), {});

console.log("reporte-generado.check OK");
