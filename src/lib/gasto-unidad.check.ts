// Autoverificación de la atribución de gasto a proyecto. Uso: npx tsx src/lib/gasto-unidad.check.ts
import assert from "node:assert/strict";
import { proyectoDeRegistro, type PeriodoProyecto } from "./gasto-unidad";

const d = (s: string) => new Date(s);
const periodos: PeriodoProyecto[] = [
  { proyectoId: "NORTE", fechaInicio: d("2026-11-01"), fechaFin: null },
  { proyectoId: "CENTRO", fechaInicio: d("2026-08-18"), fechaFin: d("2026-09-01") },
  { proyectoId: "NORTE", fechaInicio: d("2026-09-01"), fechaFin: d("2026-10-01") },
];

// 1-2. El proyecto propio del registro (reportante o histórico del gasto) manda sobre el periodo.
assert.equal(proyectoDeRegistro(d("2026-11-15"), "OTRO", periodos), "OTRO");
// 3. Sin propio: el periodo que cubre la fecha (inicio incluido, fin excluido, fin null = abierto).
assert.equal(proyectoDeRegistro(d("2026-08-18"), null, periodos), "CENTRO");
assert.equal(proyectoDeRegistro(d("2026-08-31T23:59:59Z"), undefined, periodos), "CENTRO");
assert.equal(proyectoDeRegistro(d("2026-09-01"), null, periodos), "NORTE");
assert.equal(proyectoDeRegistro(d("2027-03-01"), null, periodos), "NORTE");
// 4. Fuera de todo periodo (antes del historial o en un hueco): sin proyecto, nunca el actual.
assert.equal(proyectoDeRegistro(d("2026-08-01"), null, periodos), null);
assert.equal(proyectoDeRegistro(d("2026-10-15"), null, periodos), null);
assert.equal(proyectoDeRegistro(d("2026-10-15"), null, []), null);
console.log("ok proyectoDeRegistro");
