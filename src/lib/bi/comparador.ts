// Ejecución del Comparador (métricas × periodos) en servidor. Reutiliza el
// whitelist del motor BI (dataset/campo/agregación/filtros) y su alcance de
// proyecto por permisos; nunca arma SQL con nombres que vengan del cliente.
// Una sola consulta por métrica: cada periodo es una columna con
// `AGG(...) FILTER (WHERE fecha BETWEEN ...)`, y el desglose + total salen
// juntos con GROUPING SETS — evita N consultas por periodo (ver incidente de
// cuota de Neon).
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { cachearConsultaBI } from "@/lib/bi/cache";
import { obtenerDataset, obtenerCampo, agregacionesDisponibles, type DatasetMeta, type TipoAgregacion, type FiltroGuardable } from "@/lib/bi/metadata";
import { campoExpr, metricaExpr, construirWhere, condicionCampoIn, resolverAlcanceProyecto, proyectosEfectivos, ejeYSufijo, MAX_FILTROS } from "@/lib/bi/motor-consultas";
import { calcularSlaPorUnidadesEnRangos } from "@/lib/sla-disponibilidad";
import { validarReglasColor } from "@/lib/bi/reglas-color";
import { parseFechaLocalMx, finDelDiaMx, ZONA_HORARIA_MX } from "@/lib/timezone";
import {
  DATASETS_COMPARABLES,
  CAMPO_DESGLOSE,
  ATAJO_LABEL,
  MAX_METRICAS,
  MIN_PERIODOS_SERVIDOR,
  MAX_PERIODOS_SERVIDOR,
  MAX_ECONOMICOS,
  MAX_FILAS_DESGLOSE,
  fechaValida,
  fechaComparador,
  nombreMetrica,
  combinarCociente,
  type AtajoPeriodo,
  type ConfigComparador,
  type Desglose,
  type FilaComparador,
  type MetricaBIComparador,
  type MetricaComparador,
  type PeriodoComparador,
  type ResultadoMetricaComparador,
} from "@/lib/bi/comparador-tipos";

type Instantes = { desde: Date; hasta: Date };

/** Lo común a todas las métricas de una ejecución. */
type Contexto = {
  periodos: Instantes[];
  llavePeriodos: string;
  desglose: Desglose;
  proyectoIds?: string[];
  numerosEconomicos?: string[];
  memo: Map<string, Promise<unknown>>;
};

/** Lo pedido dos veces en una ejecución (una métrica y el numerador de un cociente, el alcance de un dataset) va una sola vez a la BD. */
function unaVez<T>(ctx: Contexto, llave: string, fn: () => Promise<T>): Promise<T> {
  if (!ctx.memo.has(llave)) ctx.memo.set(llave, fn());
  return ctx.memo.get(llave) as Promise<T>;
}

const nombreLimpio = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 120) : undefined);

/** Dataset comparable + campo + agregación permitida para ese campo. null = inválida. */
function validarMetricaBI(input: unknown): MetricaBIComparador | null {
  const r = (input ?? {}) as Record<string, unknown>;
  const dataset = DATASETS_COMPARABLES.find((d) => d.id === r.datasetId);
  const campo = dataset && typeof r.campoId === "string" ? obtenerCampo(dataset, r.campoId) : undefined;
  const agregacion = r.agregacion as TipoAgregacion;
  if (r.tipo !== "bi" || !dataset || !campo || !agregacionesDisponibles(campo).includes(agregacion)) return null;
  const filtros: FiltroGuardable[] = (Array.isArray(r.filtros) ? r.filtros : [])
    .filter((f): f is { campoId: string; valores: unknown[] } => !!f && typeof f.campoId === "string" && Array.isArray(f.valores))
    .slice(0, MAX_FILTROS)
    .map((f) => ({ campoId: f.campoId, valores: f.valores.filter((v): v is string => typeof v === "string") }));
  return { tipo: "bi", datasetId: dataset.id, campoId: campo.id, agregacion, filtros, nombre: nombreLimpio(r.nombre) };
}

/** Valida la configuración que manda el cliente (frontera de confianza). Los valores de filtros los vuelve a validar construirWhere contra el whitelist. */
export function validarConfigComparador(input: unknown): { ok: true; config: ConfigComparador } | { ok: false; error: string } {
  const error = (msg: string) => ({ ok: false as const, error: msg });
  if (!input || typeof input !== "object") return error("Configuración inválida.");
  const { metricas, periodos, desglose, proyectoIds, numerosEconomicos, origen } = input as Record<string, unknown>;

  if (!Array.isArray(metricas) || metricas.length === 0) return error("Agrega al menos una métrica.");
  if (metricas.length > MAX_METRICAS) return error(`Puedes comparar hasta ${MAX_METRICAS} métricas.`);
  if (!Array.isArray(periodos) || periodos.length < MIN_PERIODOS_SERVIDOR || periodos.length > MAX_PERIODOS_SERVIDOR) {
    return error(`Elige de ${MIN_PERIODOS_SERVIDOR} a ${MAX_PERIODOS_SERVIDOR} periodos.`);
  }
  if (desglose !== "ninguno" && desglose !== "proyecto" && desglose !== "unidad") return error("Desglose inválido.");
  if (proyectoIds !== undefined && (!Array.isArray(proyectoIds) || proyectoIds.some((p) => typeof p !== "string"))) {
    return error("Proyectos inválidos.");
  }
  if (numerosEconomicos != null && (!Array.isArray(numerosEconomicos) || numerosEconomicos.some((n) => typeof n !== "string"))) {
    return error("Unidades inválidas.");
  }
  const economicos = [...new Set(((numerosEconomicos ?? []) as string[]).map((n) => n.trim()).filter(Boolean))];
  if (economicos.length > MAX_ECONOMICOS) return error(`Elige hasta ${MAX_ECONOMICOS} unidades.`);

  const periodosOk: PeriodoComparador[] = [];
  for (const p of periodos) {
    const { desde, hasta, atajo } = (p ?? {}) as Record<string, unknown>;
    if (!fechaValida(desde) || !fechaValida(hasta) || desde > hasta) {
      return error("Revisa las fechas: en cada periodo «desde» debe ser anterior o igual a «hasta».");
    }
    periodosOk.push(typeof atajo === "string" && Object.hasOwn(ATAJO_LABEL, atajo) ? { desde, hasta, atajo: atajo as AtajoPeriodo } : { desde, hasta });
  }

  const metricasOk: MetricaComparador[] = [];
  for (const m of metricas) {
    const r = (m ?? {}) as Record<string, unknown>;
    const nombre = nombreLimpio(r.nombre);
    const reglasValor = validarReglasColor(r.reglasValor);
    const reglasCambio = validarReglasColor(r.reglasCambio);
    if (reglasValor === null || reglasCambio === null) return error("Las reglas de color de una métrica no son válidas.");
    if (r.tipo === "sla") {
      metricasOk.push({ tipo: "sla", nombre, reglasValor, reglasCambio });
      continue;
    }
    if (r.tipo === "cociente") {
      const numerador = validarMetricaBI(r.numerador);
      const denominador = validarMetricaBI(r.denominador);
      const factor = typeof r.factor === "number" && Number.isFinite(r.factor) && r.factor !== 0 ? r.factor : undefined;
      if (!nombre || !numerador || !denominador || (r.factor != null && factor === undefined) || typeof r.sufijo !== "string") {
        return error("Uno de los cruces ya no es válido; quítalo y vuelve a agregarlo.");
      }
      metricasOk.push({ tipo: "cociente", nombre, numerador, denominador, factor, sufijo: r.sufijo.slice(0, 20), reglasValor, reglasCambio });
      continue;
    }
    const metricaBI = validarMetricaBI(r);
    if (!metricaBI) return error("Una de las métricas ya no es válida; quítala y vuelve a agregarla.");
    metricasOk.push({ ...metricaBI, reglasValor, reglasCambio });
  }

  return {
    ok: true,
    config: {
      metricas: metricasOk,
      periodos: periodosOk,
      desglose,
      proyectoIds: proyectoIds as string[] | undefined,
      numerosEconomicos: economicos.length > 0 ? economicos : undefined,
      origen: origen === "asistente" ? "asistente" : undefined,
    },
  };
}

export async function ejecutarComparador(config: ConfigComparador): Promise<ResultadoMetricaComparador[]> {
  const ctx: Contexto = {
    periodos: config.periodos.map((p) => ({ desde: parseFechaLocalMx(p.desde)!, hasta: finDelDiaMx(p.hasta)! })),
    llavePeriodos: config.periodos.map((p) => `${p.desde}..${p.hasta}`).join("|"),
    desglose: config.desglose,
    proyectoIds: config.proyectoIds,
    numerosEconomicos: config.numerosEconomicos,
    memo: new Map(),
  };
  return Promise.all(
    config.metricas.map((m) => {
      if (m.tipo === "sla") return ejecutarSla(m, ctx);
      if (m.tipo === "cociente") {
        return Promise.all([ejecutarMetricaBI(m.numerador, ctx), ejecutarMetricaBI(m.denominador, ctx)]).then(([num, den]) => combinarCociente(m, num, den));
      }
      return ejecutarMetricaBI(m, ctx);
    })
  );
}

const FMT_DIA_MX = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA_HORARIA_MX, year: "numeric", month: "2-digit", day: "2-digit" });

/** Primer día ("YYYY-MM-DD" México) con registros en la fuente, sin filtros ni alcance: solo dice desde cuándo existe el dato. */
async function datosDesdeDataset(dataset: DatasetMeta): Promise<string | undefined> {
  // shortcut: el `from` de presupuesto_partida es un producto cruzado (proyecto × categoría × cada mes con gasto o presupuesto): su MIN recorre las tres tablas de gasto y daría el primer gasto, no el primer presupuesto. Se omite; si se necesita, leer MIN(anio, mes) de PresupuestoPartida directo.
  if (dataset.id === "presupuesto_partida") return undefined;
  const desde = await cachearConsultaBI(dataset.id, ["datos-desde"], async () => {
    const [fila] = await prisma.$queryRaw<{ min: Date | null }[]>(
      Prisma.sql`SELECT MIN(${Prisma.raw(fechaComparador(dataset)!)}) AS min FROM ${Prisma.raw(dataset.from)}`
    );
    return fila?.min ? FMT_DIA_MX.format(fila.min) : null;
  });
  return desde ?? undefined;
}

async function ejecutarMetricaBI(m: MetricaBIComparador, ctx: Contexto): Promise<ResultadoMetricaComparador> {
  const { periodos, desglose } = ctx;
  const dataset = obtenerDataset(m.datasetId)!;
  const campo = obtenerCampo(dataset, m.campoId)!;
  const base = { nombre: nombreMetrica(m), sufijo: ejeYSufijo(m.agregacion, campo) };
  // Sin número económico no hay cómo acotar a las unidades elegidas, y un total sin filtrar se leería como el de esas unidades.
  const filtroUnidades = ctx.numerosEconomicos ? condicionCampoIn(dataset, CAMPO_DESGLOSE.unidad, ctx.numerosEconomicos) : Prisma.empty;
  if (!filtroUnidades) {
    return { ...base, total: periodos.map(() => null), filas: [], truncado: false, aviso: `«${dataset.label}» no se puede filtrar por unidad; elige filas por proyecto.` };
  }
  const campoDesglose = desglose === "ninguno" ? undefined : obtenerCampo(dataset, CAMPO_DESGLOSE[desglose]);
  const aviso = desglose !== "ninguno" && !campoDesglose ? `«${dataset.label}» no se puede desglosar por ${desglose}; se muestra solo el total.` : undefined;
  const { condicion: alcance, llave: llaveAlcance } = await unaVez(ctx, `alcance:${dataset.id}`, () => resolverAlcanceProyecto(dataset, ctx.proyectoIds));
  const llave = [
    "comparador",
    campo.id,
    m.agregacion,
    campoDesglose?.id ?? "",
    ctx.llavePeriodos,
    JSON.stringify(m.filtros),
    llaveAlcance,
    JSON.stringify(ctx.numerosEconomicos ?? []),
  ];

  const consulta = () =>
    cachearConsultaBI(dataset.id, llave, async () => {
      const fecha = Prisma.raw(fechaComparador(dataset)!);
      const agregado = metricaExpr(m.agregacion, campo);
      const enPeriodo = periodos.map((p) => Prisma.sql`${fecha} BETWEEN ${p.desde} AND ${p.hasta}`);
      const columnas = enPeriodo.flatMap((cond, i) => [
        Prisma.sql`${agregado} FILTER (WHERE ${cond}) AS ${Prisma.raw(`v${i}`)}`,
        Prisma.sql`COUNT(*) FILTER (WHERE ${cond}) AS ${Prisma.raw(`n${i}`)}`,
      ]);
      const where = construirWhere(dataset, m.filtros, [alcance, filtroUnidades, Prisma.sql`(${Prisma.join(enPeriodo, " OR ")})`]);

      type FilaSql = Record<string, unknown> & { dim?: string | null; es_total?: number };
      // Sin registros en el periodo = null ("sin datos"), salvo en conteo, donde 0 es un dato real.
      const valores = (f: FilaSql) =>
        periodos.map((_, i) => {
          const n = Number(f[`n${i}`] ?? 0);
          const v = f[`v${i}`];
          if (m.agregacion === "conteo") return n;
          return n === 0 || v === null || v === undefined ? null : Number(v);
        });

      if (!campoDesglose) {
        const [fila] = await prisma.$queryRaw<FilaSql[]>(Prisma.sql`SELECT ${Prisma.join(columnas, ", ")} FROM ${Prisma.raw(dataset.from)} ${where}`);
        return { total: valores(fila ?? {}), filas: [] as FilaComparador[], truncado: false };
      }

      const dim = campoExpr(campoDesglose);
      const filasSql = await prisma.$queryRaw<FilaSql[]>(Prisma.sql`
        SELECT ${dim} AS dim, GROUPING(${dim}) AS es_total, ${Prisma.join(columnas, ", ")}
        FROM ${Prisma.raw(dataset.from)}
        ${where}
        GROUP BY GROUPING SETS ((${dim}), ())
        ORDER BY es_total DESC, v0 DESC NULLS LAST, dim
        LIMIT ${MAX_FILAS_DESGLOSE + 2}
      `);
      const totalSql = filasSql.find((f) => Number(f.es_total) === 1);
      const grupos = filasSql.filter((f) => Number(f.es_total) !== 1).map((f) => ({ label: String(f.dim ?? "—"), valores: valores(f) }));
      return { total: valores(totalSql ?? {}), filas: grupos.slice(0, MAX_FILAS_DESGLOSE), truncado: grupos.length > MAX_FILAS_DESGLOSE };
    });

  const [{ total, filas, truncado }, datosDesde] = await Promise.all([
    unaVez(ctx, JSON.stringify([dataset.id, ...llave]), consulta),
    unaVez(ctx, `datos-desde:${dataset.id}`, () => datosDesdeDataset(dataset)),
  ]);
  return { ...base, total, filas, truncado, aviso, datosDesde };
}

const promedio1 = (v: number[]) => (v.length === 0 ? null : Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10);

/** Disponibilidad: promedio simple del % de cada unidad con historial en el periodo (mismo criterio que el SLA mensual por proyecto). */
async function ejecutarSla(m: Extract<MetricaComparador, { tipo: "sla" }>, ctx: Contexto): Promise<ResultadoMetricaComparador> {
  const { periodos, desglose } = ctx;
  const ids = await proyectosEfectivos(ctx.proyectoIds);
  const [unidades, datosDesde] = await Promise.all([
    prisma.unidad.findMany({
      where: { ...(ids === null ? {} : { proyectoId: { in: ids } }), ...(ctx.numerosEconomicos ? { numeroEconomico: { in: ctx.numerosEconomicos } } : {}) },
      select: { numeroEconomico: true, proyecto: { select: { nombre: true } } },
    }),
    // No hay dataset BI que invalide esta llave: basta el TTL del caché (el primer registro del historial no cambia).
    cachearConsultaBI("sla", ["datos-desde"], async () => {
      const { _min } = await prisma.historicoDisponibilidadUnidad.aggregate({ _min: { desde: true } });
      return _min.desde ? FMT_DIA_MX.format(_min.desde) : null;
    }),
  ]);
  // El historial no tiene futuro: un periodo que termina hoy se corta en "ahora" (si no, las horas que faltan contarían como disponibles).
  const ahora = new Date();
  const rangos = periodos.map((p) => ({ desde: p.desde, hasta: p.hasta < ahora ? p.hasta : ahora }));
  const porRango = await calcularSlaPorUnidadesEnRangos(
    unidades.map((u) => u.numeroEconomico),
    rangos
  );
  const valoresDe = (numeros: string[]) =>
    porRango.map((sla) => promedio1(numeros.map((n) => sla.get(n)?.porcentaje).filter((p): p is number => p !== null && p !== undefined)));

  const grupos = new Map<string, string[]>();
  if (desglose !== "ninguno") {
    for (const u of unidades) {
      const clave = desglose === "proyecto" ? u.proyecto?.nombre ?? "Sin proyecto" : u.numeroEconomico;
      const lista = grupos.get(clave) ?? [];
      lista.push(u.numeroEconomico);
      grupos.set(clave, lista);
    }
  }
  // Peor disponibilidad primero (en el periodo base): con el tope de filas, ordenar de mayor a menor dejaría ver solo unidades al 100%.
  const filas = [...grupos]
    .map(([label, numeros]) => ({ label, valores: valoresDe(numeros) }))
    .filter((f) => f.valores.some((v) => v !== null))
    .sort((a, b) => (a.valores[0] ?? 101) - (b.valores[0] ?? 101) || a.label.localeCompare(b.label));

  return {
    nombre: nombreMetrica(m),
    sufijo: "%",
    total: valoresDe(unidades.map((u) => u.numeroEconomico)),
    filas: filas.slice(0, MAX_FILAS_DESGLOSE),
    truncado: filas.length > MAX_FILAS_DESGLOSE,
    aviso: desglose === "proyecto" ? "La disponibilidad por proyecto agrupa cada unidad en su proyecto actual." : undefined,
    datosDesde: datosDesde ?? undefined,
  };
}
