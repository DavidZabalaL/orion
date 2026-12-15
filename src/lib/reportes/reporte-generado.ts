import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { EstatusFlotaReporte } from "@/lib/reportes/estatus-flota";
import { sanearOrdenSecciones, sanearSeccionesOcultas, type SeccionReporteId } from "@/lib/reportes/estatus-flota-secciones";

/**
 * Fotos (snapshots) del reporte de Estatus de flota para la página pública
 * /r/[token]: se guardan ya calculadas al enviar o generar el reporte, así la
 * página y los históricos muestran exactamente lo que se envió, sin recalcular.
 */

/** Cómo se pintó el reporte, para que la página se vea igual que el correo y el PDF. */
export type ConfigReporteGenerado = {
  nombre: string;
  ordenSecciones: SeccionReporteId[];
  seccionesOcultas: SeccionReporteId[];
  incluirGeneral: boolean;
  /** Alcance del agente de IA: con bloque General, los proyectos permitidos de quien creó el reporte (null = toda la flota); sin él, solo los proyectos desglosados. */
  alcanceProyectoIds: string[] | null;
};

export type ReporteEnLinea = {
  id: string;
  token: string;
  desde: Date;
  hasta: Date;
  creadoEn: Date;
  recalculado: boolean;
  reporteProgramadoId: string | null;
  config: ConfigReporteGenerado;
  datos: EstatusFlotaReporte;
  /** Fotos del mismo reporte programado (incluida esta), de la más reciente a la más vieja — sin `datos`, solo para el selector de históricos. */
  historial: { token: string; desde: Date; hasta: Date; recalculado: boolean }[];
};

/** Cifras de un bloque (General o un proyecto) en una foto: la tendencia y el «vs reporte anterior» de la página. null = la foto no trae ese dato. */
export type PuntoTendencia = {
  token: string;
  desde: Date;
  hasta: Date;
  sla: number | null;
  gasto: number | null;
  ocMonto: number | null;
  diarioPct: number | null;
  semanalPct: number | null;
  disponibles: number | null;
};

/** Clave "general" o el nombre del proyecto (proyectoLabel); cada lista va de la foto más vieja a la actual. */
export type TendenciaReporte = Record<string, PuntoTendencia[]>;

/** Filas planas (una por foto y bloque, ya en orden cronológico) → una lista por bloque. */
export function agruparTendencia(filas: (PuntoTendencia & { clave: string })[]): TendenciaReporte {
  const porBloque: TendenciaReporte = {};
  for (const { clave, ...punto } of filas) (porBloque[clave] ??= []).push(punto);
  return porBloque;
}

/**
 * Tendencia de la página: las últimas 12 fotos del mismo programado hasta esta
 * (incluida), sin traer `datos` completo — solo las cifras de cada bloque.
 * Aparte de obtenerReportePorToken para que el agente no la pague en cada pregunta.
 */
export async function obtenerTendenciaReporte(reporte: Pick<ReporteEnLinea, "reporteProgramadoId" | "hasta">): Promise<TendenciaReporte> {
  if (!reporte.reporteProgramadoId) return {};
  const filas = await prisma.$queryRaw<(PuntoTendencia & { clave: string })[]>`
    SELECT r."token", r."desde", r."hasta", x.clave,
           (x.b->>'slaPromedio')::float8 AS sla,
           (x.b->>'gastoTotal')::float8 AS gasto,
           (x.b->'ocSinPagar'->>'monto')::float8 AS "ocMonto",
           (x.b->'checklistDiario'->>'pct')::float8 AS "diarioPct",
           (x.b->'checklistSemanal'->>'pct')::float8 AS "semanalPct",
           (x.b->>'unidadesDisponibles')::float8 AS disponibles
    FROM (
      SELECT "token", "desde", "hasta", "datos" FROM "ReporteGenerado"
      WHERE "reporteProgramadoId" = ${reporte.reporteProgramadoId} AND "hasta" <= ${reporte.hasta.toISOString()}::timestamp
      ORDER BY "hasta" DESC LIMIT 12
    ) r
    CROSS JOIN LATERAL (
      SELECT 'general' AS clave, r."datos"->'general' AS b
      UNION ALL
      SELECT e->>'proyectoLabel', e
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r."datos"->'porProyecto') = 'array' THEN r."datos"->'porProyecto' ELSE '[]'::jsonb END) e
    ) x
    ORDER BY r."hasta", x.clave`;
  return agruparTendencia(filas);
}

const TOKEN_VALIDO = /^[A-Za-z0-9_-]{32}$/;

/** 24 bytes aleatorios en base64url = 32 caracteres, no adivinable. */
export function nuevoTokenReporte(): string {
  return randomBytes(24).toString("base64url");
}

export async function crearReporteGenerado(args: {
  datos: EstatusFlotaReporte;
  config: ConfigReporteGenerado;
  reporteProgramadoId?: string | null;
  creadoPorId?: string | null;
  recalculado?: boolean;
}): Promise<{ id: string; token: string }> {
  return prisma.reporteGenerado.create({
    data: {
      token: nuevoTokenReporte(),
      desde: args.datos.desde,
      hasta: args.datos.hasta,
      datos: JSON.parse(JSON.stringify(args.datos)),
      config: args.config,
      reporteProgramadoId: args.reporteProgramadoId ?? null,
      creadoPorId: args.creadoPorId ?? null,
      recalculado: args.recalculado ?? false,
    },
    select: { id: true, token: true },
  });
}

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/** Json guardado → mismo objeto con Date de vuelta (Prisma guarda las fechas de `datos` como texto ISO). */
export function revivirFechas<T>(valor: unknown): T {
  return JSON.parse(JSON.stringify(valor), (_k, v) => (typeof v === "string" && FECHA_ISO.test(v) ? new Date(v) : v)) as T;
}

/** Config guardada → valores seguros. Sin alcance explícito no se concede ninguno ([]); null solo si se guardó null (toda la flota). */
export function leerConfigReporteGenerado(config: unknown): ConfigReporteGenerado {
  const c = (config ?? {}) as Partial<Record<keyof ConfigReporteGenerado, unknown>>;
  return {
    nombre: typeof c.nombre === "string" ? c.nombre : "Estatus de flota",
    ordenSecciones: sanearOrdenSecciones(c.ordenSecciones),
    seccionesOcultas: sanearSeccionesOcultas(c.seccionesOcultas),
    incluirGeneral: c.incluirGeneral !== false,
    alcanceProyectoIds: c.alcanceProyectoIds === null ? null : Array.isArray(c.alcanceProyectoIds) ? c.alcanceProyectoIds.filter((id): id is string => typeof id === "string") : [],
  };
}

/** Resuelve la liga pública. null si el token no tiene el formato o no existe — quien llama responde 404 sin distinguir. */
export async function obtenerReportePorToken(token: string): Promise<ReporteEnLinea | null> {
  if (!TOKEN_VALIDO.test(token)) return null;
  const r = await prisma.reporteGenerado.findUnique({ where: { token } });
  if (!r) return null;
  const historial = r.reporteProgramadoId
    ? await prisma.reporteGenerado.findMany({
        where: { reporteProgramadoId: r.reporteProgramadoId },
        orderBy: { hasta: "desc" },
        take: 60,
        select: { token: true, desde: true, hasta: true, recalculado: true },
      })
    : [{ token: r.token, desde: r.desde, hasta: r.hasta, recalculado: r.recalculado }];
  return {
    id: r.id,
    token: r.token,
    desde: r.desde,
    hasta: r.hasta,
    creadoEn: r.creadoEn,
    recalculado: r.recalculado,
    reporteProgramadoId: r.reporteProgramadoId,
    config: leerConfigReporteGenerado(r.config),
    datos: revivirFechas<EstatusFlotaReporte>(r.datos),
    historial,
  };
}
