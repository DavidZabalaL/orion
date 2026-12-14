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
