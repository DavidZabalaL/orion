// Autoverificación de las reglas de presentación del reporte. Uso: npx tsx src/components/reportes/en-linea/reglas-reporte.check.ts
import assert from "node:assert/strict";
import type { FilaProyectoReporte } from "@/lib/reportes/estatus-flota";
import { columnasGasto, totalFilasProyecto, estadoPresupuesto, cambioMes, fmtCambioMes, fmtPct, fmtMxn, fmtMxnCompacto, fmtValorMes, topeEje } from "./reglas-reporte";

// Las columnas suman el total: mantenimiento junta preventivo + correctivo y el resto va a «otros».
assert.deepEqual(
  columnasGasto([
    { categoria: "GASOLINA", monto: 100 },
    { categoria: "MANTENIMIENTO_PREVENTIVO", monto: 50 },
    { categoria: "MANTENIMIENTO_CORRECTIVO", monto: 25 },
    { categoria: "LLANTAS", monto: 10 },
    { categoria: "VIATICOS_OPERACION", monto: 2 },
    { categoria: "CASETAS", monto: 5 },
  ]),
  { gasolina: 100, casetas: 5, mantenimiento: 75, otros: 12 },
);

const fila = (proyecto: string, presupuestoAnual: number, gastoAcumuladoAnio: number, gasolina: number): FilaProyectoReporte => ({
  proyecto, totalUnidades: 10, disponiblesAlCorte: 8, noDisponiblesAlCorte: 2, slaPromedio: 90,
  gastoPorCategoria: [{ categoria: "GASOLINA", monto: gasolina }], gastoTotal: gasolina,
  presupuestoAnual, gastoAcumuladoAnio, pctPresupuestoAnual: presupuestoAnual > 0 ? (gastoAcumuladoAnio / presupuestoAnual) * 100 : null,
});
const total = totalFilasProyecto([fila("A", 1000, 900, 30), fila("B", 0, 200, 20)]);
assert.equal(total.totalUnidades, 20);
assert.equal(total.disponiblesAlCorte, 16);
assert.equal(total.gasto.gasolina, 50);
assert.equal(total.gastoTotal, 50);
assert.equal(fmtPct(total.pctPresupuestoAnual), "110%"); // 1,100 de 1,000: el total sí se excede aunque A sola no
assert.equal(estadoPresupuesto(total.pctPresupuestoAnual), "excedido");
assert.equal(totalFilasProyecto([]).pctPresupuestoAnual, null);

// Rojo solo arriba de 100 %.
assert.equal(estadoPresupuesto(100), "dentro");
assert.equal(estadoPresupuesto(100.4), "excedido");
assert.equal(estadoPresupuesto(0), "dentro");
assert.equal(estadoPresupuesto(null), null);

// Mes contra mes: mejora según la dirección buena del indicador; sin un mes no hay comparación.
assert.deepEqual(cambioMes({ actual: 95, anterior: 90, mejorSiSube: true }), { diferencia: 5, mejora: true });
assert.equal(cambioMes({ actual: 1200, anterior: 800, mejorSiSube: false })?.mejora, false);
assert.equal(cambioMes({ actual: 700, anterior: 800, mejorSiSube: false })?.mejora, true);
assert.equal(cambioMes({ actual: 3, anterior: 3, mejorSiSube: true })?.mejora, null);
assert.equal(cambioMes({ actual: null, anterior: 800, mejorSiSube: false }), null);

assert.equal(fmtCambioMes(94.2 - 92.1, "pct"), "+2.1 pp");
assert.equal(fmtCambioMes(-1200, "mxn"), "-$1,200");
assert.equal(fmtCambioMes(0, "num"), "0");
assert.equal(fmtPct(87.25), "87.3%");
assert.equal(fmtPct(null), "—");
assert.equal(fmtMxn(1234567.89), "$1,234,568");
assert.equal(fmtMxnCompacto(1234567), "$1.2\u00a0M"); // espacio duro: no se parte en dos renglones
assert.equal(fmtValorMes(null, "mxn"), "—");
assert.equal(fmtValorMes(4, "num"), "4");


// Eje de la tendencia: el tope cubre el máximo con 4 pasos redondos; un SLA nunca pasa de 100.
for (const [max, tope] of [[81.4, 100], [100, 100], [38, 40], [45, 60], [8994, 10000], [7800, 8000], [1000, 1000], [0.3, 0.32], [0, 1], [Number.NaN, 1]] as const) {
  assert.equal(topeEje(max), tope, `topeEje(${max})`);
}

console.log("reglas-reporte.check OK");
