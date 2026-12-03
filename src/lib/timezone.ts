// México eliminó el horario de verano desde 2022 — todo el país queda fijo en
// UTC-6 (America/Mexico_City) todo el año. Los servidores (Vercel) corren en
// UTC, así que cualquier cálculo de "medianoche local" hecho con Date.setHours()
// usa la hora del servidor, no la de México — este módulo centraliza el ajuste.
export const ZONA_HORARIA_MX = "America/Mexico_City";
const OFFSET_MX_HORAS = 6;
const HORA_MS = 3_600_000;

/** Medianoche de "hoy" en hora de México, expresada como el instante UTC correspondiente. */
export function inicioDeHoyMx(): Date {
  const ahoraEnMarcoMx = new Date(Date.now() - OFFSET_MX_HORAS * HORA_MS);
  ahoraEnMarcoMx.setUTCHours(0, 0, 0, 0);
  return new Date(ahoraEnMarcoMx.getTime() + OFFSET_MX_HORAS * HORA_MS);
}

/** Lunes 00:00 de la semana en curso en hora de México, como instante UTC. */
export function inicioDeSemanaMx(ahora = Date.now()): Date {
  const marco = new Date(ahora - OFFSET_MX_HORAS * HORA_MS);
  marco.setUTCHours(0, 0, 0, 0);
  marco.setUTCDate(marco.getUTCDate() - ((marco.getUTCDay() + 6) % 7));
  return new Date(marco.getTime() + OFFSET_MX_HORAS * HORA_MS);
}

/** "YYYY-MM-DD" de hoy en México. new Date().toISOString() da el día UTC: desde las 18:00 MX ya es mañana. */
export function hoyMx(): string {
  return new Date(Date.now() - OFFSET_MX_HORAS * HORA_MS).toISOString().slice(0, 10);
}

/** Medianoche del día 1 del mes actual en hora de México, expresada como instante UTC. */
export function inicioDeMesMx(): Date {
  const ahoraEnMarcoMx = new Date(Date.now() - OFFSET_MX_HORAS * HORA_MS);
  ahoraEnMarcoMx.setUTCDate(1);
  ahoraEnMarcoMx.setUTCHours(0, 0, 0, 0);
  return new Date(ahoraEnMarcoMx.getTime() + OFFSET_MX_HORAS * HORA_MS);
}

/** Medianoche del 1 de enero del año actual en hora de México, expresada como instante UTC. */
export function inicioDeAnioMx(): Date {
  const ahoraEnMarcoMx = new Date(Date.now() - OFFSET_MX_HORAS * HORA_MS);
  return new Date(Date.UTC(ahoraEnMarcoMx.getUTCFullYear(), 0, 1) + OFFSET_MX_HORAS * HORA_MS);
}

/** "YYYY-MM" del mes actual en hora de México, o de un mes desplazado (ej. -1 = mes anterior). */
export function claveMesMx(offsetMeses = 0): string {
  const marco = new Date(inicioDeMesMx().getTime() - OFFSET_MX_HORAS * HORA_MS);
  marco.setUTCMonth(marco.getUTCMonth() + offsetMeses);
  return `${marco.getUTCFullYear()}-${String(marco.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Convierte un valor "YYYY-MM-DD" de un `<input type="date">` (o
 * "YYYY-MM-DDTHH:mm" de `type="datetime-local"`) al instante UTC de esa
 * fecha/hora EN MÉXICO — no llamar `new Date("YYYY-MM-DD")` directo: el
 * constructor de Date interpreta ese formato como medianoche UTC, que al
 * mostrarse convertida a hora de México (fmtFecha) cae en el día anterior
 * (00:00 UTC − 6h = 18:00 del día previo). Vacío/inválido → null.
 */
export function parseFechaLocalMx(valor: string | null | undefined): Date | null {
  if (!valor) return null;
  const m = valor.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (!m) return null;
  const [, anio, mes, dia, hora, min] = m;
  return new Date(
    Date.UTC(Number(anio), Number(mes) - 1, Number(dia), OFFSET_MX_HORAS + Number(hora ?? 0), Number(min ?? 0))
  );
}

/**
 * Fin del día (23:59:59.999 hora de México) de un valor "YYYY-MM-DD" — para
 * el límite "hasta" de un filtro de rango de fechas: sin esto, un filtro
 * `lte: parseFechaLocalMx(hasta)` cae en la MEDIANOCHE de ese día (su inicio,
 * no su fin), excluyendo casi todos los registros del día seleccionado.
 * Vacío/inválido → null.
 */
export function finDelDiaMx(valor: string | null | undefined): Date | null {
  const inicio = parseFechaLocalMx(valor);
  if (!inicio) return null;
  return new Date(inicio.getTime() + 24 * HORA_MS - 1);
}

/**
 * true si el instante trae hora real. Las cargas de combustible importadas sin
 * hora quedan a medianoche de México; con hora, el odómetro GPS es el del
 * momento exacto de la carga y no un estimado del día.
 */
export function tieneHoraMx(fecha: Date | string): boolean {
  return (new Date(fecha).getTime() - OFFSET_MX_HORAS * HORA_MS) % (24 * HORA_MS) !== 0;
}
