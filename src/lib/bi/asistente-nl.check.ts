// Autoverificación de la lógica pura del Asistente de cruces. Uso: npx tsx src/lib/bi/asistente-nl.check.ts
import assert from "node:assert/strict";
import { SENTINEL_MES_ACTUAL, SENTINEL_MES_ANTERIOR } from "./metadata";
import { obtenerMetricaAsistente } from "./asistente-catalogo";
import { PASOS_INICIALES, armarConfig, interpretarPregunta, pasosDesdeConfig, periodosDe, ultimosMeses, type PasosAsistente } from "./asistente-nl";

const hoy = "2026-12-01";
const proyectos = [
  { id: "p-tam", nombre: "Tamaulipas" },
  { id: "p-qro", nombre: "Querétaro" },
];
const ok = (r: ReturnType<typeof interpretarPregunta>) => {
  assert.ok(r.ok, r.ok ? "" : r.mensaje);
  return r;
};

// Filas por unidad, métrica del catálogo, proyecto por nombre (sin importar mayúsculas/acentos) y mes anterior.
{
  const r = ok(
    interpretarPregunta(
      { datasetId: "combustible", ejeX: "numeroEconomico", ejeY: "costo", agregacion: "suma", filtros: [{ campoId: "proyecto", valores: ["tamaulipas"] }, { campoId: "mes", valores: [SENTINEL_MES_ANTERIOR] }] },
      PASOS_INICIALES,
      proyectos
    )
  );
  assert.equal(r.pasos.filas, "unidad");
  assert.deepEqual(r.pasos.metricaIds, ["gasto_combustible"]);
  assert.deepEqual(r.pasos.adHoc, []);
  assert.deepEqual(r.pasos.proyectoIds, ["p-tam"]);
  assert.equal(r.pasos.periodo.atajo, "mes_anterior");
  assert.equal(r.entendi, "Entendí: Gasto en combustible por cada unidad de Tamaulipas, mes anterior.");
}

// Mismos filtros en otro orden → métrica del catálogo; acentos en el nombre del proyecto.
{
  const mtto = obtenerMetricaAsistente("mantenimiento")!.metrica;
  const categorias = mtto.tipo === "bi" ? mtto.filtros[0].valores : [];
  const r = ok(
    interpretarPregunta(
      { datasetId: "gasto_combinado", ejeX: "proyecto", ejeY: "costo", agregacion: "suma", filtros: [{ campoId: "partida", valores: [...categorias].reverse() }, { campoId: "proyecto", valores: ["QUERETARO"] }] },
      PASOS_INICIALES,
      proyectos
    )
  );
  assert.deepEqual(r.pasos.metricaIds, ["mantenimiento"]);
  assert.deepEqual(r.pasos.proyectoIds, ["p-qro"]);
  assert.equal(r.pasos.filas, "proyecto");
}

// Fuera del catálogo pero comparable → métrica ad hoc solo con los filtros que no son de unidad/proyecto/fecha.
{
  const r = ok(
    interpretarPregunta(
      { datasetId: "siniestros", ejeX: "proyecto", ejeY: "numeroEconomico", agregacion: "conteo", filtros: [{ campoId: "tipo", valores: ["ROBO"] }, { campoId: "mes", valores: ["2026-09", "2026-10"] }] },
      PASOS_INICIALES,
      proyectos
    )
  );
  assert.deepEqual(r.pasos.metricaIds, []);
  assert.deepEqual(r.pasos.adHoc, [{ tipo: "bi", datasetId: "siniestros", campoId: "numeroEconomico", agregacion: "conteo", filtros: [{ campoId: "tipo", valores: ["ROBO"] }] }]);
  // Meses concretos → rango personalizado del primero al último.
  assert.deepEqual(r.pasos.periodo, { desde: "2026-09-01", hasta: "2026-10-31" });
}

// Conteo sin filtros: el campo da igual → métrica del catálogo.
assert.deepEqual(ok(interpretarPregunta({ datasetId: "siniestros", ejeX: "proyecto", ejeY: "proyecto", agregacion: "conteo" }, PASOS_INICIALES, proyectos)).pasos.metricaIds, ["siniestros"]);

// SLA del inventario → métrica "disponibilidad"; el resto del inventario no se puede cruzar por periodo.
assert.deepEqual(ok(interpretarPregunta({ datasetId: "unidades", ejeX: "proyecto", ejeY: "slaDisponibilidad", agregacion: "promedio" }, PASOS_INICIALES, proyectos)).pasos.metricaIds, ["disponibilidad"]);
{
  const r = interpretarPregunta({ datasetId: "unidades", ejeX: "proyecto", ejeY: "estatus", agregacion: "conteo" }, PASOS_INICIALES, proyectos);
  assert.ok(!r.ok && r.mensaje.includes("no se puede cruzar"));
  assert.ok(!interpretarPregunta({ datasetId: "no-existe", ejeX: "x", ejeY: "y", agregacion: "conteo" }, PASOS_INICIALES, proyectos).ok);
}

// Sin fecha se conserva el periodo; filtro de económicos con filas por proyecto → filas por unidad.
{
  const previo: PasosAsistente = { ...PASOS_INICIALES, periodo: { desde: "", hasta: "", atajo: "trimestre_actual" }, compararContra: "mismo_periodo_anio_anterior", proyectoIds: ["p-qro"] };
  const r = ok(interpretarPregunta({ datasetId: "peajes", ejeX: "proyecto", ejeY: "monto", agregacion: "suma", filtros: [{ campoId: "numeroEconomico", valores: ["CP-004", "CP-005"] }] }, previo, proyectos));
  assert.equal(r.pasos.filas, "unidad");
  assert.deepEqual(r.pasos.economicos, ["CP-004", "CP-005"]);
  assert.deepEqual(r.pasos.metricaIds, ["casetas"]);
  assert.equal(r.pasos.periodo.atajo, "trimestre_actual");
  assert.equal(r.pasos.compararContra, "mismo_periodo_anio_anterior");
  // La pregunta no menciona proyecto: "de quién" se vuelve todos.
  assert.deepEqual(r.pasos.proyectoIds, []);
  assert.equal(r.entendi, "Entendí: Casetas por las unidades CP-004, CP-005, trimestre actual (el periodo que ya tenías) contra mismo periodo del año anterior.");
}

// Agrupar por mes → filas por proyecto y sugiere la vista Tendencia; los dos sentinelas = mes actual contra el anterior.
{
  const r = ok(interpretarPregunta({ datasetId: "combustible", ejeX: "mes", ejeY: "litros", agregacion: "suma", filtros: [{ campoId: "mes", valores: [SENTINEL_MES_ACTUAL, SENTINEL_MES_ANTERIOR] }] }, PASOS_INICIALES, proyectos));
  assert.equal(r.pasos.filas, "proyecto");
  assert.ok(r.entendi.includes("Tendencia"));
  assert.equal(r.pasos.periodo.atajo, "mes_actual");
  assert.equal(r.pasos.compararContra, "periodo_anterior");
}

// Proyecto desconocido → se avisa y no se filtra.
{
  const r = ok(interpretarPregunta({ datasetId: "combustible", ejeX: "proyecto", ejeY: "litros", agregacion: "suma", filtros: [{ campoId: "proyecto", valores: ["Sonora"] }] }, PASOS_INICIALES, proyectos));
  assert.deepEqual(r.pasos.proyectoIds, []);
  assert.ok(r.entendi.includes("no encontré el proyecto «Sonora»"));
}

// armarConfig: solo-proyecto fuera con filas por unidad, económicos solo con filas por unidad, semáforo por defecto.
{
  const pasos: PasosAsistente = { ...PASOS_INICIALES, filas: "unidad", metricaIds: ["gasto_total", "presupuesto_ejercido", "litros"], economicos: ["CP-004"], compararContra: "periodo_anterior" };
  const c = armarConfig(pasos, hoy);
  assert.deepEqual(c.metricas.map((m) => m.nombre), ["Gasto total", "Litros"]);
  assert.equal(c.metricas[0].reglasValor?.length, 2);
  assert.deepEqual(c.metricas[1].reglasValor, []);
  assert.deepEqual(c.numerosEconomicos, ["CP-004"]);
  assert.equal(c.proyectoIds, undefined);
  assert.equal(c.desglose, "unidad");
  assert.deepEqual(c.periodos, [
    { desde: "2026-11-01", hasta: "2026-11-30", atajo: "mes_anterior" },
    { desde: "2026-10-01", hasta: "2026-10-31", atajo: "periodo_anterior" },
  ]);
  assert.equal(armarConfig({ ...pasos, filas: "proyecto" }, hoy).numerosEconomicos, undefined);
  assert.equal(armarConfig({ ...pasos, filas: "proyecto" }, hoy).metricas.length, 3);

  // Vista guardada → pasos: ida y vuelta.
  const vuelta = pasosDesdeConfig(armarConfig({ ...pasos, adHoc: [{ tipo: "sla" }] }, hoy));
  assert.deepEqual(vuelta.metricaIds, ["gasto_total", "litros"]);
  assert.equal(vuelta.adHoc.length, 1);
  assert.equal(vuelta.periodo.atajo, "mes_anterior");
  assert.equal(vuelta.compararContra, "periodo_anterior");
  assert.deepEqual(vuelta.economicos, ["CP-004"]);
}

// Rango personalizado incompleto + "comparar contra": un solo periodo, sin tronar.
assert.deepEqual(periodosDe({ ...PASOS_INICIALES, periodo: { desde: "", hasta: "" }, compararContra: "periodo_anterior" }, hoy), [{ desde: "", hasta: "" }]);
assert.equal(periodosDe({ ...PASOS_INICIALES, periodo: { desde: "2026-10-15", hasta: "2026-10-01" }, compararContra: "periodo_anterior" }, hoy).length, 1);

// Últimos 6 meses: el actual hasta hoy.
assert.deepEqual(ultimosMeses(hoy), [
  { desde: "2026-07-01", hasta: "2026-07-31" },
  { desde: "2026-08-01", hasta: "2026-08-31" },
  { desde: "2026-09-01", hasta: "2026-09-30" },
  { desde: "2026-10-01", hasta: "2026-10-31" },
  { desde: "2026-11-01", hasta: "2026-11-30" },
  { desde: "2026-12-01", hasta: "2026-12-01" },
]);
assert.deepEqual(ultimosMeses("2026-03-15", 3), [
  { desde: "2026-01-01", hasta: "2026-01-31" },
  { desde: "2026-02-01", hasta: "2026-02-28" },
  { desde: "2026-03-01", hasta: "2026-03-15" },
]);

console.log("asistente-nl: OK");
