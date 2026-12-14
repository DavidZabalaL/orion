// Autoverificación del agente del reporte en línea (lógica pura, sin BD ni Gemini). Uso: npx tsx src/lib/ai/agente-reporte.check.ts
import assert from "node:assert/strict";
import { obtenerCampo, obtenerDataset } from "@/lib/bi/metadata";
import { construirWhere } from "@/lib/bi/motor-consultas";
import type { EstatusFlota } from "@/lib/reportes/estatus-flota";
import { ORDEN_SECCIONES_DEFAULT } from "@/lib/reportes/estatus-flota-secciones";
import {
  CAMPOS_BI_PERMITIDOS,
  aJsonPlano,
  conConsultasBI,
  contextoDelReporte,
  leerDatosDelReporte,
  planearConsultaBI,
  resumirValores,
  validarEntradaAgente,
  vistaSeccion,
} from "./agente-reporte-datos";

// ── Entrada de la ruta ──
for (const malo of [null, {}, { pregunta: 3 }, { pregunta: "   " }, { pregunta: "x".repeat(501) }, { pregunta: "hola", historial: "no" }, { pregunta: "hola", historial: [{ rol: "sistema", texto: "x" }] }]) {
  assert.equal(validarEntradaAgente(malo).ok, false, JSON.stringify(malo).slice(0, 60));
}
{
  const historial = Array.from({ length: 10 }, (_, i) => ({ rol: i % 2 ? "agente" : "usuario", texto: `t${i}${"y".repeat(3000)}` }));
  const r = validarEntradaAgente({ pregunta: ` ${"x".repeat(500)} `, historial });
  if (!r.ok) throw new Error(r.error);
  assert.equal(r.pregunta.length, 500);
  assert.equal(r.historial.length, 6); // se recorta a los últimos 6, no se rechaza
  assert.ok(r.historial[0].texto.startsWith("t4"));
  assert.equal(r.historial[0].texto.length, 1500);
}

// ── Lista blanca: todo existe en el catálogo BI y nada es dato personal ──
for (const [datasetId, campos] of Object.entries(CAMPOS_BI_PERMITIDOS)) {
  const dataset = obtenerDataset(datasetId);
  assert.ok(dataset, `${datasetId} ya no existe en metadata.ts`);
  for (const id of campos) {
    const campo = obtenerCampo(dataset, id);
    assert.ok(campo, `${datasetId}.${id} ya no existe en metadata.ts`);
    // «cambio/cambiar de operador» nombra la regla del diario, no a una persona.
    assert.doesNotMatch(`${campo.id} ${campo.label}`, /resguard|(?<!cambi(?:o|ar) de )operador|correo|tel[eé]fono|licencia|firma|foto|documento|descripci[oó]n|propietario/i, `${datasetId}.${id}`);
  }
}
for (const fuera of ["operadores", "documentos_operador", "gps_posiciones"]) assert.ok(!(fuera in CAMPOS_BI_PERMITIDOS), fuera);

const periodo = { desde: new Date("2026-12-01T06:00:00.000Z"), hasta: new Date("2026-12-14T05:59:59.999Z") };
const flota = { alcanceProyectoIds: null, periodo };
const rechazada = (args: unknown, ctx: Parameters<typeof planearConsultaBI>[1] = flota) => assert.equal(planearConsultaBI(args, ctx).ok, false, JSON.stringify(args));
rechazada({ dataset: "operadores", agrupar_por: "estatus", metrica: "estatus", agregacion: "conteo" });
rechazada({ dataset: "documentos_operador", agrupar_por: "tipoLicencia", metrica: "tipoLicencia", agregacion: "conteo" });
rechazada({ dataset: "unidades", agrupar_por: "resguardante", metrica: "resguardante", agregacion: "conteo" });
rechazada({ dataset: "unidades", agrupar_por: "proyecto", metrica: "proyecto", agregacion: "conteo", filtros: [{ campo: "resguardante", valores: ["Juan"] }] });
rechazada({ dataset: "mantenimiento", agrupar_por: "descripcion", metrica: "costo", agregacion: "suma" });
rechazada({ dataset: "unidades", agrupar_por: "proyecto", metrica: "kmOficial", agregacion: "suma" }); // km oficial solo se promedia
rechazada({ dataset: "presupuesto_partida", agrupar_por: "categoria", metrica: "gastoReal", agregacion: "suma", comparar_con: "proyecto" });
rechazada({ dataset: "gasto_combinado", agrupar_por: "proyecto", metrica: "costo", agregacion: "suma", desde: "2026-13-01" });
rechazada({ dataset: "gasto_combinado", agrupar_por: "proyecto", metrica: "costo", agregacion: "suma", desde: "2026-12-10", hasta: "2026-12-01" });
rechazada({ dataset: 'gasto_combinado"; DROP TABLE "Unidad', agrupar_por: "proyecto", metrica: "costo", agregacion: "suma" });
rechazada({ dataset: "gasto_combinado", agrupar_por: 'proyecto" OR 1=1', metrica: "costo", agregacion: "suma" });

// ── Alcance forzado ──
{
  // Pedir otro proyecto solo acota DENTRO del alcance: el resultado sale vacío, nunca de Monterrey.
  const alcance = ["p-tam", "p-cdmx"];
  const r = planearConsultaBI(
    { dataset: "gasto_combinado", agrupar_por: "partida", metrica: "costo", agregacion: "suma", filtros: [{ campo: "proyecto", valores: ["Monterrey Norte"] }, { campo: "partida", valores: ["gasolina"] }] },
    { alcanceProyectoIds: alcance, periodo },
  );
  if (!r.ok) throw new Error(r.error);
  const where = construirWhere(r.plan.dataset, r.plan.filtros, [r.plan.condicion]);
  assert.ok(where.text.includes(`gc."proyectoId" IN ($1,$2)`), where.text);
  assert.deepEqual(where.values.slice(0, 2), alcance);
  assert.ok(where.text.includes(`gc."fecha" BETWEEN $3 AND $4`), where.text);
  assert.deepEqual(where.values.slice(2, 4), [periodo.desde, periodo.hasta]); // sin rango pedido = periodo del reporte
  assert.deepEqual(where.values.slice(4), ["Monterrey Norte", "GASOLINA"]); // etiqueta «gasolina» → valor del catálogo
  assert.ok(r.plan.llave.startsWith("p-cdmx,p-tam|")); // la caché distingue el alcance ya resuelto
}
{
  // Toda la flota: sin condición de proyecto; un dataset sin fecha no se acota por periodo.
  const r = planearConsultaBI({ dataset: "unidades", agrupar_por: "tipoVehiculo", metrica: "rendimientoReal", agregacion: "promedio" }, flota);
  if (!r.ok) throw new Error(r.error);
  assert.equal(construirWhere(r.plan.dataset, r.plan.filtros, [r.plan.condicion]).text, "");
  assert.equal(r.plan.periodo, "dato actual (sin fecha)");
}
{
  // Rango pedido explícito, en días de México; presupuesto (mensual) también se acota.
  const r = planearConsultaBI({ dataset: "presupuesto_partida", agrupar_por: "categoria", metrica: "gastoReal", agregacion: "suma", comparar_con: "montoPresupuestado", desde: "2026-11-01", hasta: "2026-11-30" }, { alcanceProyectoIds: ["p-tam"], periodo });
  if (!r.ok) throw new Error(r.error);
  const where = construirWhere(r.plan.dataset, r.plan.filtros, [r.plan.condicion]);
  assert.ok(where.text.includes(`pp."proyectoId" IN ($1)`) && where.text.includes("make_timestamp"), where.text);
  assert.deepEqual(where.values, ["p-tam", new Date("2026-11-01T06:00:00.000Z"), new Date("2026-12-01T05:59:59.999Z")]);
  assert.equal(r.plan.periodo, "2026-11-01 a 2026-11-30");
}
// Alcance []: no hay plan (no se consulta nada) y la herramienta ni se ofrece.
assert.equal(conConsultasBI({ alcanceProyectoIds: [] }), false);
assert.equal(conConsultasBI({ alcanceProyectoIds: null }), true);
rechazada({ dataset: "gasto_combinado", agrupar_por: "proyecto", metrica: "costo", agregacion: "suma" }, { alcanceProyectoIds: [], periodo });

// ── Foto: sin datos personales, solo secciones visibles y bloques de la página ──
const NOMBRE = "Juan Pérez";
const unidad = { numeroEconomico: "TAM-01", vehiculo: "Toyota Hilux", proyecto: "Tampico", detalle: "2 día(s): 05/12, 06/12" };
function bloque(proyectoLabel: string): EstatusFlota {
  return {
    proyectoLabel,
    ...periodo,
    slaPromedio: 91.5,
    unidadesDisponibles: 2,
    unidadesNoDisponibles: 1,
    totalUnidades: 3,
    porEstatus: [{ estatus: "ACTIVO", cantidad: 3 }],
    porMotivo: [{ motivo: "MANTENIMIENTO", cantidad: 1 }],
    indisponibilidadDetalle: [
      { numeroEconomico: "TAM-02", vehiculo: "Nissan NP300", tipoVehiculo: "CAMIONETA", proyecto: "Tampico", motivo: "MANTENIMIENTO", motivoDetalle: `Lo dejó ${NOMBRE}`, tipoMantenimiento: "MANTENIMIENTO_CORRECTIVO", fechaIngresoTaller: new Date("2026-12-05T03:00:00.000Z"), fechaEstimadaSalida: null, costoMantenimiento: 4500 },
    ],
    proximosServicios: [],
    flotaPorProyecto: [{ proyecto: "Tampico", porTipo: { CAMIONETA: 3 }, total: 3 }],
    gastoTotal: 1000,
    gastoPorCategoria: [{ categoria: "GASOLINA", monto: 1000 }],
    gastoTotalMes: 1000,
    gastoPorCategoriaMes: [],
    presupuestoMes: { anio: 2026, mes: 12, asignado: 5000, gastoMes: 1000 },
    presupuestoAnual: 60000,
    gastoAcumuladoAnio: 30000,
    gastoPorCategoriaAnio: [],
    totalChecklists: 5,
    checklistsPromedioDiario: 0.4,
    unidadesMovieron: 2,
    unidadesConChecklistDiario: 1,
    unidadesConChecklistDiarioTotal: 1,
    pctChecklistDiario: 50,
    unidadesConChecklistSemanal: 1,
    unidadesConChecklistSemanalTotal: 1,
    pctChecklistSemanal: 50,
    siniestrosPeriodo: 1,
    siniestrosAcumuladoAnio: 2,
    siniestrosDetalle: [{ id: "s1", folio: "SIN-1", numeroEconomico: "TAM-03", vehiculo: null, proyecto: "Tampico", fecha: periodo.desde, tipo: "COLISION", estatus: "ABIERTO", costo: 12000, descripcion: `Choque; manejaba ${NOMBRE}` }],
    apoyosCompras: [
      { id: "a1", numeroEconomico: null, vehiculo: null, proyecto: "Tampico", departamento: "Compras", categoria: "LLANTAS", fecha: periodo.desde, costo: 800, descripcion: `Reembolso a ${NOMBRE}`, proveedor: "Llantera del Golfo", servicio: "Cambio de llantas", estatus: "PENDIENTE_DE_PAGO", sc: "SC-1", odc: null, fechaPago: null },
    ],
    apoyosFinanzas: [],
    apoyosOtros: [],
    totalApoyosCompras: 800,
    totalApoyosFinanzas: 0,
    camposExtra: [
      { datasetId: "unidades", campoId: "resguardante", datasetLabel: "Inventario de unidades", campoLabel: "Resguardante", tipoVisualizacion: "barras", periodoAcotado: false, filas: [{ label: NOMBRE, valor: 2 }] },
      { datasetId: "gasto_combinado", campoId: "costo", datasetLabel: "Gasto total", campoLabel: "Costo", tipoVisualizacion: "kpi", periodoAcotado: true, valorKpi: 1000, sufijo: " MXN" },
    ],
    checklistsPendientes: { diarios: [unidad], semanales: [] },
    checklistsRealizados: { diarios: [], semanales: [unidad] },
    gpsSinReporte: [],
    gpsSinMovimiento: [unidad],
    resumenTexto: ["3 unidades activas"],
    filasProyecto: [],
    cuadre: { registradas: 3, bajas: 0, activas: 3, disponiblesAlCorte: 2, noDisponiblesAlCorte: 1, gpsMovieron: 2, gpsSinMovimiento: 1, gpsSinReporte: 0, notas: [] },
    presupuestoPorPartida: [{ categoria: "GASOLINA", presupuestoAnual: 0, ejercido: 1000, pct: null }],
    ocSinPagar: { total: 1, monto: 800, porEstatus: [{ estatus: "PENDIENTE_DE_PAGO", cantidad: 1, monto: 800 }], scSinOdc: 1, items: [] },
    checklistDiario: { diasConCambio: 4, diasConDiario: 3, pct: 75 },
    checklistSemanal: { disponibles: 2, conSemanal: 1, pct: 50 },
    movimientoSinTurno: [unidad],
    mesVsMes: null,
  };
}
{
  const b = bloque("General");
  const todo = JSON.stringify(aJsonPlano(Object.fromEntries(ORDEN_SECCIONES_DEFAULT.map((s) => [s, vistaSeccion(s, b)]))));
  assert.ok(!todo.includes("Juan"), "un texto libre con nombres llegó al modelo");
  assert.ok(todo.includes("Llantera del Golfo") && todo.includes("Gasto total · Costo")); // lo permitido sí llega
  assert.ok(todo.includes(`"fechaIngresoTaller":"2026-12-04"`), "fechas como día de México, no ISO en UTC");
}
{
  const ctx = contextoDelReporte({
    ...periodo,
    recalculado: false,
    config: { nombre: "QA", ordenSecciones: ORDEN_SECCIONES_DEFAULT, seccionesOcultas: ["siniestros"], incluirGeneral: false, alcanceProyectoIds: ["p-tam"] },
    datos: { ...periodo, general: bloque("General"), porProyecto: [bloque("Tampico")] },
  });
  assert.deepEqual([...ctx.bloques.keys()], ["Tampico"]); // sin General si la página no lo muestra
  assert.ok(!ctx.secciones.includes("siniestros") && !ctx.secciones.includes("indicadoresDashboard"));
  assert.equal(leerDatosDelReporte({ secciones: ["siniestros"] }, ctx).ok, false);
  assert.equal(leerDatosDelReporte({ secciones: ["disponibilidad"], bloque: "General" }, ctx).ok, false);
  const lectura = leerDatosDelReporte({ secciones: ["disponibilidad", "presupuestoPartidas"], bloque: "" }, ctx);
  if (!lectura.ok) throw new Error(lectura.error);
  assert.equal(lectura.datos.bloque, "Tampico");
}

// ── Totales para el modelo ──
assert.deepEqual(resumirValores([3, 1, 2], "conteo"), { total: 6, mediana: 2, minimo: 1, maximo: 3 });
assert.deepEqual(resumirValores([4, 1, 2, 3], "promedio"), { mediana: 2.5, minimo: 1, maximo: 4 });
assert.deepEqual(resumirValores([], "suma"), { total: 0, mediana: null, minimo: null, maximo: null });

console.log("agente-reporte.check OK");
