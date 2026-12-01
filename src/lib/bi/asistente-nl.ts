// Lógica pura del Asistente de cruces (pestaña "Asistente" de Dashboards): el
// estado de los 3 pasos, cómo se vuelve config del Comparador y cómo una
// pregunta en lenguaje natural (ya interpretada por /api/bi/nl-query) llena
// esos pasos sin ejecutarlos. Sin React ni Prisma: se prueba con
// asistente-nl.check.ts.
import { obtenerDataset, obtenerCampo, SENTINEL_MES_ACTUAL, SENTINEL_MES_ANTERIOR, type FiltroGuardable, type TipoAgregacion } from "@/lib/bi/metadata";
import {
  DATASETS_COMPARABLES,
  ATAJO_LABEL,
  MAX_ECONOMICOS,
  MAX_METRICAS,
  nombreMetrica,
  resolverPeriodos,
  moverMeses,
  sumarDias,
  fechaValida,
  etiquetaRango,
  type ConfigComparador,
  type MetricaComparador,
  type PeriodoComparador,
  type Rango,
} from "@/lib/bi/comparador-tipos";
import { METRICAS_ASISTENTE, obtenerMetricaAsistente, reglasPorDefecto, type FilasAsistente } from "@/lib/bi/asistente-catalogo";
import type { ProyectoDisponible } from "@/components/bi/selectores-combinacion";

export type CompararContra = "" | "periodo_anterior" | "mismo_periodo_anio_anterior";

export const COMPARAR_LABEL: Record<CompararContra, string> = {
  "": "Ninguno",
  periodo_anterior: "Periodo anterior",
  mismo_periodo_anio_anterior: "Mismo periodo del año anterior",
};

export type PasosAsistente = {
  filas: FilasAsistente;
  /** [] = todos los proyectos permitidos. */
  proyectoIds: string[];
  /** Solo con filas por unidad; [] = todas las unidades de esos proyectos. */
  economicos: string[];
  /** Ids de METRICAS_ASISTENTE, en el orden en que se eligieron. */
  metricaIds: string[];
  /** Métricas fuera del catálogo (de una pregunta en lenguaje natural o de una vista guardada). */
  adHoc: MetricaComparador[];
  /** Con atajo se recalcula al ejecutar; sin atajo es un rango personalizado. */
  periodo: PeriodoComparador;
  compararContra: CompararContra;
};

export const PASOS_INICIALES: PasosAsistente = {
  filas: "proyecto",
  proyectoIds: [],
  economicos: [],
  metricaIds: [],
  adHoc: [],
  periodo: { desde: "", hasta: "", atajo: "mes_anterior" },
  compararContra: "",
};

export const rangoValido = (r: Rango) => fechaValida(r.desde) && fechaValida(r.hasta) && r.desde <= r.hasta;

/** Periodo base (+ el de comparación). Un rango personalizado incompleto no se compara: resolverAtajo truena con fechas vacías. */
export function periodosDe(p: PasosAsistente, hoy: string): PeriodoComparador[] {
  const [base] = resolverPeriodos([p.periodo], hoy);
  if (!p.compararContra || !rangoValido(base)) return [base];
  return resolverPeriodos([base, { desde: "", hasta: "", atajo: p.compararContra }], hoy);
}

export function metricasDe(p: PasosAsistente): MetricaComparador[] {
  const catalogo = p.metricaIds.flatMap((id) => {
    const m = obtenerMetricaAsistente(id);
    return m && !(m.soloProyecto && p.filas === "unidad") ? [{ ...m.metrica, reglasValor: reglasPorDefecto(m) }] : [];
  });
  return [...catalogo, ...p.adHoc].slice(0, MAX_METRICAS);
}

export function armarConfig(p: PasosAsistente, hoy: string): ConfigComparador {
  return {
    metricas: metricasDe(p),
    periodos: periodosDe(p, hoy),
    desglose: p.filas,
    proyectoIds: p.proyectoIds.length > 0 ? p.proyectoIds : undefined,
    numerosEconomicos: p.filas === "unidad" && p.economicos.length > 0 ? p.economicos.slice(0, MAX_ECONOMICOS) : undefined,
    origen: "asistente",
  };
}

/** Vista guardada → pasos. Las métricas del catálogo se reconocen por nombre; las demás quedan como ad hoc. */
export function pasosDesdeConfig(c: ConfigComparador): PasosAsistente {
  const metricaIds: string[] = [];
  const adHoc: MetricaComparador[] = [];
  for (const m of c.metricas) {
    const cat = METRICAS_ASISTENTE.find((x) => x.metrica.nombre === m.nombre);
    if (cat) metricaIds.push(cat.id);
    else adHoc.push(m);
  }
  const segundo = c.periodos[1]?.atajo;
  return {
    filas: c.desglose === "unidad" ? "unidad" : "proyecto",
    proyectoIds: c.proyectoIds ?? [],
    economicos: c.numerosEconomicos ?? [],
    metricaIds,
    adHoc,
    periodo: c.periodos[0] ?? PASOS_INICIALES.periodo,
    compararContra: segundo === "periodo_anterior" || segundo === "mismo_periodo_anio_anterior" ? segundo : "",
  };
}

/** Los últimos `n` meses calendario como periodos (el actual, hasta hoy), del más antiguo al más reciente. */
export function ultimosMeses(hoy: string, n = 6): PeriodoComparador[] {
  const inicio = `${hoy.slice(0, 7)}-01`;
  return Array.from({ length: n }, (_, i) => {
    const desde = moverMeses(inicio, i - n + 1);
    return { desde, hasta: i === n - 1 ? hoy : sumarDias(moverMeses(desde, 1), -1) };
  });
}

export function textoPeriodo(p: PeriodoComparador): string {
  if (p.atajo) return ATAJO_LABEL[p.atajo].toLowerCase();
  return rangoValido(p) ? etiquetaRango(p) : "periodo personalizado";
}

// ───────────── Lenguaje natural ─────────────

/** Lo que entrega PreguntaNatural (ya validado contra el catálogo por /api/bi/nl-query). */
export type InterpretacionNL = { datasetId: string; ejeX: string; ejeY: string; agregacion: TipoAgregacion; filtros?: FiltroGuardable[] };

export type ResultadoNL = { ok: true; pasos: PasosAsistente; entendi: string } | { ok: false; mensaje: string };

export const normalizar = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();
const claveFiltros = (fs: FiltroGuardable[]) => JSON.stringify(fs.map((f) => `${f.campoId}=${[...f.valores].sort().join("|")}`).sort());
const lista = (xs: string[]) => (xs.length <= 3 ? xs.join(", ") : `${xs.slice(0, 3).join(", ")} y ${xs.length - 3} más`);

/** Filtro de fecha → periodo: los sentinelas de mes son atajos; meses o días concretos, un rango del primero al último. */
function periodoDeFiltro(valores: string[]): { periodo: PeriodoComparador; compararContra?: CompararContra } | undefined {
  const actual = valores.includes(SENTINEL_MES_ACTUAL);
  const anterior = valores.includes(SENTINEL_MES_ANTERIOR);
  // "Este mes y el anterior" = mes actual comparado contra el periodo anterior.
  if (actual && anterior) return { periodo: { desde: "", hasta: "", atajo: "mes_actual" }, compararContra: "periodo_anterior" };
  if (actual) return { periodo: { desde: "", hasta: "", atajo: "mes_actual" } };
  if (anterior) return { periodo: { desde: "", hasta: "", atajo: "mes_anterior" } };
  const fechas = valores.filter((v) => /^\d{4}-\d{2}(-\d{2})?$/.test(v)).sort();
  if (fechas.length === 0) return undefined;
  const primero = fechas[0];
  const ultimo = fechas[fechas.length - 1];
  const desde = primero.length === 7 ? `${primero}-01` : primero;
  const hasta = ultimo.length === 7 ? sumarDias(moverMeses(`${ultimo}-01`, 1), -1) : ultimo;
  return rangoValido({ desde, hasta }) ? { periodo: { desde, hasta } } : undefined;
}

/**
 * Traduce la interpretación de una pregunta a los 3 pasos del Asistente. No
 * ejecuta: el usuario revisa el "Entendí: …" y pulsa "Ver resultado". Si la
 * pregunta no trae fecha se conserva el periodo que ya estaba elegido.
 */
export function interpretarPregunta(nl: InterpretacionNL, actual: PasosAsistente, proyectos: ProyectoDisponible[]): ResultadoNL {
  const dataset = obtenerDataset(nl.datasetId);
  if (!dataset) return { ok: false, mensaje: "No reconocí la fuente de datos de esa pregunta." };
  const notas: string[] = [];

  // Unidad/proyecto → paso 1; fechas → paso 3; el resto se queda como filtro de la métrica.
  const proyectoIds: string[] = [];
  const economicos: string[] = [];
  const filtrosMetrica: FiltroGuardable[] = [];
  let fecha: ReturnType<typeof periodoDeFiltro> = undefined;
  for (const f of nl.filtros ?? []) {
    const tipo = obtenerCampo(dataset, f.campoId)?.tipo;
    if (f.campoId === "numeroEconomico") economicos.push(...f.valores);
    else if (f.campoId === "proyecto") {
      for (const nombre of f.valores) {
        const p = proyectos.find((x) => normalizar(x.nombre) === normalizar(nombre));
        if (p) proyectoIds.push(p.id);
        else notas.push(`no encontré el proyecto «${nombre}» entre los tuyos`);
      }
    } else if (tipo === "fecha_mes" || tipo === "fecha_dia") fecha = periodoDeFiltro(f.valores) ?? fecha;
    else filtrosMetrica.push(f);
  }

  const filas: FilasAsistente = nl.ejeX === "numeroEconomico" || economicos.length > 0 ? "unidad" : "proyecto";
  if (nl.ejeX !== "numeroEconomico" && nl.ejeX !== "proyecto") {
    const campoX = obtenerCampo(dataset, nl.ejeX);
    notas.push(
      campoX?.tipo === "fecha_mes" || campoX?.tipo === "fecha_dia"
        ? "para verlo mes a mes usa la vista «Tendencia» del resultado"
        : `no puedo poner «${campoX?.label ?? nl.ejeX}» como filas; lo muestro por ${filas}`
    );
  }
  if (economicos.length > MAX_ECONOMICOS) notas.push(`tomé las primeras ${MAX_ECONOMICOS} unidades`);

  // El SLA vive en el inventario de unidades (sin fecha por registro), pero el catálogo ya lo trae como métrica propia.
  const cat =
    dataset.id === "unidades" && nl.ejeY === "slaDisponibilidad"
      ? obtenerMetricaAsistente("disponibilidad")
      : METRICAS_ASISTENTE.find(
          ({ metrica: m }) =>
            m.tipo === "bi" &&
            m.datasetId === dataset.id &&
            m.agregacion === nl.agregacion &&
            (nl.agregacion === "conteo" || m.campoId === nl.ejeY) &&
            claveFiltros(m.filtros) === claveFiltros(filtrosMetrica)
        );
  if (!cat && !DATASETS_COMPARABLES.some((d) => d.id === dataset.id)) {
    return { ok: false, mensaje: `«${dataset.label}» no tiene fecha por registro, así que no se puede cruzar por periodo. Prueba esa pregunta en la pestaña «Explorador libre».` };
  }
  const adHoc: MetricaComparador[] = cat ? [] : [{ tipo: "bi", datasetId: dataset.id, campoId: nl.ejeY, agregacion: nl.agregacion, filtros: filtrosMetrica }];

  const pasos: PasosAsistente = {
    ...actual,
    filas,
    proyectoIds,
    economicos: filas === "unidad" ? economicos.slice(0, MAX_ECONOMICOS) : [],
    metricaIds: cat ? [cat.id] : [],
    adHoc,
    periodo: fecha?.periodo ?? actual.periodo,
    compararContra: fecha?.compararContra ?? actual.compararContra,
  };

  const nombres = metricasDe(pasos).map(nombreMetrica);
  const quien = filas === "unidad" ? (pasos.economicos.length > 0 ? `las unidades ${lista(pasos.economicos)}` : "cada unidad") : "cada proyecto";
  const deProyectos = proyectoIds.length > 0 ? ` de ${lista(proyectoIds.map((id) => proyectos.find((p) => p.id === id)!.nombre))}` : "";
  const cuando = `${textoPeriodo(pasos.periodo)}${fecha ? "" : " (el periodo que ya tenías)"}${pasos.compararContra ? ` contra ${COMPARAR_LABEL[pasos.compararContra].toLowerCase()}` : ""}`;
  const ojo = notas.length > 0 ? ` Ojo: ${notas.join("; ")}.` : "";
  return { ok: true, pasos, entendi: `Entendí: ${lista(nombres)} por ${quien}${deProyectos}, ${cuando}.${ojo}` };
}
