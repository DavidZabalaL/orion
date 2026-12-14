/**
 * Secciones del PDF de "Estatus de flota" (ver EstatusFlotaDocument) y su
 * orden por default — quien configura el reporte (EstatusFlotaModal) puede
 * reordenarlas; el orden elegido viaja con la config del envío automático
 * (ConfigEstatusFlotaProgramado) para que el correo semanal respete el mismo
 * orden que se ve en pantalla.
 */
export type SeccionReporteId =
  | "indicadoresDashboard"
  | "resumenBreve"
  | "tablaProyectos"
  | "disponibilidad"
  | "presupuestoPartidas"
  | "mesVsMes"
  | "flotaPorProyecto"
  | "proximosServicios"
  | "unidadesNoDisponibles"
  | "siniestros"
  | "ocSinPagar"
  | "apoyosComprasFinanzas"
  | "checklistsPendientes"
  | "checklistsRealizados"
  | "movimientoSinTurno"
  | "gpsSinMovimiento"
  | "datosAdicionales";

export const SECCION_REPORTE_LABEL: Record<SeccionReporteId, string> = {
  indicadoresDashboard: "Indicadores del dashboard actual",
  resumenBreve: "Resumen breve",
  tablaProyectos: "Por proyecto (unidades, SLA, gasto por partida y presupuesto)",
  disponibilidad: "Disponibilidad (SLA del periodo y unidades al corte, con su cuadre)",
  presupuestoPartidas: "Presupuesto anual vs. ejercido por partida",
  mesVsMes: "Mes contra mes (meses completos)",
  flotaPorProyecto: "Flota por proyecto",
  proximosServicios: "Próximos servicios",
  unidadesNoDisponibles: "Unidades no disponibles (detalle)",
  siniestros: "Siniestros del periodo y acumulado anual",
  ocSinPagar: "OC sin pagar por estatus",
  apoyosComprasFinanzas: "Apoyos de compras y finanzas",
  checklistsPendientes: "Checklists pendientes (diarios y semanales)",
  checklistsRealizados: "Checklists realizados (diarios y semanales)",
  movimientoSinTurno: "Movimiento sin turno (alerta)",
  gpsSinMovimiento: "Unidades sin movimiento GPS (incluye sin reporte)",
  datosAdicionales: "Datos adicionales",
};

export const ORDEN_SECCIONES_DEFAULT: SeccionReporteId[] = [
  "indicadoresDashboard",
  "resumenBreve",
  "tablaProyectos",
  "disponibilidad",
  "presupuestoPartidas",
  "mesVsMes",
  "flotaPorProyecto",
  "proximosServicios",
  "unidadesNoDisponibles",
  "siniestros",
  "ocSinPagar",
  "apoyosComprasFinanzas",
  "checklistsPendientes",
  "checklistsRealizados",
  "movimientoSinTurno",
  "gpsSinMovimiento",
  "datosAdicionales",
];

const SET_SECCIONES_VALIDAS = new Set<string>(ORDEN_SECCIONES_DEFAULT);

/** Ids de antes de dic-2026 que siguen en configuraciones guardadas → su sección actual. */
const SECCION_RENOMBRADA: Record<string, SeccionReporteId> = { resumen: "disponibilidad", disponibilidadGasto: "presupuestoPartidas", gpsSinReporte: "gpsSinMovimiento" };

/**
 * Sanea un orden guardado/recibido de fuentes no confiables (JSON en BD,
 * input de un server action): traduce ids viejos, descarta los desconocidos y
 * mete cada sección válida que falte justo después de la que la precede en el
 * orden por default — así una sección nueva aparece en su lugar (ej. el
 * resumen breve arriba) y nunca desaparece de un reporte con un orden viejo.
 */
export function sanearOrdenSecciones(orden: unknown): SeccionReporteId[] {
  const recibido = Array.isArray(orden)
    ? orden.map((id) => (typeof id === "string" ? SECCION_RENOMBRADA[id] ?? id : id)).filter((id): id is SeccionReporteId => typeof id === "string" && SET_SECCIONES_VALIDAS.has(id))
    : [];
  const resultado = Array.from(new Set(recibido));
  ORDEN_SECCIONES_DEFAULT.forEach((id, i) => {
    if (resultado.includes(id)) return;
    const previa = ORDEN_SECCIONES_DEFAULT.slice(0, i).reverse().find((p) => resultado.includes(p));
    resultado.splice(previa ? resultado.indexOf(previa) + 1 : 0, 0, id);
  });
  return resultado;
}

/** Secciones que quien configura el reporte deshabilitó — sanea igual que el orden (JSON de BD / input de server action). gpsSinReporte no se traduce: ocultarla no debe ocultar la lista fusionada de sin movimiento. */
export function sanearSeccionesOcultas(ocultas: unknown): SeccionReporteId[] {
  if (!Array.isArray(ocultas)) return [];
  const traducidas = ocultas.map((id) => (id === "gpsSinReporte" ? id : typeof id === "string" ? SECCION_RENOMBRADA[id] ?? id : id));
  return ORDEN_SECCIONES_DEFAULT.filter((id) => traducidas.includes(id));
}

/** Orden final a pintar: el orden guardado sin las secciones deshabilitadas. */
export function seccionesVisibles(orden: unknown, ocultas: unknown): SeccionReporteId[] {
  const fuera = sanearSeccionesOcultas(ocultas);
  return sanearOrdenSecciones(orden).filter((id) => !fuera.includes(id));
}
