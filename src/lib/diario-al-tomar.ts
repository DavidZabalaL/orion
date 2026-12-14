// Regla del checklist diario al tomar una unidad en Mi Turno (dic-2026): se
// pide solo cuando la unidad cambia de manos. Lógica pura que usa tomarUnidad;
// el reporte mide lo mismo con diasConCambioDeOperador (checklist-turno.ts).

/** Una toma de Mi Turno (BitacoraUsoUnidad). Persona = operadorId o, si no hay, usuarioId. */
type Toma = { operadorId?: string | null; usuarioId?: string | null };

const persona = (t: Toma) => t.operadorId ?? t.usuarioId ?? null;

/** true si la toma `nueva` es de otra persona que la `anterior` de la unidad (o es la primera) y la unidad aún no tiene checklist DIARIO hoy. */
export function requiereDiarioAlTomar(nueva: Toma, anterior: Toma | null, tieneDiarioHoy: boolean): boolean {
  return !tieneDiarioHoy && (anterior === null || persona(anterior) !== persona(nueva));
}
