import { prisma } from "@/lib/prisma";

/**
 * Regla del checklist diario (dic-2026): se pide SOLO cuando la unidad cambia
 * de manos en Mi Turno — una toma (BitacoraUsoUnidad) de una persona distinta
 * a la de la toma anterior de esa unidad, o la primera toma registrada de la
 * unidad. Persona = operadorId o, si no hay, usuarioId (una misma cuenta
 * siempre resuelve a la misma identidad, ver identidad-turno.ts).
 *
 * Días en hora de México, con la misma conversión que ya usa el reporte de
 * Estatus de flota (los timestamps se guardan en UTC sin zona).
 */
export type DiaCambioOperador = { numeroEconomico: string; dia: string; conDiario: boolean };

/** Días (YYYY-MM-DD) del rango en que cada unidad cambió de operador, y si ese día tiene checklist DIARIO. */
export async function diasConCambioDeOperador(economicos: string[], desde: Date, hasta: Date): Promise<DiaCambioOperador[]> {
  if (economicos.length === 0) return [];
  // La ventana LAG recorre también las tomas previas a `desde`, para saber si la primera del rango fue de otra persona.
  return prisma.$queryRaw<DiaCambioOperador[]>`
    WITH tomas AS (
      SELECT b."numeroEconomico" AS ne, b."inicio",
             COALESCE(b."operadorId", b."usuarioId") AS persona,
             LAG(COALESCE(b."operadorId", b."usuarioId")) OVER (PARTITION BY b."numeroEconomico" ORDER BY b."inicio") AS anterior
      FROM "BitacoraUsoUnidad" b
      WHERE b."numeroEconomico" = ANY(${economicos}::text[]) AND b."inicio" <= ${hasta.toISOString()}::timestamp
    ), dias AS (
      SELECT DISTINCT ne, ((inicio AT TIME ZONE 'UTC') AT TIME ZONE 'America/Mexico_City')::date AS dia
      FROM tomas
      WHERE inicio >= ${desde.toISOString()}::timestamp AND persona IS DISTINCT FROM anterior
    )
    SELECT d.ne AS "numeroEconomico", to_char(d.dia, 'YYYY-MM-DD') AS dia,
           EXISTS (
             SELECT 1 FROM "Checklist" ck
             WHERE ck."numeroEconomico" = d.ne AND ck."tipo" = 'DIARIO'
               AND ((ck."fecha" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Mexico_City')::date = d.dia
           ) AS "conDiario"
    FROM dias d
    ORDER BY 1, 2`;
}

export type DiaMovimientoSinTurno = { numeroEconomico: string; dia: string; km: number };

/**
 * Alerta «movimiento sin turno»: días (YYYY-MM-DD) en que la unidad se movió
 * ≥ 1 km según GPS y nadie la tenía tomada en Mi Turno ese día. Mismo umbral
 * y filtros de GPS que el reporte (kmValidado, sin anómalos).
 */
export async function diasConMovimientoSinTurno(economicos: string[], desde: Date, hasta: Date): Promise<DiaMovimientoSinTurno[]> {
  if (economicos.length === 0) return [];
  // shortcut: granularidad de día (una toma a cualquier hora cubre el día completo); si hace falta, comparar por hora.
  return prisma.$queryRaw<DiaMovimientoSinTurno[]>`
    WITH mov AS (
      SELECT g."numeroEconomico" AS ne,
             ((g."timestamp" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Mexico_City')::date AS dia,
             MAX(g."kmValidado") - MIN(g."kmValidado") AS km
      FROM "PosicionGPS" g
      WHERE g."numeroEconomico" = ANY(${economicos}::text[])
        AND g."timestamp" >= ${desde.toISOString()}::timestamp AND g."timestamp" <= ${hasta.toISOString()}::timestamp
        AND g."kmValidado" IS NOT NULL AND g."esAnomalo" = false
      GROUP BY 1, 2
      HAVING MAX(g."kmValidado") - MIN(g."kmValidado") >= 1
    )
    SELECT m.ne AS "numeroEconomico", to_char(m.dia, 'YYYY-MM-DD') AS dia, m.km::float8 AS km
    FROM mov m
    WHERE NOT EXISTS (
      SELECT 1 FROM "BitacoraUsoUnidad" b
      WHERE b."numeroEconomico" = m.ne
        AND ((b."inicio" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Mexico_City')::date <= m.dia
        AND (b."fin" IS NULL OR ((b."fin" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Mexico_City')::date >= m.dia)
    )
    ORDER BY 1, 2`;
}
