// Autoverificación de las fechas de envío y la ventana de datos de los reportes programados. Uso: npx tsx src/lib/bi/ventana-reporte.check.ts
import assert from "node:assert/strict";
import { inicioDelDiaMx, ventanaEnvio, enviosEntre } from "./ventana-reporte";

const d = (iso: string) => new Date(iso);
const isos = (fechas: Date[]) => fechas.map((f) => f.toISOString());

// Medianoche de México (UTC-6): las 23:59 MX siguen siendo el mismo día aunque en UTC ya sea mañana.
assert.equal(inicioDelDiaMx(d("2026-12-14T14:00:00Z")).toISOString(), "2026-12-14T06:00:00.000Z");
assert.equal(inicioDelDiaMx(d("2026-12-15T05:59:59.999Z")).toISOString(), "2026-12-14T06:00:00.000Z");
assert.equal(inicioDelDiaMx(d("2026-12-15T06:00:00Z")).toISOString(), "2026-12-15T06:00:00.000Z");

// Sin incluirHoy: los N días completos anteriores, cerrados ayer 23:59:59.999 MX (a cualquier hora del envío).
const semana = ventanaEnvio(d("2026-12-14T14:00:00Z"), 7, false);
assert.equal(semana.desde.toISOString(), "2026-12-07T06:00:00.000Z");
assert.equal(semana.hasta.toISOString(), "2026-12-14T05:59:59.999Z");
assert.deepEqual(ventanaEnvio(d("2026-12-15T02:00:00Z"), 7, false), semana); // 20:00 MX del mismo lunes
// Con incluirHoy: el último de los N días es hoy, hasta el momento del envío.
const hoyParcial = ventanaEnvio(d("2026-12-15T00:30:00Z"), 1, true); // 18:30 MX del 14
assert.equal(hoyParcial.desde.toISOString(), "2026-12-14T06:00:00.000Z");
assert.equal(hoyParcial.hasta.toISOString(), "2026-12-15T00:30:00.000Z");
assert.equal(ventanaEnvio(d("2026-12-15T00:30:00Z"), 7, true).desde.toISOString(), "2026-12-08T06:00:00.000Z");

const desde = d("2026-09-15T06:00:00Z"); // 15-sep-2026 00:00 MX (martes)

// DIARIO: uno por día a la hora configurada; el de hoy solo si ya pasó la hora.
const diario = { frecuencia: "DIARIO" as const, hora: "08", diaSemana: 1, diaMes: 1 };
assert.deepEqual(isos(enviosEntre(diario, desde, d("2026-09-17T23:00:00Z"))), [
  "2026-09-15T14:00:00.000Z",
  "2026-09-16T14:00:00.000Z",
  "2026-09-17T14:00:00.000Z",
]);
assert.equal(enviosEntre(diario, desde, d("2026-09-17T13:59:00Z")).length, 2);
assert.deepEqual(isos(enviosEntre(diario, d("2026-09-15T15:00:00Z"), d("2026-09-16T23:00:00Z"))), ["2026-09-16T14:00:00.000Z"]);

// SEMANAL: el día de la semana es el de México — lunes 20:00 MX cae en martes UTC.
assert.deepEqual(isos(enviosEntre({ frecuencia: "SEMANAL", hora: "20", diaSemana: 1, diaMes: 1 }, desde, d("2026-10-15T06:00:00Z"))), [
  "2026-09-22T02:00:00.000Z",
  "2026-09-29T02:00:00.000Z",
  "2026-10-06T02:00:00.000Z",
  "2026-10-13T02:00:00.000Z",
]);

// MENSUAL: diaMes 31 sale el último día en los meses más cortos (incluido febrero).
assert.deepEqual(isos(enviosEntre({ frecuencia: "MENSUAL", hora: "08", diaSemana: 0, diaMes: 31 }, desde, d("2027-03-01T06:00:00Z"))), [
  "2026-09-30T14:00:00.000Z",
  "2026-10-31T14:00:00.000Z",
  "2026-11-30T14:00:00.000Z",
  "2026-12-31T14:00:00.000Z",
  "2027-01-31T14:00:00.000Z",
  "2027-02-28T14:00:00.000Z",
]);
assert.deepEqual(isos(enviosEntre({ frecuencia: "MENSUAL", hora: "08", diaSemana: 0, diaMes: 30 }, d("2028-02-01T06:00:00Z"), d("2028-03-31T06:00:00Z"))), [
  "2028-02-29T14:00:00.000Z", // bisiesto
  "2028-03-30T14:00:00.000Z",
]);
// Hora en formato "HH:MM" (reportes de tabla) y el día de inicio incluido.
assert.deepEqual(isos(enviosEntre({ frecuencia: "MENSUAL", hora: "08:00", diaSemana: 0, diaMes: 15 }, desde, d("2026-11-20T06:00:00Z"))), [
  "2026-09-15T14:00:00.000Z",
  "2026-10-15T14:00:00.000Z",
  "2026-11-15T14:00:00.000Z",
]);
assert.deepEqual(enviosEntre({ ...diario, hora: "x" }, desde, d("2026-09-17T23:00:00Z")), []);

console.log("ventana-reporte.check OK");
