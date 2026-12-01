// Autoverificación de la lógica pura del Comparador. Uso: npx tsx src/lib/bi/comparador.check.ts
import assert from "node:assert/strict";
import {
  resolverAtajo,
  resolverPeriodos,
  variacion,
  cambioParaRegla,
  moverMeses,
  diasDelRango,
  fechaValida,
  etiquetaRango,
  combinarCociente,
  DATASETS_COMPARABLES,
  CAMPO_DESGLOSE,
  type MetricaBIComparador,
  type ResultadoMetricaComparador,
} from "./comparador-tipos";
import { validarConfigComparador } from "./comparador";
import { METRICAS_ASISTENTE, PREGUNTAS_ARMADAS } from "./asistente-catalogo";
import { obtenerCampo } from "./metadata";

const hoy = "2026-11-09";

// Atajos absolutos.
assert.deepEqual(resolverAtajo("mes_actual", hoy), { desde: "2026-11-01", hasta: "2026-11-09" });
assert.deepEqual(resolverAtajo("mes_anterior", hoy), { desde: "2026-10-01", hasta: "2026-10-31" });
assert.deepEqual(resolverAtajo("trimestre_actual", hoy), { desde: "2026-10-01", hasta: "2026-11-09" });
assert.deepEqual(resolverAtajo("trimestre_anterior", hoy), { desde: "2026-07-01", hasta: "2026-09-30" });
assert.deepEqual(resolverAtajo("anio_actual", hoy), { desde: "2026-01-01", hasta: "2026-11-09" });
assert.deepEqual(resolverAtajo("anio_anterior", hoy), { desde: "2025-01-01", hasta: "2025-12-31" });
assert.deepEqual(resolverAtajo("mes_anterior", "2026-03-15"), { desde: "2026-02-01", hasta: "2026-02-28" });
assert.deepEqual(resolverAtajo("trimestre_anterior", "2026-02-10"), { desde: "2025-10-01", hasta: "2025-12-31" });

// Relativos al periodo base.
assert.equal(resolverAtajo("periodo_anterior", hoy), null);
assert.deepEqual(resolverAtajo("periodo_anterior", hoy, { desde: "2026-11-01", hasta: "2026-11-09", atajo: "mes_actual" }), { desde: "2026-10-01", hasta: "2026-10-09" });
assert.deepEqual(resolverAtajo("periodo_anterior", hoy, { desde: "2026-10-01", hasta: "2026-10-31" }), { desde: "2026-09-01", hasta: "2026-09-30" });
assert.deepEqual(resolverAtajo("periodo_anterior", hoy, { desde: "2026-03-01", hasta: "2026-03-31" }), { desde: "2026-02-01", hasta: "2026-02-28" });
assert.deepEqual(resolverAtajo("periodo_anterior", hoy, { desde: "2026-10-01", hasta: "2026-11-09", atajo: "trimestre_actual" }), { desde: "2026-07-01", hasta: "2026-08-09" });
assert.deepEqual(resolverAtajo("periodo_anterior", hoy, { desde: "2026-07-01", hasta: "2026-09-30" }), { desde: "2026-04-01", hasta: "2026-06-30" });
assert.deepEqual(resolverAtajo("periodo_anterior", hoy, { desde: "2026-01-01", hasta: "2026-12-31", atajo: "anio_actual" }), { desde: "2025-01-01", hasta: "2025-12-31" });
// Rango que no arranca en día 1: mismos días, inmediatamente antes.
assert.deepEqual(resolverAtajo("periodo_anterior", hoy, { desde: "2026-10-15", hasta: "2026-10-28" }), { desde: "2026-10-01", hasta: "2026-10-14" });
assert.deepEqual(resolverAtajo("mismo_periodo_anio_anterior", hoy, { desde: "2026-11-01", hasta: "2026-11-09" }), { desde: "2025-11-01", hasta: "2025-11-09" });
assert.deepEqual(resolverAtajo("mismo_periodo_anio_anterior", hoy, { desde: "2024-02-01", hasta: "2024-02-29" }), { desde: "2023-02-01", hasta: "2023-02-28" });

// resolverPeriodos: la base se recalcula y los relativos la siguen; los rangos fijos no se tocan.
const guardados = [
  { desde: "2026-06-01", hasta: "2026-06-30", atajo: "mes_anterior" as const },
  { desde: "2026-05-01", hasta: "2026-05-31", atajo: "periodo_anterior" as const },
  { desde: "2025-01-01", hasta: "2025-01-31" },
];
assert.deepEqual(resolverPeriodos(guardados, hoy), [
  { desde: "2026-10-01", hasta: "2026-10-31", atajo: "mes_anterior" },
  { desde: "2026-09-01", hasta: "2026-09-30", atajo: "periodo_anterior" },
  { desde: "2025-01-01", hasta: "2025-01-31" },
]);
// Un atajo relativo en la base no tiene contra qué calcularse: se deja su rango.
assert.deepEqual(resolverPeriodos([{ desde: "2026-01-01", hasta: "2026-01-31", atajo: "periodo_anterior" }], hoy), [{ desde: "2026-01-01", hasta: "2026-01-31", atajo: "periodo_anterior" }]);

// moverMeses: fin de mes se queda en fin de mes; el día se recorta.
assert.equal(moverMeses("2026-03-31", -1), "2026-02-28");
assert.equal(moverMeses("2026-02-28", 1), "2026-03-31");
assert.equal(moverMeses("2026-01-15", -2), "2025-11-15");

// Variación contra la base.
assert.deepEqual(variacion(100, 120), { diferencia: 20, pct: 0.2 });
assert.deepEqual(variacion(100, 80), { diferencia: -20, pct: -0.2 });
assert.deepEqual(variacion(0, 50), { diferencia: 50, pct: null });
assert.deepEqual(variacion(null, 50), { diferencia: null, pct: null });
assert.deepEqual(variacion(-100, -50), { diferencia: 50, pct: 0.5 });

// Valor que evalúan las reglas de color de la flecha.
assert.equal(cambioParaRegla(100, 112.5, false), 12.5);
assert.equal(cambioParaRegla(3, 3.3, false), 10); // sin ruido de flotante: se ve "+10.0%"
assert.equal(cambioParaRegla(80, 74.2, true), -5.8); // puntos porcentuales
assert.equal(cambioParaRegla(0, 17, false), Infinity);
assert.equal(cambioParaRegla(0, -5, false), -Infinity);
assert.equal(cambioParaRegla(0, 0, false), 0);
assert.equal(cambioParaRegla(null, 5, false), null);

assert.equal(diasDelRango({ desde: "2026-10-01", hasta: "2026-10-31" }), 31);
assert.equal(diasDelRango({ desde: "2026-11-09", hasta: "2026-11-09" }), 1);
assert.equal(fechaValida("2026-02-29"), false);
assert.equal(fechaValida("2024-02-29"), true);
assert.equal(fechaValida("2026-1-01"), false);
assert.equal(fechaValida(20261101), false);
assert.match(etiquetaRango({ desde: "2025-12-15", hasta: "2026-01-14" }), /2025.*2026/);

// combinarCociente: num/den×factor por periodo; filas solo las de ambos lados, mayor primero y nulls al final.
const res = (r: Partial<ResultadoMetricaComparador>): ResultadoMetricaComparador => ({ nombre: "x", sufijo: "", total: [], filas: [], truncado: false, ...r });
const cociente = combinarCociente(
  { nombre: "Costo por km", sufijo: " MXN/km", factor: 100 },
  res({
    total: [300, null, 50],
    filas: [
      { label: "A", valores: [10, 4] },
      { label: "B", valores: [30, 0] },
      { label: "C", valores: [5, 5] },
      { label: "solo-num", valores: [99, 99] },
      { label: "D", valores: [null, 1] },
    ],
    aviso: "Aviso X.",
    datosDesde: "2026-08-01",
  }),
  res({
    total: [600, 10, 0],
    filas: [
      { label: "D", valores: [2, 2] },
      { label: "C", valores: [0, 10] },
      { label: "A", valores: [20, 8] },
      { label: "B", valores: [10, 4] },
      { label: "solo-den", valores: [1, 1] },
    ],
    truncado: true,
    aviso: "Aviso X.",
    datosDesde: "2026-09-17",
  })
);
assert.deepEqual(cociente, {
  nombre: "Costo por km",
  sufijo: " MXN/km",
  total: [50, null, null], // falta numerador / denominador 0
  filas: [
    { label: "B", valores: [300, 0] },
    { label: "A", valores: [50, 50] },
    { label: "C", valores: [null, 50] }, // denominador 0 en el periodo base
    { label: "D", valores: [null, 50] },
  ],
  truncado: true,
  aviso: "Aviso X.", // el mismo aviso de ambos lados no se repite
  datosDesde: "2026-09-17", // el más reciente de los dos
});
// Sin factor = ×1; avisos distintos se concatenan; sin cobertura de un lado se usa la del otro.
const simple = combinarCociente({ nombre: "Precio por litro", sufijo: " MXN/L" }, res({ total: [250], aviso: "Uno." }), res({ total: [10], aviso: "Dos.", datosDesde: "2026-01-02" }));
assert.deepEqual([simple.total, simple.aviso, simple.datosDesde, simple.filas], [[25], "Uno. Dos.", "2026-01-02", []]);
assert.equal(combinarCociente({ nombre: "n", sufijo: "" }, res({ total: [1] }), res({ total: [2] })).aviso, undefined);

// validarConfigComparador (frontera de confianza): periodos 1–12, unidades, origen y cocientes.
const periodo = { desde: "2026-10-01", hasta: "2026-10-31" };
const gasto: MetricaBIComparador = { tipo: "bi", datasetId: "gasto_combinado", campoId: "costo", agregacion: "suma", filtros: [] };
const km: MetricaBIComparador = { tipo: "bi", datasetId: "combustible", campoId: "kmRecorridos", agregacion: "suma", filtros: [] };
const cfg = (extra: Record<string, unknown>) => validarConfigComparador({ metricas: [gasto], periodos: [periodo], desglose: "unidad", ...extra });
assert.equal(cfg({}).ok, true);
assert.equal(cfg({ periodos: [] }).ok, false);
assert.equal(cfg({ periodos: Array(12).fill(periodo) }).ok, true);
assert.equal(cfg({ periodos: Array(13).fill(periodo) }).ok, false);
const conUnidades = cfg({ numerosEconomicos: [" CP-004 ", "CP-004", "", "MR-002"], origen: "asistente" });
assert.ok(conUnidades.ok);
assert.deepEqual([conUnidades.config.numerosEconomicos, conUnidades.config.origen], [["CP-004", "MR-002"], "asistente"]);
const sinUnidades = cfg({ numerosEconomicos: ["  "], origen: "comparador" });
assert.ok(sinUnidades.ok);
assert.deepEqual([sinUnidades.config.numerosEconomicos, sinUnidades.config.origen], [undefined, undefined]);
assert.equal(cfg({ numerosEconomicos: Array.from({ length: 51 }, (_, i) => `U-${i}`) }).ok, false);
assert.equal(cfg({ numerosEconomicos: "CP-004" }).ok, false);
assert.equal(cfg({ numerosEconomicos: [1] }).ok, false);
const cruce = { tipo: "cociente", nombre: " Costo por km ", numerador: gasto, denominador: km, sufijo: " MXN/km" };
const conCruce = cfg({ metricas: [cruce] });
assert.ok(conCruce.ok);
assert.deepEqual(conCruce.config.metricas[0], {
  ...cruce,
  nombre: "Costo por km",
  numerador: { ...gasto, nombre: undefined },
  denominador: { ...km, nombre: undefined },
  factor: undefined,
  reglasValor: undefined,
  reglasCambio: undefined,
});
assert.equal(cfg({ metricas: [{ ...cruce, factor: 100 }] }).ok, true);
for (const malo of [{ factor: 0 }, { factor: Infinity }, { factor: "100" }, { nombre: " " }, { sufijo: undefined }, { denominador: { ...km, campoId: "noExiste" } }, { numerador: { ...gasto, agregacion: "promedio_x" } }]) {
  assert.equal(cfg({ metricas: [{ ...cruce, ...malo }] }).ok, false, JSON.stringify(malo));
}
const sufijoLargo = cfg({ metricas: [{ ...cruce, sufijo: "x".repeat(30) }] });
assert.ok(sufijoLargo.ok && sufijoLargo.config.metricas[0].tipo === "cociente" && sufijoLargo.config.metricas[0].sufijo.length === 20);

// Catálogo del Asistente: cada métrica (y cada lado de un cruce) pasa la validación del servidor, sus filtros usan valores existentes
// y "soloProyecto" coincide con que la fuente no tenga número económico.
const ids = new Set<string>();
for (const m of METRICAS_ASISTENTE) {
  assert.ok(!ids.has(m.id), `id repetido ${m.id}`);
  ids.add(m.id);
  const v = validarConfigComparador({ metricas: [m.metrica], periodos: [periodo], desglose: "proyecto" });
  assert.ok(v.ok, `${m.id}: ${!v.ok && v.error}`);
  const lados: MetricaBIComparador[] = m.metrica.tipo === "bi" ? [m.metrica] : m.metrica.tipo === "cociente" ? [m.metrica.numerador, m.metrica.denominador] : [];
  for (const b of lados) {
    const dataset = DATASETS_COMPARABLES.find((d) => d.id === b.datasetId)!;
    for (const f of b.filtros) {
      const campo = obtenerCampo(dataset, f.campoId);
      assert.ok(campo, `${m.id}: filtro sobre campo inexistente ${f.campoId}`);
      assert.ok(f.valores.length > 0, `${m.id}: filtro ${f.campoId} sin valores`);
      if (campo.opciones) for (const valor of f.valores) assert.ok(campo.opciones.some((o) => o.valor === valor), `${m.id}: «${valor}» no está en las opciones de ${f.campoId}`);
    }
  }
  const sinUnidad = lados.some((b) => !obtenerCampo(DATASETS_COMPARABLES.find((d) => d.id === b.datasetId)!, CAMPO_DESGLOSE.unidad));
  assert.equal(!!m.soloProyecto, sinUnidad, `${m.id}: soloProyecto`);
}
for (const p of PREGUNTAS_ARMADAS) {
  for (const id of p.metricas) {
    const m = METRICAS_ASISTENTE.find((x) => x.id === id);
    assert.ok(m, `«${p.pregunta}»: métrica ${id} no existe`);
    assert.ok(!(p.filas === "unidad" && m.soloProyecto), `«${p.pregunta}»: ${id} solo sirve por proyecto`);
  }
}

console.log("comparador.check: OK");
