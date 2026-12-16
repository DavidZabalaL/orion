// npx tsx src/lib/reportes/informe-direccion.check.ts
import assert from "node:assert/strict";
import { armarInformeDireccion } from "./informe-direccion";
import type { EstatusFlota } from "./estatus-flota";
import type { PuntoTendencia } from "./reporte-generado";

const fila = (proyecto: string, disponibles: number, total: number) => ({ proyecto, totalUnidades: total, disponiblesAlCorte: disponibles, noDisponiblesAlCorte: total - disponibles });
const base = {
  hasta: new Date("2026-11-26T18:00:00Z"),
  cuadre: { activas: 10, disponiblesAlCorte: 8, noDisponiblesAlCorte: 2, gpsSinMovimiento: 0, gpsSinReporte: 0 },
  slaPromedio: 86.2,
  presupuestoMes: { asignado: 1000, gastoMes: 600 },
  gastoTotalMes: 600,
  gastoPorCategoriaMes: [
    { categoria: "CASETAS", monto: 100 },
    { categoria: "GASOLINA", monto: 500 },
  ],
  gastoAcumuladoAnio: 5000,
  presupuestoAnual: 0,
  siniestrosAcumuladoAnio: 3,
  filasProyecto: [fila("Corporativo", 1, 2), fila("Michoacán", 7, 8), fila("Sin proyecto", 0, 0)],
  indisponibilidadDetalle: [
    { numeroEconomico: "CR-003", fechaIngresoTaller: new Date("2026-11-16T18:00:00Z") },
    { numeroEconomico: "AR-002", fechaIngresoTaller: null },
  ],
  checklistSemanal: { disponibles: 8, conSemanal: 8, pct: 100 },
  checklistDiario: { diasConCambio: 0, diasConDiario: 0, pct: null },
  apoyosCompras: [{ estatus: "PROGRAMADO", costo: 50 }, { estatus: "PAGADO", costo: 999 }],
  apoyosFinanzas: [],
  ocSinPagar: { total: 0, monto: 0, scSinOdc: 0 },
  presupuestoPorPartida: [],
} as unknown as EstatusFlota;

const punto = (sla: number, semanalPct: number) => ({ sla, semanalPct }) as PuntoTendencia;
const inf = armarInformeDireccion(base, [punto(86.6, 52), punto(89.3, 65)]);

// Indicadores: % de disponibilidad, gasto del mes contra presupuesto mensual, anual sin presupuesto.
assert.equal(inf.indicadores[0], "Flota total: 10 unidades; 8 disponibles y 2 fuera de servicio (80% de disponibilidad).");
assert.match(inf.indicadores[2], /^Gasto de noviembre al día 26: \$600\.00, equivalente al 60% del presupuesto mensual de \$1,000\.00\.$/);
assert.equal(inf.indicadores[3], "Gasto anual acumulado: $5,000.00.");
// Hallazgos: rango de los cortes, proyecto más bajo (sin «Sin proyecto»), partida principal primero, días en taller.
assert.match(inf.hallazgos[0], /osciló entre 86\.6% y 89\.3% en los últimos 2 cortes; Corporativo presenta la menor disponibilidad \(50%\)\.$/);
assert.match(inf.hallazgos[1], /^Gastos: gasolina representó \$500\.00, aproximadamente 83% del gasto del mes\. Le siguen casetas \(\$100\.00\)\.$/);
assert.equal(inf.hallazgos[2], "Mantenimiento: requieren seguimiento CR-003 (10 días) y AR-002.");
assert.match(inf.hallazgos[3], /semanales 100% \(entre 52% y 65% en los últimos 2 cortes\)\.$/);
// Solo la solicitud sin pagar cuenta como pendiente.
assert.match(inf.hallazgos[4], /^Pendientes administrativos: 1 solicitud a Compras y Finanzas por \$50\.00/);
// Acciones: sin checklists ni GPS pendientes no se pide completarlos.
assert.deepEqual(inf.acciones, ["Recuperar las 2 unidades fuera de servicio, especialmente en Corporativo.", "Conciliar la solicitud pendiente con Compras y Finanzas."]);
// Sin cortes guardados no inventa rangos.
assert.doesNotMatch(armarInformeDireccion(base).hallazgos[0], /osciló/);
console.log("informe-direccion: OK");
