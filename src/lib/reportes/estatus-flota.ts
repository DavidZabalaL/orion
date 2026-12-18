import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { calcularSlaPorUnidadesEnRangos } from "@/lib/sla-disponibilidad";
import { obtenerPresupuestoDelMes, type ResumenPresupuestoMes } from "@/lib/presupuesto";
import { proyectoDeRegistro } from "@/lib/gasto-unidad";
import { calcularCamposExtra } from "@/lib/reportes/campos-extra";
import { diasConCambioDeOperador, diasConMovimientoSinTurno, type DiaCambioOperador } from "@/lib/checklist-turno";
import type { CampoExtraSeleccionado, CampoExtraResultado } from "@/lib/reportes/campos-extra-tipos";
import type {
  EstatusUnidad,
  MotivoIndisponibilidad,
  CategoriaGasto,
  TipoVehiculo,
  TipoSiniestro,
  EstatusSiniestro,
  EstatusGasto,
} from "@/generated/prisma/enums";
import type { SlaUnidad } from "@/lib/sla-disponibilidad-tipos";

import {
  agruparDias,
  armarFilasProyecto,
  armarMesVsMes,
  armarOcSinPagar,
  armarPresupuestoPorPartida,
  armarResumenTexto,
  cumplimientoDiario,
  cumplimientoSemanal,
  detalleDias,
  estadoAlCorte,
  fmtDiaHoraMx,
  mesYAnioDeCorte,
  mesesCompletos,
  notasCuadre,
  porCategoria,
  promedioSla,
  sumaMontos,
  type RangoMes,
  type ValoresMes,
} from "@/lib/reportes/estatus-flota-resumen";

export {
  TIPO_SINIESTRO_LABEL,
  ESTATUS_SINIESTRO_LABEL,
  ESTATUS_GASTO_LABEL,
} from "@/lib/reportes/estatus-flota-labels";

/** Renglón de las listas de unidades del reporte (checklists y GPS) — `detalle` ya viene como texto para que PDF y correo lo muestren igual. */
export type UnidadReporteItem = {
  numeroEconomico: string;
  vehiculo: string | null;
  proyecto: string | null;
  detalle: string;
};

export type ChecklistsPorTipo = { diarios: UnidadReporteItem[]; semanales: UnidadReporteItem[] };

export type SiniestroReporteItem = {
  id: string;
  folio: string;
  numeroEconomico: string;
  vehiculo: string | null;
  proyecto: string | null;
  fecha: Date;
  tipo: TipoSiniestro;
  estatus: EstatusSiniestro;
  costo: number | null;
  descripcion: string;
};

export type ApoyoReporteItem = {
  id: string;
  numeroEconomico: string | null;
  vehiculo: string | null;
  proyecto: string | null;
  departamento: "Compras" | "Finanzas" | "Sin departamento";
  categoria: CategoriaGasto;
  fecha: Date;
  costo: number;
  descripcion: string | null;
  proveedor: string | null;
  servicio: string | null;
  estatus: EstatusGasto;
  sc: string | null;
  odc: string | null;
  fechaPago: Date | null;
};

const DIA_MS = 24 * 60 * 60 * 1000;
const HORIZONTE_PROXIMO_SERVICIO_DIAS = 7;
const CATEGORIAS_MANTENIMIENTO: CategoriaGasto[] = ["MANTENIMIENTO_PREVENTIVO", "MANTENIMIENTO_CORRECTIVO"];

export type IndisponibilidadUnidad = {
  numeroEconomico: string;
  /** Marca + modelo del vehículo (ej. "Toyota Hilux") — null si la unidad no existe más en Unidad (caso raro, dato histórico). */
  vehiculo: string | null;
  tipoVehiculo: TipoVehiculo | null;
  /** Nombre del proyecto al que pertenece la unidad — null si no tiene proyecto asignado. */
  proyecto: string | null;
  motivo: MotivoIndisponibilidad | "SIN_MOTIVO";
  motivoDetalle: string | null;
  /** Solo cuando motivo=MANTENIMIENTO: categoría del último gasto de mantenimiento registrado de la unidad en el periodo, si existe. */
  tipoMantenimiento: CategoriaGasto | null;
  /** Solo cuando motivo=MANTENIMIENTO: fecha de ingreso a taller del gasto más reciente del periodo, si existe. */
  fechaIngresoTaller: Date | null;
  /** Solo cuando motivo=MANTENIMIENTO: fecha estimada de salida del taller del gasto más reciente del periodo, si existe. */
  fechaEstimadaSalida: Date | null;
  /** Solo cuando motivo=MANTENIMIENTO: costo del gasto de mantenimiento más reciente del periodo, si existe. */
  costoMantenimiento: number | null;
};

export type ProximoServicio = {
  numeroEconomico: string;
  categoria: CategoriaGasto;
  fecha: Date;
  /** Nombre del proyecto al que pertenece la unidad — null si no tiene proyecto asignado. */
  proyecto: string | null;
};

/** Conteo de unidades activas por tipo de vehículo, para un proyecto — mismo desglose que el widget "Flota por tipo y zona" del dashboard. */
export type FlotaProyecto = {
  proyecto: string;
  porTipo: Partial<Record<TipoVehiculo, number>>;
  total: number;
};

/** Una fila de la tabla «Por proyecto» de arriba del reporte. Mismas fuentes y criterios que los totales del alcance, para que las filas sumen el total. */
export type FilaProyectoReporte = {
  proyecto: string;
  /** Unidades activas (no BAJA) = disponiblesAlCorte + noDisponiblesAlCorte. */
  totalUnidades: number;
  disponiblesAlCorte: number;
  noDisponiblesAlCorte: number;
  slaPromedio: number | null;
  /** Gasto del periodo [desde, hasta] por partida — mismas 3 fuentes que `gastoPorCategoria`. */
  gastoPorCategoria: { categoria: CategoriaGasto; monto: number }[];
  gastoTotal: number;
  /** Presupuesto del año de `hasta` (suma de PresupuestoPartida) y ejercido del 1 de enero a `hasta`. */
  presupuestoAnual: number;
  gastoAcumuladoAnio: number;
  /** gastoAcumuladoAnio / presupuestoAnual × 100, SIN tope (rojo solo si > 100). null sin presupuesto. */
  pctPresupuestoAnual: number | null;
};

/** De dónde sale cada número de unidades del alcance, para que se lean juntos sin conocer la plataforma. */
export type CuadreUnidades = {
  /** Todas las unidades del alcance, incluidas las de BAJA. */
  registradas: number;
  bajas: number;
  /** registradas − bajas = disponiblesAlCorte + noDisponiblesAlCorte. */
  activas: number;
  disponiblesAlCorte: number;
  noDisponiblesAlCorte: number;
  /** GPS de las activas en el periodo: gpsMovieron + gpsSinMovimiento + gpsSinReporte = activas. */
  gpsMovieron: number;
  gpsSinMovimiento: number;
  gpsSinReporte: number;
  /** Explicaciones en texto llano, armadas con reglas fijas (sin IA) — ej. por qué el SLA del periodo y el conteo al corte difieren. */
  notas: string[];
};

/** Presupuesto anual vs. ejercido a la fecha, por partida (año de `hasta`). Gasto de una partida sin presupuesto: presupuestoAnual 0 y pct null. */
export type PresupuestoPartidaReporte = {
  categoria: CategoriaGasto;
  presupuestoAnual: number;
  ejercido: number;
  /** ejercido / presupuestoAnual × 100, SIN tope (rojo solo si > 100). */
  pct: number | null;
};

export type OcSinPagarItem = {
  id: string;
  proyecto: string | null;
  numeroEconomico: string | null;
  categoria: CategoriaGasto;
  estatus: EstatusGasto;
  sc: string | null;
  odc: string | null;
  proveedor: string | null;
  fecha: Date;
  costo: number;
  /** Departamento al que se pidió el apoyo; opcional porque las fotos anteriores al 2026-12-18 no lo guardaron. */
  departamento?: "Compras" | "Finanzas";
};

/** Gastos con SC u ODC que no están PAGADO ni CANCELADO (todas, incluidas REALIZADO), al corte `hasta`. */
export type OcSinPagarReporte = {
  total: number;
  monto: number;
  porEstatus: { estatus: EstatusGasto; cantidad: number; monto: number }[];
  /** Con solicitud de compra (SC) pero todavía sin orden de compra (ODC). */
  scSinOdc: number;
  items: OcSinPagarItem[];
};

/** Mes contra mes con meses COMPLETOS: el último mes cerrado antes de `hasta` contra el anterior. */
export type MesVsMesReporte = {
  mesActual: { etiqueta: string; desde: Date; hasta: Date };
  mesAnterior: { etiqueta: string; desde: Date; hasta: Date };
  filas: {
    indicador: string;
    actual: number | null;
    anterior: number | null;
    formato: "pct" | "mxn" | "num";
    /** true si subir es bueno (ej. SLA); false si subir es malo (ej. gasto, siniestros). */
    mejorSiSube: boolean;
  }[];
};

export type EstatusFlota = {
  proyectoLabel: string;
  desde: Date;
  hasta: Date;
  slaPromedio: number | null;
  unidadesDisponibles: number;
  unidadesNoDisponibles: number;
  /** Unidades activas (no BAJA) = unidadesDisponibles + unidadesNoDisponibles. */
  totalUnidades: number;
  porEstatus: { estatus: EstatusUnidad; cantidad: number }[];
  porMotivo: { motivo: MotivoIndisponibilidad | "SIN_MOTIVO"; cantidad: number }[];
  /** Desglose por unidad de las no disponibles — motivo, detalle y, si aplica, tipo de mantenimiento. */
  indisponibilidadDetalle: IndisponibilidadUnidad[];
  /** Unidades con mantenimiento programado (no realizado aún) dentro de los próximos 7 días desde `hasta`. */
  proximosServicios: ProximoServicio[];
  /** Flota activa (no BAJA) desglosada por proyecto y tipo de vehículo — igual que "Flota por tipo y zona" del dashboard. Un renglón por proyecto con al menos una unidad en este alcance. */
  flotaPorProyecto: FlotaProyecto[];
  /** Gasto del periodo: GastoVehicular (sin CANCELADO ni sus capturas GASOLINA/CASETAS) + Combustible + Tag, como la ficha de unidad y el BI. En un alcance por proyecto cada gasto cuenta en UN solo proyecto (ver proyectoDelGasto). */
  gastoTotal: number;
  gastoPorCategoria: { categoria: CategoriaGasto; monto: number }[];
  /** Mismo desglose que `gastoPorCategoria`, pero acotado al mes en curso (del 1° del mes de la fecha de México de `hasta` a `hasta`) en vez del periodo completo del reporte — se muestra siempre junto al del periodo, para no confundir un periodo corto (ej. 7 días) con el gasto del mes. */
  gastoTotalMes: number;
  gastoPorCategoriaMes: { categoria: CategoriaGasto; monto: number }[];
  /** Asignado vs. gastado del mes en curso (a la fecha `hasta`), para este alcance de proyectos; `gastoMes` = `gastoTotalMes`. */
  presupuestoMes: ResumenPresupuestoMes;
  /** Suma de PresupuestoPartida del año de la fecha de México de `hasta` para los proyectos de este alcance — independiente del mes en curso (a diferencia de `presupuestoMes`). */
  presupuestoAnual: number;
  /** Gasto acumulado del año de `hasta` (del 1 de enero a `hasta`), mismas 3 fuentes que `gastoTotal` — se muestra junto a `presupuestoAnual` para comparar lo presupuestado contra lo realmente gastado en lo que va del año. */
  gastoAcumuladoAnio: number;
  /** Desglose por partida de `gastoAcumuladoAnio` (1 de enero del año de `hasta` a `hasta`). */
  gastoPorCategoriaAnio: { categoria: CategoriaGasto; monto: number }[];
  /** Total de checklists (cualquier tipo) registrados en el periodo [desde, hasta]. */
  totalChecklists: number;
  /** Checklists (cualquier tipo) capturados por día en promedio, en unidades de este alcance, dentro de [desde, hasta]. */
  checklistsPromedioDiario: number;
  /** Siniestros registrados en el periodo [desde, hasta]. */
  siniestrosPeriodo: number;
  /** Siniestros acumulados en el año de `hasta` (1 de enero a `hasta`). */
  siniestrosAcumuladoAnio: number;
  /** Detalle de los siniestros ocurridos en el periodo del reporte. */
  siniestrosDetalle: SiniestroReporteItem[];
  /** Solicitudes de apoyo marcadas para el departamento de Compras. */
  apoyosCompras: ApoyoReporteItem[];
  /** Solicitudes de apoyo marcadas para el departamento de Finanzas. */
  apoyosFinanzas: ApoyoReporteItem[];
  /** Solicitudes de apoyo sin departamento específico asignado. */
  apoyosOtros: ApoyoReporteItem[];
  /** Total importe apoyos de compras. */
  totalApoyosCompras: number;
  /** Total importe apoyos de finanzas. */
  totalApoyosFinanzas: number;
  /** Datos adicionales elegidos libremente por quien configuró el reporte — ver src/lib/reportes/campos-extra.ts. */
  camposExtra: CampoExtraResultado[];
  /** Diarios: unidades (no BAJA) con días de cambio de operador en Mi Turno sin diario, con esas fechas. Semanales: disponibles al corte sin semanal en el periodo. */
  checklistsPendientes: ChecklistsPorTipo;
  /** Unidades (no BAJA) con al menos un checklist de ese tipo en el periodo. */
  checklistsRealizados: ChecklistsPorTipo;
  /** Unidades (no BAJA) sin movimiento GPS (< 1 km) en el periodo, incluidas las que no reportaron; el detalle dice cuál es el caso. */
  gpsSinMovimiento: UnidadReporteItem[];

  // ── Contrato dic-2026 (rama feat/reporte-en-linea) ─────────────────────────
  /** Resumen breve en viñetas, armado con reglas fijas (sin IA). */
  resumenTexto: string[];
  /** Tabla «Por proyecto»: una fila por proyecto del alcance. */
  filasProyecto: FilaProyectoReporte[];
  cuadre: CuadreUnidades;
  presupuestoPorPartida: PresupuestoPartidaReporte[];
  ocSinPagar: OcSinPagarReporte;
  /** Base = días en que la unidad cambió de operador en Mi Turno (ver src/lib/checklist-turno.ts). */
  checklistDiario: { diasConCambio: number; diasConDiario: number; pct: number | null };
  /** Base = unidades disponibles al corte. */
  checklistSemanal: { disponibles: number; conSemanal: number; pct: number | null };
  /** Alerta: unidades con días de movimiento GPS (≥ 1 km) sin nadie con la unidad tomada en Mi Turno; `detalle` lista los días. */
  movimientoSinTurno: UnidadReporteItem[];
  /** null cuando no se calcula (ej. sin un mes completo anterior con datos). */
  mesVsMes: MesVsMesReporte | null;
  // Opcionales: las fotos guardadas antes del 2026-12-18 no los traen.
  /** Mes en curso por partida: gastado contra lo presupuestado en PresupuestoPartida para ese mes (pct sin tope; null sin presupuesto). */
  presupuestoMesPorPartida?: { categoria: CategoriaGasto; presupuesto: number; ejercido: number; pct: number | null }[];
  /** Enero al mes de `hasta`: presupuesto (PresupuestoPartida) y gasto de cada mes, mismas fuentes y atribución que el resto. */
  presupuestoPorMes?: { mes: number; presupuesto: number; ejercido: number }[];
};

const ts = (fecha: Date) => Prisma.sql`${fecha.toISOString()}::timestamp`;

/**
 * Proyecto al que se atribuye un gasto (alias g = GastoVehicular, c = Combustible,
 * t = Tag), mismo criterio que proyectoDeRegistro (src/lib/gasto-unidad.ts, desglose
 * «Por proyecto» de la ficha de unidad): el proyecto grabado en el registro
 * (proyectoReportanteId, que se rellenó en oct-2026 con el proyecto del momento, o el
 * historicoProyecto del GastoVehicular) o, si no tiene, el periodo del historial de la
 * unidad que cubre la fecha. Sin ninguno queda NULL («Sin proyecto»), nunca el proyecto
 * actual de la unidad. Así cada gasto cuenta en UN solo proyecto.
 */
function proyectoDelGasto(alias: "g" | "c" | "t") {
  return Prisma.raw(`COALESCE(${alias}."proyectoReportanteId", ${alias === "g" ? `hp."proyectoId", ` : ""}(
    SELECT h."proyectoId" FROM "UnidadHistoricoProyecto" h
    WHERE h."numeroEconomico" = ${alias}."numeroEconomico" AND h."fechaInicio" <= ${alias}."fecha"
      AND (h."fechaFin" IS NULL OR h."fechaFin" > ${alias}."fecha")
    ORDER BY h."fechaInicio" DESC LIMIT 1))`);
}

const alcanceAtribuido = (proyectoIds: string[] | null) =>
  proyectoIds !== null ? Prisma.sql`WHERE x."proyectoId" = ANY(${proyectoIds}::text[])` : Prisma.empty;

type RangosGasto = Record<"periodo" | "mes" | "anio" | "mesActual" | "mesAnterior", { desde: Date; hasta: Date }>;
type FilaGastoSql = { proyectoId: string | null; categoria: CategoriaGasto } & Record<keyof RangosGasto, number>;

/**
 * Gasto por proyecto atribuido y partida, sumado para cada rango con una sola lectura —
 * mismas fuentes que la ficha de unidad (src/lib/gasto-unidad.ts) y el BI: GastoVehicular
 * sin CANCELADO ni sus capturas GASOLINA/CASETAS, Combustible.costo como GASOLINA (cargas
 * reales del Módulo D) y Tag.monto como CASETAS (peajes del Módulo E).
 */
function gastoPorProyectoYPartida(proyectoIds: string[] | null, rangos: RangosGasto) {
  const inicio = new Date(Math.min(...Object.values(rangos).map((r) => r.desde.getTime())));
  const fin = new Date(Math.max(...Object.values(rangos).map((r) => r.hasta.getTime())));
  const suma = (r: { desde: Date; hasta: Date }) => Prisma.sql`COALESCE(SUM(x.monto) FILTER (WHERE x.fecha >= ${ts(r.desde)} AND x.fecha <= ${ts(r.hasta)}), 0)::float8`;
  return prisma.$queryRaw<FilaGastoSql[]>`
    SELECT x."proyectoId", x.categoria, ${suma(rangos.periodo)} AS periodo, ${suma(rangos.mes)} AS mes, ${suma(rangos.anio)} AS anio,
           ${suma(rangos.mesActual)} AS "mesActual", ${suma(rangos.mesAnterior)} AS "mesAnterior"
    FROM ${fuentesGasto(inicio, fin)}
    ${alcanceAtribuido(proyectoIds)}
    GROUP BY 1, 2`;
}

/** Gasto de cada mes del año al corte (mismas fuentes y atribución); el mes es el de la fecha guardada, como los rangos de mes del reporte. */
function gastoPorMes(proyectoIds: string[] | null, inicioAnio: Date, hasta: Date) {
  return prisma.$queryRaw<{ mes: number; monto: number }[]>`
    SELECT EXTRACT(MONTH FROM x.fecha)::int AS mes, COALESCE(SUM(x.monto), 0)::float8 AS monto
    FROM ${fuentesGasto(inicioAnio, hasta)}
    ${alcanceAtribuido(proyectoIds)}
    GROUP BY 1`;
}

/** Las tres fuentes del gasto como subconsulta `x` (categoria, fecha, monto, proyectoId). */
function fuentesGasto(inicio: Date, fin: Date) {
  return Prisma.sql`(
      SELECT g."categoria"::text AS categoria, g."fecha" AS fecha, g."costo" AS monto, ${proyectoDelGasto("g")} AS "proyectoId"
      FROM "GastoVehicular" g LEFT JOIN "UnidadHistoricoProyecto" hp ON hp."id" = g."historicoProyectoId"
      WHERE g."fecha" >= ${ts(inicio)} AND g."fecha" <= ${ts(fin)}
        AND g."estatus" <> 'CANCELADO' AND g."categoria" NOT IN ('GASOLINA', 'CASETAS')
      UNION ALL
      SELECT 'GASOLINA', c."fecha", c."costo", ${proyectoDelGasto("c")}
      FROM "Combustible" c WHERE c."fecha" >= ${ts(inicio)} AND c."fecha" <= ${ts(fin)}
      UNION ALL
      SELECT 'CASETAS', t."fecha", t."monto", ${proyectoDelGasto("t")}
      FROM "Tag" t WHERE t."fecha" >= ${ts(inicio)} AND t."fecha" <= ${ts(fin)}
    ) x`;
}

type FilaOcSql = Omit<OcSinPagarItem, "proyecto" | "proveedor" | "departamento"> & { proyectoId: string | null; departamento: "Compras" | "Finanzas" };

/**
 * OC sin pagar: gastos con SC u ODC que no están PAGADO ni CANCELADO (incluye REALIZADO), de cualquier fecha hasta el corte,
 * y solo los que son apoyo de Compras o Finanzas (dirección, 2026-12-18).
 */
function ocSinPagarDelAlcance(proyectoIds: string[] | null, hasta: Date) {
  return prisma.$queryRaw<FilaOcSql[]>`
    SELECT x.* FROM (
      SELECT g."id", g."numeroEconomico", g."categoria"::text AS categoria, g."estatus"::text AS estatus,
             NULLIF(btrim(g."sc"), '') AS sc, NULLIF(btrim(g."odc"), '') AS odc, g."fecha", g."costo"::float8 AS costo,
             ${proyectoDelGasto("g")} AS "proyectoId", da."nombre" AS departamento
      FROM "GastoVehicular" g LEFT JOIN "UnidadHistoricoProyecto" hp ON hp."id" = g."historicoProyectoId"
      JOIN "DepartamentoApoyo" da ON da."id" = g."departamentoApoyoId" AND da."nombre" IN ('Compras', 'Finanzas')
      WHERE g."estatus" NOT IN ('PAGADO', 'CANCELADO') AND g."fecha" <= ${ts(hasta)}
        AND (NULLIF(btrim(g."sc"), '') IS NOT NULL OR NULLIF(btrim(g."odc"), '') IS NOT NULL)
    ) x
    ${alcanceAtribuido(proyectoIds)}
    ORDER BY x."fecha" DESC`;
}

/**
 * Calcula los 5 bloques del reporte de "Estatus semanal de flota" (SLA,
 * disponibilidad, estatus, motivos de indisponibilidad, gastos) para un
 * alcance de proyectos y un rango de fechas arbitrarios — usado tanto por la
 * descarga/envío inmediato como por el envío automático programado (ver
 * src/lib/bi/motor-reportes.ts). `proyectoIds: null` = todas las unidades
 * ("General").
 */
export async function calcularEstatusFlota({
  proyectoIds,
  desde,
  hasta,
  proyectoLabel,
  camposExtraSeleccionados = [],
}: {
  proyectoIds: string[] | null;
  desde: Date;
  hasta: Date;
  proyectoLabel: string;
  /** Datos adicionales elegidos en el configurador del reporte — ver EstatusFlotaModal. */
  camposExtraSeleccionados?: CampoExtraSeleccionado[];
}): Promise<EstatusFlota> {
  const filtroProyecto = proyectoIds !== null ? { proyectoId: { in: proyectoIds } } : {};

  const unidades = await prisma.unidad.findMany({
    where: filtroProyecto,
    select: { numeroEconomico: true, estatus: true, marca: true, unidadModelo: true, tipoVehiculo: true, proyectoId: true, proyecto: { select: { nombre: true } } },
  });
  const economicos = unidades.map((u) => u.numeroEconomico);
  const infoPorEconomico = new Map(unidades.map((u) => [u.numeroEconomico, u]));

  // Flota por proyecto y tipo — mismo desglose que "Flota por tipo y zona"
  // del dashboard: solo unidades activas (no BAJA), agrupadas por proyecto.
  const flotaPorProyectoMapa = new Map<string, Partial<Record<TipoVehiculo, number>>>();
  for (const u of unidades) {
    if (u.estatus === "BAJA") continue;
    const etiquetaProyecto = u.proyecto?.nombre ?? "Sin proyecto";
    const porTipo = flotaPorProyectoMapa.get(etiquetaProyecto) ?? {};
    porTipo[u.tipoVehiculo] = (porTipo[u.tipoVehiculo] ?? 0) + 1;
    flotaPorProyectoMapa.set(etiquetaProyecto, porTipo);
  }
  const flotaPorProyecto: FlotaProyecto[] = Array.from(flotaPorProyectoMapa, ([proyecto, porTipo]) => ({
    proyecto,
    porTipo,
    total: Object.values(porTipo).reduce((a, b) => a + (b ?? 0), 0),
  })).sort((a, b) => b.total - a.total);

  // Estatus de flota: es un estado actual (no hay historico de `estatus`,
  // solo de `disponibilidad`), igual criterio que los widgets de /unidades.
  const porEstatusMapa = new Map<EstatusUnidad, number>();
  for (const u of unidades) porEstatusMapa.set(u.estatus, (porEstatusMapa.get(u.estatus) ?? 0) + 1);
  const porEstatus = Array.from(porEstatusMapa, ([estatus, cantidad]) => ({ estatus, cantidad }));

  // Disponibilidad y motivo "a la fecha `hasta`": se leen del histórico (el
  // periodo abierto en ese momento), no del estado actual de Unidad — así el
  // reporte de un periodo pasado no queda contaminado por cambios recientes.
  // Sin periodo cubriendo `hasta` = nunca se ha apagado antes de esa fecha =
  // disponible (el default de Unidad.disponibilidad). La misma lectura sirve
  // para el cierre de los dos meses de «mes contra mes».
  const meses = mesesCompletos(hasta);
  const economicosNoBaja = unidades.filter((u) => u.estatus !== "BAJA").map((u) => u.numeroEconomico);
  const periodos = economicosNoBaja.length > 0
    ? await prisma.historicoDisponibilidadUnidad.findMany({
        where: { numeroEconomico: { in: economicosNoBaja }, desde: { lte: hasta }, OR: [{ hasta: null }, { hasta: { gt: meses.anterior.hasta } }] },
        orderBy: { desde: "desc" },
        select: { numeroEconomico: true, disponible: true, motivo: true, motivoDetalle: true, desde: true, hasta: true },
      })
    : [];
  const periodoPorEconomico = estadoAlCorte(periodos, hasta);

  let unidadesDisponibles = 0;
  const disponiblesAlCorte: string[] = [];
  const porMotivoMapa = new Map<MotivoIndisponibilidad | "SIN_MOTIVO", number>();
  const noDisponibles: { numeroEconomico: string; motivo: MotivoIndisponibilidad | "SIN_MOTIVO"; motivoDetalle: string | null }[] = [];
  for (const numeroEconomico of economicosNoBaja) {
    const periodo = periodoPorEconomico.get(numeroEconomico);
    const disponible = periodo?.disponible ?? true;
    if (disponible) {
      unidadesDisponibles++;
      disponiblesAlCorte.push(numeroEconomico);
    } else {
      const motivo = periodo?.motivo ?? "SIN_MOTIVO";
      porMotivoMapa.set(motivo, (porMotivoMapa.get(motivo) ?? 0) + 1);
      noDisponibles.push({ numeroEconomico, motivo, motivoDetalle: periodo?.motivoDetalle ?? null });
    }
  }
  const unidadesNoDisponibles = economicosNoBaja.length - unidadesDisponibles;
  const porMotivo = Array.from(porMotivoMapa, ([motivo, cantidad]) => ({ motivo, cantidad }));

  // Para las no disponibles por MANTENIMIENTO, se cruza con GastoVehicular
  // del periodo para saber si fue preventivo o correctivo — el histórico de
  // disponibilidad no distingue el tipo, solo GastoVehicular lo tiene.
  const economicosEnMantenimiento = noDisponibles.filter((n) => n.motivo === "MANTENIMIENTO").map((n) => n.numeroEconomico);

  // Apoyos de Compras/Finanzas: este filtro solo acota la lectura a los que PUEDEN
  // atribuirse al alcance; cuál sí, lo decide proyectoDeRegistro abajo (un solo proyecto).
  const posiblesDelAlcance = proyectoIds !== null
    ? {
        OR: [
          { proyectoReportanteId: { in: proyectoIds } },
          { historicoProyecto: { proyectoId: { in: proyectoIds } } },
          { unidad: { historicosProyecto: { some: { proyectoId: { in: proyectoIds } } } } },
        ],
      }
    : {};
  // Checklists/día promedio: cuenta simple de registros de las unidades de
  // este alcance dentro del rango, entre el número de días del rango.
  const diasPeriodo = Math.max(1, Math.round((hasta.getTime() - desde.getTime()) / DIA_MS));
  // Mes en curso "a la fecha `hasta`" y acumulado del año, por la fecha de México
  // de `hasta` (el corte de fin de mes no salta al mes siguiente); el presupuesto
  // del mes y el anual usan el mismo mes y año. Se calcula siempre (no solo cuando
  // el periodo elegido es "este mes"), para que el reporte nunca confunda el gasto
  // de un periodo corto (ej. 7 días) con el del mes completo.
  const { anio, mes, inicioMes, inicioAnio } = mesYAnioDeCorte(hasta);

  const filtroProyectoSiniestro = proyectoIds !== null ? { unidad: { proyectoId: { in: proyectoIds } } } : {};
  const contarSiniestros = (rango: { desde: Date; hasta: Date }) =>
    prisma.siniestro.count({ where: { fecha: { gte: rango.desde, lte: rango.hasta }, ...filtroProyectoSiniestro } });

  const [
    mantenimientosDelPeriodo, proximosServiciosRaw, slaRangos,
    gastoRaw, presupuestoMes, totalChecklists, camposExtra, presupuestoRaw,
    siniestrosPeriodoRaw, siniestrosAnioCount, siniestrosMesActual, siniestrosMesAnterior, apoyosRaw,
    posicionesGpsPeriodo, checklistsPorUnidadRaw, ultimoGpsRaw,
    diasCambio, diasCambioMesActual, diasCambioMesAnterior, diasMovSinTurno, semanalesMeses,
    ocRaw, proyectosAlcance, gastoMesesRaw,
  ] = await Promise.all([
    economicosEnMantenimiento.length > 0
      ? prisma.gastoVehicular.findMany({
          where: { numeroEconomico: { in: economicosEnMantenimiento }, categoria: { in: CATEGORIAS_MANTENIMIENTO }, estatus: { not: "CANCELADO" }, fecha: { gte: desde, lte: hasta } },
          orderBy: { fecha: "desc" },
          select: { numeroEconomico: true, categoria: true, fechaIngresoTaller: true, fechaEstimadaSalida: true, costo: true },
        })
      : Promise.resolve([]),
    // Mantenimiento programado (aún no realizado) dentro de los próximos 7 días
    // desde el corte del reporte — para anticipar servicios de la semana siguiente.
    economicosNoBaja.length > 0
      ? prisma.gastoVehicular.findMany({
          where: {
            numeroEconomico: { in: economicosNoBaja },
            categoria: { in: CATEGORIAS_MANTENIMIENTO },
            estatus: "PROGRAMADO",
            fecha: { gte: hasta, lte: new Date(hasta.getTime() + HORIZONTE_PROXIMO_SERVICIO_DIAS * DIA_MS) },
          },
          orderBy: { fecha: "asc" },
          select: { numeroEconomico: true, categoria: true, fecha: true },
        })
      : Promise.resolve([]),
    // SLA del periodo y de los dos meses completos — mismo motor que /unidades,
    // una sola lectura del historial.
    calcularSlaPorUnidadesEnRangos(economicosNoBaja, [{ desde, hasta }, meses.actual, meses.anterior]),
    gastoPorProyectoYPartida(proyectoIds, {
      periodo: { desde, hasta },
      mes: { desde: inicioMes, hasta },
      anio: { desde: inicioAnio, hasta },
      mesActual: meses.actual,
      mesAnterior: meses.anterior,
    }),
    obtenerPresupuestoDelMes(proyectoIds, anio, mes),
    economicos.length > 0
      ? prisma.checklist.count({ where: { numeroEconomico: { in: economicos }, fecha: { gte: desde, lte: hasta } } })
      : Promise.resolve(0),
    calcularCamposExtra(camposExtraSeleccionados, proyectoIds, desde, hasta),
    // Mismo dato que el widget "Presupuesto Anual" del dashboard (dataset BI
    // "presupuesto_partida"): partidas presupuestadas del año de `hasta` —
    // Proyecto.presupuestoAprobadoAnual existe en el schema pero no se usa en
    // la práctica (siempre 0), así que no sirve aquí.
    prisma.presupuestoPartida.groupBy({
      by: ["proyectoId", "categoria", "mes"],
      where: { anio, ...(proyectoIds !== null ? { proyectoId: { in: proyectoIds } } : {}) },
      _sum: { montoPresupuestado: true },
    }),
    prisma.siniestro.findMany({
      where: { fecha: { gte: desde, lte: hasta }, ...filtroProyectoSiniestro },
      orderBy: { fecha: "desc" },
      select: {
        id: true,
        folio: true,
        numeroEconomico: true,
        fecha: true,
        tipo: true,
        estatus: true,
        descripcion: true,
        costoReparacion: true,
        costoArrastre: true,
        estimacionDanos: true,
        unidad: { select: { marca: true, unidadModelo: true, proyecto: { select: { nombre: true } } } },
      },
    }),
    contarSiniestros({ desde: inicioAnio, hasta }),
    contarSiniestros(meses.actual),
    contarSiniestros(meses.anterior),
    prisma.gastoVehicular.findMany({
      where: {
        ...posiblesDelAlcance,
        AND: [
          { OR: [{ apoyoPago: true }, { departamentoApoyoId: { not: null } }] },
          {
            OR: [
              { fecha: { gte: desde, lte: hasta } },
              { estatus: { notIn: ["REALIZADO", "PAGADO", "CANCELADO"] }, fecha: { lte: hasta } },
            ],
          },
        ],
      },
      orderBy: { fecha: "desc" },
      select: {
        id: true,
        numeroEconomico: true,
        categoria: true,
        descripcion: true,
        fecha: true,
        costo: true,
        proveedor: true,
        servicio: true,
        estatus: true,
        sc: true,
        odc: true,
        fechaPago: true,
        departamentoApoyo: { select: { nombre: true } },
        proyectoReportanteId: true,
        historicoProyecto: { select: { proyectoId: true } },
        // Mismo desempate que proyectoDelGasto si dos periodos se enciman: el que empezó después.
        unidad: { select: { marca: true, unidadModelo: true, historicosProyecto: { orderBy: { fechaInicio: "desc" }, select: { proyectoId: true, fechaInicio: true, fechaFin: true } } } },
      },
    }),
    economicosNoBaja.length > 0
      ? prisma.posicionGPS.groupBy({
          by: ["numeroEconomico"],
          where: {
            numeroEconomico: { in: economicosNoBaja },
            timestamp: { gte: desde, lte: hasta },
            kmValidado: { not: null },
            esAnomalo: false,
          },
          _min: { kmValidado: true },
          _max: { kmValidado: true },
        })
      : Promise.resolve([]),
    economicosNoBaja.length > 0
      ? prisma.checklist.groupBy({
          by: ["numeroEconomico", "tipo"],
          where: { numeroEconomico: { in: economicosNoBaja }, tipo: { in: ["DIARIO", "SEMANAL"] }, fecha: { gte: desde, lte: hasta } },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    // Último reporte GPS de cada unidad al corte: LATERAL + LIMIT 1 usa el
    // índice (numeroEconomico, timestamp) sin recorrer todo el histórico.
    economicosNoBaja.length > 0
      ? prisma.$queryRaw<{ numeroEconomico: string; ultimo: Date | null }[]>`
          SELECT e.ne AS "numeroEconomico", p.ts AS "ultimo"
          FROM unnest(${economicosNoBaja}::text[]) AS e(ne)
          LEFT JOIN LATERAL (
            SELECT g."timestamp" AS ts FROM "PosicionGPS" g
            WHERE g."numeroEconomico" = e.ne AND g."timestamp" <= ${hasta.toISOString()}::timestamp
            ORDER BY g."timestamp" DESC LIMIT 1
          ) p ON true`
      : Promise.resolve([]),
    // Checklist diario: solo se pide en los días con cambio de operador en Mi Turno.
    diasConCambioDeOperador(economicosNoBaja, desde, hasta),
    diasConCambioDeOperador(economicosNoBaja, meses.actual.desde, meses.actual.hasta),
    diasConCambioDeOperador(economicosNoBaja, meses.anterior.desde, meses.anterior.hasta),
    diasConMovimientoSinTurno(economicosNoBaja, desde, hasta),
    economicosNoBaja.length > 0
      ? prisma.checklist.findMany({
          where: { numeroEconomico: { in: economicosNoBaja }, tipo: "SEMANAL", fecha: { gte: meses.anterior.desde, lte: meses.actual.hasta } },
          select: { numeroEconomico: true, fecha: true },
        })
      : Promise.resolve([]),
    ocSinPagarDelAlcance(proyectoIds, hasta),
    prisma.proyecto.findMany({ where: proyectoIds !== null ? { id: { in: proyectoIds } } : {}, select: { id: true, nombre: true } }),
    gastoPorMes(proyectoIds, inicioAnio, hasta),
  ]);
  const nombreProyecto = new Map(proyectosAlcance.map((p) => [p.id, p.nombre]));

  const mantenimientoPorEconomico = new Map<string, { categoria: CategoriaGasto; fechaIngresoTaller: Date | null; fechaEstimadaSalida: Date | null; costo: number }>();
  for (const m of mantenimientosDelPeriodo) {
    if (m.numeroEconomico && !mantenimientoPorEconomico.has(m.numeroEconomico)) {
      mantenimientoPorEconomico.set(m.numeroEconomico, { categoria: m.categoria, fechaIngresoTaller: m.fechaIngresoTaller, fechaEstimadaSalida: m.fechaEstimadaSalida, costo: Number(m.costo) });
    }
  }
  const indisponibilidadDetalle: IndisponibilidadUnidad[] = noDisponibles.map((n) => {
    const mantenimiento = n.motivo === "MANTENIMIENTO" ? mantenimientoPorEconomico.get(n.numeroEconomico) : undefined;
    return {
      ...n,
      vehiculo: (() => {
        const info = infoPorEconomico.get(n.numeroEconomico);
        return info ? `${info.marca} ${info.unidadModelo}` : null;
      })(),
      tipoVehiculo: infoPorEconomico.get(n.numeroEconomico)?.tipoVehiculo ?? null,
      proyecto: infoPorEconomico.get(n.numeroEconomico)?.proyecto?.nombre ?? null,
      tipoMantenimiento: mantenimiento?.categoria ?? null,
      fechaIngresoTaller: mantenimiento?.fechaIngresoTaller ?? null,
      fechaEstimadaSalida: mantenimiento?.fechaEstimadaSalida ?? null,
      costoMantenimiento: mantenimiento?.costo ?? null,
    };
  });

  const proximosServicios: ProximoServicio[] = proximosServiciosRaw.flatMap((p) =>
    p.numeroEconomico !== null
      ? [{ numeroEconomico: p.numeroEconomico, categoria: p.categoria, fecha: p.fecha, proyecto: infoPorEconomico.get(p.numeroEconomico)?.proyecto?.nombre ?? null }]
      : []
  );

  const [slaPorUnidad, slaMesActual, slaMesAnterior] = slaRangos;
  const slaPromedio = promedioSla(Array.from(slaPorUnidad.values(), (s) => s.porcentaje));

  const presupuestoPartidas = presupuestoRaw.map((p) => ({ proyectoId: p.proyectoId, categoria: p.categoria, mes: p.mes, monto: Number(p._sum.montoPresupuestado ?? 0) }));
  const presupuestoAnual = sumaMontos(presupuestoPartidas);
  const checklistsPromedioDiario = Math.round((totalChecklists / diasPeriodo) * 10) / 10;

  // Umbral de 1 km para descartar ruido de GPS — misma lógica que el módulo de Checklists.
  const UMBRAL_MOVIMIENTO_KM = 1;
  const economicosMovidos = new Set(
    posicionesGpsPeriodo
      .filter(
        (p) =>
          p._min.kmValidado !== null &&
          p._max.kmValidado !== null &&
          p._max.kmValidado - p._min.kmValidado >= UMBRAL_MOVIMIENTO_KM
      )
      .map((p) => p.numeroEconomico)
  );
  const unidadesMovieron = economicosMovidos.size;

  const itemUnidad = (numeroEconomico: string, detalle: string): UnidadReporteItem => {
    const info = infoPorEconomico.get(numeroEconomico);
    return { numeroEconomico, vehiculo: info ? `${info.marca} ${info.unidadModelo}` : null, proyecto: info?.proyecto?.nombre ?? null, detalle };
  };
  const conteoChecklists = new Map<string, { diarios: number; semanales: number }>();
  for (const c of checklistsPorUnidadRaw) {
    const conteo = conteoChecklists.get(c.numeroEconomico) ?? { diarios: 0, semanales: 0 };
    if (c.tipo === "DIARIO") conteo.diarios += c._count._all;
    else conteo.semanales += c._count._all;
    conteoChecklists.set(c.numeroEconomico, conteo);
  }
  const diasSinDiario = agruparDias(diasCambio.filter((d) => !d.conDiario));
  const diasSinTurno = agruparDias(diasMovSinTurno);
  const disponibles = new Set(disponiblesAlCorte);
  const ultimoGps = new Map(ultimoGpsRaw.map((r) => [r.numeroEconomico, r.ultimo ? new Date(r.ultimo) : null]));
  const kmPeriodo = new Map(posicionesGpsPeriodo.map((p) => [p.numeroEconomico, p._min.kmValidado !== null && p._max.kmValidado !== null ? p._max.kmValidado - p._min.kmValidado : null]));
  const checklistsPendientes: ChecklistsPorTipo = { diarios: [], semanales: [] };
  const checklistsRealizados: ChecklistsPorTipo = { diarios: [], semanales: [] };
  const gpsSinMovimiento: UnidadReporteItem[] = [];
  const movimientoSinTurno: UnidadReporteItem[] = [];
  let sinReporteGps = 0;
  for (const e of [...economicosNoBaja].sort((a, b) => a.localeCompare(b, "es", { numeric: true }))) {
    const conteo = conteoChecklists.get(e) ?? { diarios: 0, semanales: 0 };
    if (conteo.diarios > 0) checklistsRealizados.diarios.push(itemUnidad(e, `${conteo.diarios} diario(s)`));
    const dias = diasSinDiario.get(e);
    if (dias) checklistsPendientes.diarios.push(itemUnidad(e, detalleDias(dias)));
    if (conteo.semanales > 0) checklistsRealizados.semanales.push(itemUnidad(e, `${conteo.semanales} semanal(es)`));
    else if (disponibles.has(e)) checklistsPendientes.semanales.push(itemUnidad(e, "Sin semanal en el periodo"));
    const sinTurno = diasSinTurno.get(e);
    if (sinTurno) movimientoSinTurno.push(itemUnidad(e, detalleDias(sinTurno)));

    // Una sola lista «sin movimiento»: incluye las que no reportaron GPS en el periodo.
    const ultimo = ultimoGps.get(e) ?? null;
    if (!ultimo || ultimo < desde) {
      sinReporteGps++;
      gpsSinMovimiento.push(itemUnidad(e, ultimo ? `Sin reporte GPS desde ${fmtDiaHoraMx(ultimo)}` : "Sin reportes registrados"));
    } else if (!economicosMovidos.has(e)) {
      const km = kmPeriodo.get(e);
      gpsSinMovimiento.push(itemUnidad(e, km != null ? `${km} km en el periodo` : "Sin km validado en el periodo"));
    }
  }
  const checklistDiario = cumplimientoDiario(diasCambio);
  const checklistSemanal = cumplimientoSemanal(disponiblesAlCorte, new Set(checklistsPorUnidadRaw.filter((c) => c.tipo === "SEMANAL").map((c) => c.numeroEconomico)));

  const siniestrosDetalle: SiniestroReporteItem[] = siniestrosPeriodoRaw.map((s) => {
    const reparacion = Number(s.costoReparacion ?? 0);
    const arrastre = Number(s.costoArrastre ?? 0);
    const totalCostos = reparacion + arrastre;
    const costo = totalCostos > 0 ? totalCostos : (s.estimacionDanos !== null ? Number(s.estimacionDanos) : null);
    return {
      id: s.id,
      folio: s.folio,
      numeroEconomico: s.numeroEconomico,
      vehiculo: s.unidad ? `${s.unidad.marca} ${s.unidad.unidadModelo}` : null,
      proyecto: s.unidad?.proyecto?.nombre ?? null,
      fecha: s.fecha,
      tipo: s.tipo,
      estatus: s.estatus,
      costo,
      descripcion: s.descripcion,
    };
  });

  const apoyosCompras: ApoyoReporteItem[] = [];
  const apoyosFinanzas: ApoyoReporteItem[] = [];
  const apoyosOtros: ApoyoReporteItem[] = [];

  for (const a of apoyosRaw) {
    // Un solo proyecto por apoyo, el mismo que su gasto (y que el desglose de la ficha de unidad).
    const proyectoId = proyectoDeRegistro(a.fecha, a.proyectoReportanteId ?? a.historicoProyecto?.proyectoId, a.unidad?.historicosProyecto ?? []);
    if (proyectoIds !== null && (proyectoId === null || !proyectoIds.includes(proyectoId))) continue;
    const deptoNombre = a.departamentoApoyo?.nombre;
    const item: ApoyoReporteItem = {
      id: a.id,
      numeroEconomico: a.numeroEconomico,
      vehiculo: a.unidad ? `${a.unidad.marca} ${a.unidad.unidadModelo}` : null,
      proyecto: proyectoId ? nombreProyecto.get(proyectoId) ?? null : null,
      departamento: deptoNombre === "Compras" ? "Compras" : deptoNombre === "Finanzas" ? "Finanzas" : "Sin departamento",
      categoria: a.categoria,
      fecha: a.fecha,
      costo: Number(a.costo),
      descripcion: a.descripcion,
      proveedor: a.proveedor,
      servicio: a.servicio,
      estatus: a.estatus,
      sc: a.sc,
      odc: a.odc,
      fechaPago: a.fechaPago,
    };
    if (deptoNombre === "Compras") {
      apoyosCompras.push(item);
    } else if (deptoNombre === "Finanzas") {
      apoyosFinanzas.push(item);
    } else {
      apoyosOtros.push(item);
    }
  }

  const totalApoyosCompras = apoyosCompras.reduce((acc, a) => acc + a.costo, 0);
  const totalApoyosFinanzas = apoyosFinanzas.reduce((acc, a) => acc + a.costo, 0);

  // Gasto por partida de cada rango (periodo, mes en curso, año y meses de mes
  // contra mes), todo de la misma consulta y con la misma atribución a proyecto.
  const gastoDe = (rango: keyof RangosGasto) => porCategoria(gastoRaw.map((g) => ({ categoria: g.categoria, monto: g[rango] })));
  const gastoPorCategoria = gastoDe("periodo");
  const gastoTotal = sumaMontos(gastoPorCategoria);
  const gastoPorCategoriaMes = gastoDe("mes");
  const gastoTotalMes = sumaMontos(gastoPorCategoriaMes);
  const gastoPorCategoriaAnio = gastoDe("anio");
  const gastoAcumuladoAnio = sumaMontos(gastoPorCategoriaAnio);

  const filasProyecto = armarFilasProyecto({
    proyectos: proyectosAlcance,
    unidades: economicosNoBaja.map((e) => ({ proyectoId: infoPorEconomico.get(e)?.proyectoId ?? null, disponible: disponibles.has(e), sla: slaPorUnidad.get(e)?.porcentaje ?? null })),
    gasto: gastoRaw,
    presupuesto: presupuestoPartidas,
  });
  const presupuestoPorPartida = armarPresupuestoPorPartida(presupuestoPartidas, gastoPorCategoriaAnio);
  const presupuestoMesPorPartida = armarPresupuestoPorPartida(presupuestoPartidas.filter((p) => p.mes === mes), gastoPorCategoriaMes).map(({ presupuestoAnual, ...p }) => ({ ...p, presupuesto: presupuestoAnual }));
  const presupuestoPorMes = Array.from({ length: mes }, (_, i) => ({
    mes: i + 1,
    presupuesto: sumaMontos(presupuestoPartidas.filter((p) => p.mes === i + 1)),
    ejercido: gastoMesesRaw.find((g) => g.mes === i + 1)?.monto ?? 0,
  }));
  const ocSinPagar = armarOcSinPagar(
    ocRaw.map(({ proyectoId, ...o }) => ({
      ...o,
      proyecto: proyectoId ? nombreProyecto.get(proyectoId) ?? null : null,
      // shortcut: sin proveedor porque puede ser una persona física y la liga del reporte es pública; llenarlo si se confirma que siempre son empresas.
      proveedor: null,
      fecha: new Date(o.fecha),
    }))
  );

  // Mes contra mes: las mismas funciones que el periodo, con los límites de cada mes completo.
  const valoresMes = (rango: RangoMes, sla: Map<string, SlaUnidad>, gasto: "mesActual" | "mesAnterior", siniestros: number, dias: DiaCambioOperador[]): ValoresMes => {
    const estado = estadoAlCorte(periodos, rango.hasta);
    const conSemanal = new Set(semanalesMeses.filter((c) => c.fecha >= rango.desde && c.fecha <= rango.hasta).map((c) => c.numeroEconomico));
    return {
      sla: promedioSla(Array.from(sla.values(), (s) => s.porcentaje)),
      gasto: gastoDe(gasto),
      siniestros,
      pctDiario: cumplimientoDiario(dias).pct,
      pctSemanal: cumplimientoSemanal(economicosNoBaja.filter((e) => estado.get(e)?.disponible ?? true), conSemanal).pct,
    };
  };
  const mesVsMes = armarMesVsMes(
    meses,
    valoresMes(meses.actual, slaMesActual, "mesActual", siniestrosMesActual, diasCambioMesActual),
    valoresMes(meses.anterior, slaMesAnterior, "mesAnterior", siniestrosMesAnterior, diasCambioMesAnterior)
  );

  const conteosCuadre = {
    registradas: economicos.length,
    bajas: economicos.length - economicosNoBaja.length,
    activas: economicosNoBaja.length,
    disponiblesAlCorte: unidadesDisponibles,
    noDisponiblesAlCorte: unidadesNoDisponibles,
    gpsMovieron: unidadesMovieron,
    gpsSinMovimiento: gpsSinMovimiento.length - sinReporteGps,
    gpsSinReporte: sinReporteGps,
  };

  return {
    proyectoLabel,
    desde,
    hasta,
    slaPromedio,
    unidadesDisponibles,
    unidadesNoDisponibles,
    totalUnidades: economicosNoBaja.length,
    porEstatus,
    porMotivo,
    indisponibilidadDetalle,
    proximosServicios,
    flotaPorProyecto,
    gastoTotal,
    gastoPorCategoria,
    gastoTotalMes,
    gastoPorCategoriaMes,
    presupuestoMes: { ...presupuestoMes, gastoMes: gastoTotalMes },
    presupuestoAnual,
    gastoAcumuladoAnio,
    gastoPorCategoriaAnio,
    totalChecklists,
    checklistsPromedioDiario,
    siniestrosPeriodo: siniestrosPeriodoRaw.length,
    siniestrosAcumuladoAnio: siniestrosAnioCount,
    siniestrosDetalle,
    apoyosCompras,
    apoyosFinanzas,
    apoyosOtros,
    totalApoyosCompras,
    totalApoyosFinanzas,
    camposExtra,
    checklistsPendientes,
    checklistsRealizados,
    gpsSinMovimiento,
    resumenTexto: armarResumenTexto({
      cuadre: conteosCuadre,
      slaPromedio,
      hasta,
      gastoTotal,
      gastoPorCategoria,
      anio,
      presupuestoAnual,
      gastoAcumuladoAnio,
      presupuestoPorPartida,
      checklistDiario,
      checklistSemanal,
      movimientoSinTurno: movimientoSinTurno.length,
      ocSinPagar,
    }),
    filasProyecto,
    cuadre: { ...conteosCuadre, notas: notasCuadre({ cuadre: conteosCuadre, porMotivo, slaPromedio, desde, hasta, checklistDiario, checklistSemanal, filasProyecto }) },
    presupuestoPorPartida,
    ocSinPagar,
    checklistDiario,
    checklistSemanal,
    movimientoSinTurno,
    mesVsMes,
    presupuestoMesPorPartida,
    presupuestoPorMes,
  };
}

export type EstatusFlotaReporte = {
  desde: Date;
  hasta: Date;
  /** Alcance completo permitido (todos los proyectos del usuario, o toda la flota sin restricción) — siempre presente, sin importar qué se haya seleccionado. */
  general: EstatusFlota;
  /** Un bloque por cada proyecto seleccionado, mismo orden que se seleccionaron. */
  porProyecto: EstatusFlota[];
};

/**
 * Reporte completo de "Estatus semanal de flota": resumen general y desglose
 * individual por proyecto seleccionado — un único cálculo reutilizado tanto
 * por la descarga/envío inmediato como por el envío automático programado
 * (ver src/app/(app)/dashboards/actions.ts y src/lib/bi/motor-reportes.ts).
 * (Antes también incluía un resumen combinado de la selección — se quitó por
 * duplicar el resumen general cuando ambos se mostraban a la vez.)
 */
export async function calcularEstatusFlotaReporte({
  proyectoIdsPermitidos,
  proyectoIdsSeleccionados,
  desde,
  hasta,
  camposExtraSeleccionados = [],
}: {
  /** null = sin restricción de proyecto (Administrador/rol global, o el cron sin sesión). */
  proyectoIdsPermitidos: string[] | null;
  proyectoIdsSeleccionados: string[] | null;
  desde: Date;
  hasta: Date;
  camposExtraSeleccionados?: CampoExtraSeleccionado[];
}): Promise<EstatusFlotaReporte> {
  // Consignación y Presidencia no van en los reportes (dirección, 2026-12-18): ni bloque propio ni en el General, que así
  // cuadra con los proyectos visibles (sin «Sin proyecto»). Orión y las consultas BI del asistente las siguen viendo (alcance de la foto intacto).
  // shortcut: se reconocen por nombre; si hay más proyectos así, pasar a un campo en Proyecto.
  const fuera = await prisma.proyecto.findMany({ where: { OR: ["consignaci", "presidencia"].map((t) => ({ nombre: { contains: t, mode: "insensitive" as const } })) }, select: { id: true } });
  const fueraIds = new Set(fuera.map((p) => p.id));
  if (fueraIds.size > 0) {
    proyectoIdsPermitidos = (proyectoIdsPermitidos ?? (await prisma.proyecto.findMany({ select: { id: true } })).map((p) => p.id)).filter((id) => !fueraIds.has(id));
    proyectoIdsSeleccionados = proyectoIdsSeleccionados?.filter((id) => !fueraIds.has(id)) ?? null;
  }
  const seleccion = proyectoIdsSeleccionados ?? [];

  const proyectos = seleccion.length > 0
    ? await prisma.proyecto.findMany({ where: { id: { in: seleccion } }, select: { id: true, nombre: true } })
    : [];
  const nombrePorId = new Map(proyectos.map((p) => [p.id, p.nombre]));

  const [general, porProyecto] = await Promise.all([
    calcularEstatusFlota({ proyectoIds: proyectoIdsPermitidos, desde, hasta, proyectoLabel: "General", camposExtraSeleccionados }),
    Promise.all(
      seleccion.map((id) => calcularEstatusFlota({ proyectoIds: [id], desde, hasta, proyectoLabel: nombrePorId.get(id) ?? id, camposExtraSeleccionados }))
    ),
  ]);

  return { desde, hasta, general, porProyecto };
}
