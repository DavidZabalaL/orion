// Autoverificación de la lógica pura del reporte de Estatus de flota. Uso: npx tsx src/lib/reportes/estatus-flota-resumen.check.ts
import assert from "node:assert/strict";
import {
  SIN_PROYECTO,
  armarFilasProyecto,
  armarMesVsMes,
  armarOcSinPagar,
  armarPresupuestoPorPartida,
  armarResumenTexto,
  cumplimientoDiario,
  cumplimientoSemanal,
  detalleDias,
  estadoAlCorte,
  etiquetaMes,
  fmtDiaHoraMx,
  mesYAnioDeCorte,
  mesesCompletos,
  notasCuadre,
  porCategoria,
  porcentaje,
  promedioSla,
  sumaMontos,
  type ValoresMes,
} from "./estatus-flota-resumen";
import type { OcSinPagarItem } from "./estatus-flota";

const d = (s: string) => new Date(s);
const cerca = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.005, `${a} ≠ ${b}`);

// Porcentajes SIN tope; null sin base.
assert.equal(porcentaje(250, 100), 250);
assert.equal(porcentaje(1, 3), 33);
assert.equal(porcentaje(2, 3, 1), 66.7);
assert.equal(porcentaje(1001, 1000, 1), 100.1);
assert.equal(porcentaje(0, 5), 0);
assert.equal(porcentaje(5, 0), null);
assert.equal(promedioSla([100, 57.2, null]), 78.6);
assert.equal(promedioSla([null]), null);

// Disponibilidad al corte: el periodo que cubre el instante (desde incluido, hasta excluido); sin periodo, nada.
const periodos = [
  { numeroEconomico: "A", disponible: false, motivo: "MANTENIMIENTO" as const, motivoDetalle: null, desde: d("2026-12-10T12:00Z"), hasta: null },
  { numeroEconomico: "A", disponible: true, motivo: null, motivoDetalle: null, desde: d("2026-09-01T06:00Z"), hasta: d("2026-12-10T12:00Z") },
];
assert.equal(estadoAlCorte(periodos, d("2026-12-14T05:59:59.999Z")).get("A")?.disponible, false);
assert.equal(estadoAlCorte(periodos, d("2026-12-10T12:00Z")).get("A")?.disponible, false);
assert.equal(estadoAlCorte(periodos, d("2026-11-30T23:59:59.999Z")).get("A")?.disponible, true);
assert.equal(estadoAlCorte(periodos, d("2026-08-01T00:00Z")).has("A"), false);

// Meses completos (límites UTC): el mes cuenta si terminó en o antes de `hasta`; nunca el mes en curso.
const nov = mesesCompletos(d("2026-12-14T05:59:59.999Z"));
assert.equal(nov.actual.etiqueta, "noviembre 2026");
assert.equal(nov.anterior.etiqueta, "octubre 2026");
assert.equal(nov.actual.desde.toISOString(), "2026-11-01T00:00:00.000Z");
assert.equal(nov.actual.hasta.toISOString(), "2026-11-30T23:59:59.999Z");
assert.equal(nov.anterior.desde.toISOString(), "2026-10-01T00:00:00.000Z");
assert.equal(nov.anterior.hasta.toISOString(), "2026-10-31T23:59:59.999Z");
assert.equal(mesesCompletos(d("2026-12-01T05:59:59.999Z")).actual.etiqueta, "noviembre 2026"); // cron del 1-dic (fin del 30-nov MX)
assert.equal(mesesCompletos(d("2026-11-30T23:59:59.999Z")).actual.etiqueta, "noviembre 2026"); // terminó justo en `hasta`
assert.equal(mesesCompletos(d("2026-11-30T18:00Z")).actual.etiqueta, "octubre 2026"); // noviembre aún en curso
const enero = mesesCompletos(d("2027-01-10T12:00Z"));
assert.deepEqual([enero.actual.etiqueta, enero.anterior.etiqueta], ["diciembre 2026", "noviembre 2026"]);
assert.equal(enero.actual.hasta.toISOString(), "2026-12-31T23:59:59.999Z");
assert.deepEqual([mesesCompletos(d("2027-02-01T00:00Z")).actual.etiqueta, mesesCompletos(d("2027-02-01T00:00Z")).anterior.etiqueta], ["enero 2027", "diciembre 2026"]);

// Mes en curso y año por la fecha de México de `hasta`: el corte de fin de mes (05:59Z del día siguiente) no salta de mes ni de año.
const finNov = mesYAnioDeCorte(d("2026-12-01T05:59:59.999Z"));
assert.deepEqual([etiquetaMes(finNov.inicioMes), finNov.mes, finNov.anio], ["noviembre 2026", 11, 2026]);
assert.equal(finNov.inicioMes.toISOString(), "2026-11-01T00:00:00.000Z");
const finAnio = mesYAnioDeCorte(d("2027-01-01T05:59:59.999Z"));
assert.deepEqual([finAnio.anio, finAnio.mes, etiquetaMes(finAnio.inicioMes)], [2026, 12, "diciembre 2026"]);
assert.equal(finAnio.inicioAnio.toISOString(), "2026-01-01T00:00:00.000Z");
assert.equal(etiquetaMes(mesYAnioDeCorte(d("2026-12-01T06:00Z")).inicioMes), "diciembre 2026"); // 00:00 MX del 1-dic
assert.equal(mesYAnioDeCorte(d("2026-12-14T05:59:59.999Z")).mes, 12);
// …y mes contra mes da lo mismo que antes en esos cortes.
const cortesFin = [mesesCompletos(d("2026-12-01T05:59:59.999Z")), mesesCompletos(d("2027-01-01T05:59:59.999Z"))];
assert.deepEqual(cortesFin.map((m) => [m.actual.etiqueta, m.anterior.etiqueta]), [["noviembre 2026", "octubre 2026"], ["diciembre 2026", "noviembre 2026"]]);

// Gasto por partida: suma, quita ≤ 0 y ordena de mayor a menor.
assert.deepEqual(porCategoria([
  { categoria: "GASOLINA", monto: 100 }, { categoria: "CASETAS", monto: 300 }, { categoria: "GASOLINA", monto: 250 }, { categoria: "LLANTAS", monto: 0 },
]), [{ categoria: "GASOLINA", monto: 350 }, { categoria: "CASETAS", monto: 300 }]);

// Filas por proyecto: suman los totales del alcance; «Sin proyecto» al final; sin filas vacías; % sin tope.
const gasto = [
  { proyectoId: "A", categoria: "GASOLINA" as const, periodo: 100, anio: 1000 },
  { proyectoId: "A", categoria: "CASETAS" as const, periodo: 50.1, anio: 200 },
  { proyectoId: "B", categoria: "MANTENIMIENTO_PREVENTIVO" as const, periodo: 0, anio: 300 },
  { proyectoId: null, categoria: "ESTACIONAMIENTO" as const, periodo: 30.2, anio: 30.2 },
];
const unidades = [
  { proyectoId: "A", disponible: true, sla: 100 }, { proyectoId: "A", disponible: true, sla: 80 }, { proyectoId: "A", disponible: false, sla: null },
  { proyectoId: "B", disponible: true, sla: 50 }, { proyectoId: null, disponible: true, sla: null },
];
const presupuesto = [{ proyectoId: "A", monto: 600 }, { proyectoId: "A", monto: 400 }, { proyectoId: "B", monto: 200 }];
const filas = armarFilasProyecto({
  proyectos: [{ id: "B", nombre: "SYM-284 Puebla" }, { id: "A", nombre: "SYM-110 Chiapas" }, { id: "C", nombre: "Cerrado" }],
  unidades, gasto, presupuesto,
});
assert.deepEqual(filas.map((f) => f.proyecto), ["SYM-110 Chiapas", "SYM-284 Puebla", SIN_PROYECTO]);
assert.equal(sumaMontos(filas.map((f) => ({ monto: f.totalUnidades }))), unidades.length);
assert.equal(sumaMontos(filas.map((f) => ({ monto: f.disponiblesAlCorte }))), 4);
assert.ok(filas.every((f) => f.totalUnidades === f.disponiblesAlCorte + f.noDisponiblesAlCorte));
cerca(sumaMontos(filas.map((f) => ({ monto: f.gastoTotal }))), sumaMontos(porCategoria(gasto.map((g) => ({ categoria: g.categoria, monto: g.periodo })))));
cerca(sumaMontos(filas.map((f) => ({ monto: f.gastoAcumuladoAnio }))), 1530.2);
assert.equal(sumaMontos(filas.map((f) => ({ monto: f.presupuestoAnual }))), 1200);
assert.deepEqual(filas.map((f) => f.pctPresupuestoAnual), [120, 150, null]);
assert.deepEqual(filas.map((f) => f.slaPromedio), [90, 50, null]);
assert.deepEqual(filas[1].gastoPorCategoria, []);
// El único proyecto del alcance siempre tiene su fila, aunque no tenga nada.
assert.deepEqual(armarFilasProyecto({ proyectos: [{ id: "C", nombre: "Cerrado" }], unidades: [], gasto: [], presupuesto: [] }).map((f) => [f.proyecto, f.pctPresupuestoAnual]), [["Cerrado", null]]);

// Presupuesto por partida: gasto sin presupuesto (pct null), presupuesto sin gasto (0) y sin tope.
assert.deepEqual(
  armarPresupuestoPorPartida([{ categoria: "GASOLINA", monto: 1000 }, { categoria: "TENENCIA", monto: 500 }], [{ categoria: "GASOLINA", monto: 1500 }, { categoria: "LLANTAS", monto: 200 }]),
  [
    { categoria: "GASOLINA", presupuestoAnual: 1000, ejercido: 1500, pct: 150 },
    { categoria: "TENENCIA", presupuestoAnual: 500, ejercido: 0, pct: 0 },
    { categoria: "LLANTAS", presupuestoAnual: 0, ejercido: 200, pct: null },
  ]
);

// OC sin pagar: conteos por estatus (orden del flujo) y SC sin ODC.
const oc = (estatus: OcSinPagarItem["estatus"], costo: number, sc: string | null, odc: string | null): OcSinPagarItem =>
  ({ id: `${estatus}-${costo}`, proyecto: null, numeroEconomico: null, categoria: "REFACCIONES", estatus, sc, odc, proveedor: null, fecha: d("2026-12-01"), costo });
const ocs = armarOcSinPagar([oc("REALIZADO", 100, "SC1", "ODC1"), oc("PROGRAMADO", 50, "SC2", null), oc("REALIZADO", 25, null, "ODC3"), oc("PENDIENTE_DE_PAGO", 10, "SC4", null)]);
assert.equal(ocs.total, 4);
assert.equal(ocs.monto, 185);
assert.equal(ocs.scSinOdc, 2);
assert.deepEqual(ocs.porEstatus, [
  { estatus: "PROGRAMADO", cantidad: 1, monto: 50 },
  { estatus: "REALIZADO", cantidad: 2, monto: 125 },
  { estatus: "PENDIENTE_DE_PAGO", cantidad: 1, monto: 10 },
]);

// Checklists: diario sobre días con cambio de operador; semanal sobre disponibles al corte.
assert.deepEqual(cumplimientoDiario([{ conDiario: true }, { conDiario: false }, { conDiario: true }]), { diasConCambio: 3, diasConDiario: 2, pct: 67 });
assert.deepEqual(cumplimientoDiario([]), { diasConCambio: 0, diasConDiario: 0, pct: null });
assert.deepEqual(cumplimientoSemanal(["A", "B", "C", "D"], new Set(["A", "C", "X"])), { disponibles: 4, conSemanal: 2, pct: 50 });

// Mes contra mes: null si el mes anterior no tiene datos; mantenimiento = preventivo + correctivo.
const vacio: ValoresMes = { sla: null, gasto: [], siniestros: 0, pctDiario: null, pctSemanal: null };
const conDatos: ValoresMes = {
  sla: 91.5,
  gasto: [{ categoria: "GASOLINA", monto: 1000 }, { categoria: "MANTENIMIENTO_PREVENTIVO", monto: 300 }, { categoria: "MANTENIMIENTO_CORRECTIVO", monto: 200 }, { categoria: "LLANTAS", monto: 50 }],
  siniestros: 2, pctDiario: 40, pctSemanal: 75,
};
assert.equal(armarMesVsMes(nov, conDatos, vacio), null);
const mvm = armarMesVsMes(nov, vacio, conDatos)!;
assert.equal(mvm.mesActual.etiqueta, "noviembre 2026");
assert.deepEqual(mvm.filas.map((f) => [f.indicador, f.anterior]), [
  ["SLA promedio", 91.5], ["Gasto total", 1550], ["Gasolina", 1000], ["Casetas", 0],
  ["Mantenimiento (preventivo y correctivo)", 500], ["Siniestros", 2], ["Checklist diario", 40], ["Checklist semanal", 75],
]);
assert.ok(mvm.filas.find((f) => f.indicador === "SLA promedio")!.mejorSiSube);
assert.ok(!mvm.filas.find((f) => f.indicador === "Gasto total")!.mejorSiSube);

// Texto de días y horas (hora de México).
assert.equal(detalleDias(["2026-12-07", "2026-12-10"]), "2 día(s): 07/12, 10/12");
assert.equal(fmtDiaHoraMx(d("2026-12-01T18:30Z")), "01/12 12:30");

// Notas del cuadre: el caso de Chiapas que nadie entendía.
const cuadre = { registradas: 16, bajas: 2, activas: 14, disponiblesAlCorte: 11, noDisponiblesAlCorte: 3, gpsMovieron: 12, gpsSinMovimiento: 0, gpsSinReporte: 2 };
const base = {
  cuadre,
  porMotivo: [{ motivo: "OTRO" as const, cantidad: 1 }, { motivo: "MANTENIMIENTO" as const, cantidad: 2 }],
  slaPromedio: 78.6,
  desde: d("2026-12-01T06:00Z"),
  hasta: d("2026-12-08T05:59:59.999Z"),
  checklistDiario: { diasConCambio: 9, diasConDiario: 5 },
  checklistSemanal: { disponibles: 11, conSemanal: 8 },
  filasProyecto: filas,
};
assert.deepEqual(notasCuadre(base), [
  "14 unidades activas = 11 disponibles + 3 no disponibles al corte (mantenimiento: 2, otro: 1)",
  "No se cuentan 2 unidades dadas de baja",
  "SLA del periodo 78.6 %: promedio del tiempo disponible de cada unidad del 01/12 al 07/12; el conteo de unidades es la foto del 07/12",
  "GPS: 12 se movieron + 0 sin movimiento + 2 sin reporte = 14",
  "Checklist semanal: 8 de 11 disponibles (las no disponibles no cuentan)",
  "Checklist diario: 5 de 9 días con cambio de operador tuvieron diario",
  "Por proyecto: las unidades cuentan en su proyecto actual; cada gasto, una sola vez, en el proyecto registrado en el gasto o, si no tiene, en el de la unidad en la fecha del gasto",
  "Gasto sin proyecto: $30.20 en el periodo y $30.20 en el año (sin proyecto en el registro ni historial de la unidad en esa fecha)",
]);
const notasMin = notasCuadre({ ...base, cuadre: { ...cuadre, bajas: 1 }, slaPromedio: null, checklistDiario: { diasConCambio: 0, diasConDiario: 0 }, filasProyecto: filas.slice(0, 1) });
assert.ok(notasMin.includes("No se cuenta 1 unidad dada de baja"));
assert.ok(!notasMin.some((n) => n.startsWith("SLA")));
assert.ok(notasMin.some((n) => n.startsWith("Checklist diario: sin cambios de operador")));
assert.ok(!notasMin.some((n) => n.startsWith("Por proyecto") || n.startsWith("Gasto sin proyecto")));

// Resumen: de 3 a 6 viñetas; «excedido» solo arriba de 100 %.
const resumenBase = {
  cuadre, slaPromedio: 78.6, hasta: base.hasta, gastoTotal: 1000, gastoPorCategoria: [{ categoria: "GASOLINA" as const, monto: 600 }, { categoria: "CASETAS" as const, monto: 400 }],
  anio: 2026, presupuestoAnual: 1000, gastoAcumuladoAnio: 1000,
  presupuestoPorPartida: [{ categoria: "GASOLINA" as const, presupuestoAnual: 500, ejercido: 700, pct: 140 }, { categoria: "CASETAS" as const, presupuestoAnual: 500, ejercido: 300, pct: 60 }],
  checklistDiario: { diasConCambio: 9, diasConDiario: 5, pct: 56 }, checklistSemanal: { disponibles: 11, conSemanal: 8, pct: 73 },
  movimientoSinTurno: 3, ocSinPagar: { total: 538, monto: 1_234_567.8, scSinOdc: 12 },
};
const resumen = armarResumenTexto(resumenBase);
assert.deepEqual(resumen, [
  "11 de 14 unidades activas disponibles al 07/12; SLA del periodo 78.6 %.",
  "Gasto del periodo $1,000.00; la partida principal es Gasolina con $600.00 (60 %).",
  "Presupuesto 2026: ejercido $1,000.00 de $1,000.00 (100 %); partida excedida: Gasolina.",
  "Checklist diario 56 % (5 de 9 días con cambio de operador); semanal 73 % (8 de 11 disponibles).",
  "Alertas: 3 unidades con movimiento sin turno; 2 unidades sin movimiento GPS (2 sin reporte).",
  "538 OC sin pagar por $1,234,567.80; 12 con SC sin ODC.",
]);
assert.ok(armarResumenTexto({ ...resumenBase, gastoAcumuladoAnio: 1001 })[2].includes("(100.1 %), excedido"));
const minimo = armarResumenTexto({
  ...resumenBase,
  cuadre: { ...cuadre, activas: 0, disponiblesAlCorte: 0, noDisponiblesAlCorte: 0, gpsMovieron: 0, gpsSinReporte: 0 },
  gastoTotal: 0, gastoPorCategoria: [], presupuestoAnual: 0, gastoAcumuladoAnio: 0, presupuestoPorPartida: [],
  checklistDiario: { diasConCambio: 0, diasConDiario: 0, pct: null }, checklistSemanal: { disponibles: 0, conSemanal: 0, pct: null },
  movimientoSinTurno: 0, ocSinPagar: { total: 0, monto: 0, scSinOdc: 0 },
});
assert.deepEqual(minimo, [
  "Sin unidades activas en el alcance.",
  "Sin gasto registrado en el periodo.",
  "Checklist diario: sin cambios de operador en el periodo; semanal: sin unidades disponibles.",
]);

console.log("ok estatus-flota-resumen");
