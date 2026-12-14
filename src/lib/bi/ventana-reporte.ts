// Fechas de envío de un reporte programado y periodo de datos que cubre cada
// envío. Lo comparten el envío real (motor-reportes.ts) y la reconstrucción de
// históricos (prisma/scripts/reconstruir-reportes-generados.ts), para que una
// foto reconstruida cubra exactamente lo que habría cubierto el correo.
// México no tiene horario de verano desde 2022: UTC-6 fijo (ver src/lib/timezone.ts).
import type { FrecuenciaReporte } from "@/generated/prisma/enums";

const HORA_MS = 3_600_000;
const DIA_MS = 24 * HORA_MS;
const OFFSET_MX_MS = 6 * HORA_MS;

/** Medianoche (hora de México) del día al que pertenece `instante`, como instante UTC. */
export function inicioDelDiaMx(instante: Date): Date {
  return new Date(Math.floor((instante.getTime() - OFFSET_MX_MS) / DIA_MS) * DIA_MS + OFFSET_MX_MS);
}

/**
 * Periodo de datos de un envío hecho en `envio`: los `periodoDias` días
 * completos anteriores (hasta ayer 23:59:59.999 MX), es decir, lo que pasó en
 * el periodo ya cerrado; o, con `incluirHoy`, los mismos N días con el último
 * siendo hoy hasta el momento del envío (datos de hoy parciales).
 */
export function ventanaEnvio(envio: Date, periodoDias: number, incluirHoy: boolean): { desde: Date; hasta: Date } {
  const hoy = inicioDelDiaMx(envio).getTime();
  return incluirHoy
    ? { desde: new Date(hoy - (periodoDias - 1) * DIA_MS), hasta: envio }
    : { desde: new Date(hoy - periodoDias * DIA_MS), hasta: new Date(hoy - 1) };
}

type Programacion = { frecuencia: FrecuenciaReporte; hora: string; diaSemana: number; diaMes: number };

/**
 * true si al reporte le toca salir el día (hora de México) que empieza en
 * `inicioDia`. Misma regla que el cron (src/app/api/cron/reportes-programados/route.ts):
 * SEMANAL el `diaSemana` (0 = domingo); MENSUAL el `diaMes`, o el último día si el mes es más corto.
 */
export function tocaEnvioElDia(prog: Programacion, inicioDia: Date): boolean {
  if (prog.frecuencia === "DIARIO") return true;
  const marco = new Date(inicioDia.getTime() - OFFSET_MX_MS); // sus campos UTC son la fecha en México
  if (prog.frecuencia === "SEMANAL") return marco.getUTCDay() === prog.diaSemana;
  const ultimoDiaDelMes = new Date(Date.UTC(marco.getUTCFullYear(), marco.getUTCMonth() + 1, 0)).getUTCDate();
  return marco.getUTCDate() === Math.min(prog.diaMes, ultimoDiaDelMes);
}

/** Instantes en que el cron habría enviado el reporte entre `desde` y `hasta` (inclusive), a la hora configurada. */
export function enviosEntre(prog: Programacion, desde: Date, hasta: Date): Date[] {
  const hora = Number(prog.hora.split(":")[0]);
  if (!Number.isFinite(hora)) return [];
  const envios: Date[] = [];
  for (let dia = inicioDelDiaMx(desde).getTime(); dia <= hasta.getTime(); dia += DIA_MS) {
    const envio = new Date(dia + hora * HORA_MS);
    if (envio >= desde && envio <= hasta && tocaEnvioElDia(prog, new Date(dia))) envios.push(envio);
  }
  return envios;
}
