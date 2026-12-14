// Lógica pura del reporte de Estatus de flota (sin Prisma): cuadres, filas por
// proyecto, presupuesto por partida, OC sin pagar, mes contra mes y el resumen
// en texto. Todo sale de números ya calculados en estatus-flota.ts, con reglas
// fijas (sin IA) y sin nombres de personas: la liga del reporte es pública.
// Autoverificación: npx tsx src/lib/reportes/estatus-flota-resumen.check.ts
import type { CategoriaGasto, EstatusGasto, MotivoIndisponibilidad } from "@/generated/prisma/enums";
import type {
  CuadreUnidades,
  FilaProyectoReporte,
  MesVsMesReporte,
  OcSinPagarItem,
  OcSinPagarReporte,
  PresupuestoPartidaReporte,
} from "@/lib/reportes/estatus-flota";
import { ESTATUS_GASTO_LABEL, LABEL_MOTIVO } from "@/lib/reportes/estatus-flota-labels";
import { CATEGORIA_GASTO_LABEL } from "@/lib/categorias-gasto";
import { NOMBRE_MES } from "@/lib/sla-disponibilidad-tipos";
import { ZONA_HORARIA_MX } from "@/lib/timezone";
import { inicioDelDiaMx } from "@/lib/bi/ventana-reporte";
import { fmtMoney } from "@/lib/formato";

export const SIN_PROYECTO = "Sin proyecto";

type MontoCategoria = { categoria: CategoriaGasto; monto: number };
type ConteosCuadre = Omit<CuadreUnidades, "notas">;

/** parte / base × 100, redondeado y SIN tope (puede pasar de 100); null si no hay base. */
export function porcentaje(parte: number, base: number, decimales = 0): number | null {
  if (!(base > 0)) return null;
  const factor = 10 ** decimales;
  return Math.round((parte / base) * 100 * factor) / factor;
}

/** Promedio simple de los % con datos, a 1 decimal (mismo criterio que el SLA de /unidades); null sin datos. */
export function promedioSla(porcentajes: (number | null)[]): number | null {
  const con = porcentajes.filter((p): p is number => p !== null);
  return con.length > 0 ? Math.round((con.reduce((a, b) => a + b, 0) / con.length) * 10) / 10 : null;
}

export type EstadoDisponibilidad = { disponible: boolean; motivo: MotivoIndisponibilidad | null; motivoDetalle: string | null };

/** Periodo vigente de cada unidad en `corte`; `periodos` ordenados por `desde` descendente. Sin periodo = disponible (default de Unidad). */
export function estadoAlCorte(
  periodos: (EstadoDisponibilidad & { numeroEconomico: string; desde: Date; hasta: Date | null })[],
  corte: Date
): Map<string, EstadoDisponibilidad> {
  const estado = new Map<string, EstadoDisponibilidad>();
  for (const p of periodos) {
    if (p.desde <= corte && (p.hasta === null || p.hasta > corte) && !estado.has(p.numeroEconomico)) {
      estado.set(p.numeroEconomico, { disponible: p.disponible, motivo: p.motivo, motivoDetalle: p.motivoDetalle });
    }
  }
  return estado;
}

export type RangoMes = { etiqueta: string; desde: Date; hasta: Date };

/** «noviembre 2026» — mes UTC, igual que los límites de mes del reporte. */
export function etiquetaMes(desde: Date): string {
  return `${NOMBRE_MES[desde.getUTCMonth()].toLowerCase()} ${desde.getUTCFullYear()}`;
}

/**
 * Último mes COMPLETO respecto a `hasta` (cuenta si terminó en o antes de `hasta`) y el
 * anterior, nunca el mes en curso. Límites en UTC, como inicioMes en calcularEstatusFlota.
 */
export function mesesCompletos(hasta: Date): { actual: RangoMes; anterior: RangoMes } {
  const anio = hasta.getUTCFullYear();
  const finDe = (mes: number) => new Date(Date.UTC(anio, mes + 1, 1) - 1);
  const ultimo = finDe(hasta.getUTCMonth()) <= hasta ? hasta.getUTCMonth() : hasta.getUTCMonth() - 1;
  const rango = (mes: number): RangoMes => {
    const desde = new Date(Date.UTC(anio, mes, 1));
    return { etiqueta: etiquetaMes(desde), desde, hasta: finDe(mes) };
  };
  return { actual: rango(ultimo), anterior: rango(ultimo - 1) };
}

/**
 * Año e inicio del mes en curso y del año de `hasta` según su fecha en México (UTC-6 fijo):
 * el corte del último día del mes (23:59:59.999 MX = 05:59Z del día siguiente) sigue en ese
 * mes y ese año. Los límites quedan en Date.UTC, como los meses completos (gastos de solo fecha).
 */
export function mesYAnioDeCorte(hasta: Date): { anio: number; mes: number; inicioMes: Date; inicioAnio: Date } {
  const dia = inicioDelDiaMx(hasta); // 06:00Z de la fecha de México: sus campos UTC son esa fecha
  const anio = dia.getUTCFullYear();
  return { anio, mes: dia.getUTCMonth() + 1, inicioMes: new Date(Date.UTC(anio, dia.getUTCMonth(), 1)), inicioAnio: new Date(Date.UTC(anio, 0, 1)) };
}

/** Suma por partida, solo montos > 0, de mayor a menor (mismo criterio que gastoPorCategoria). */
export function porCategoria(filas: MontoCategoria[]): MontoCategoria[] {
  const mapa = new Map<CategoriaGasto, number>();
  for (const f of filas) mapa.set(f.categoria, (mapa.get(f.categoria) ?? 0) + f.monto);
  return Array.from(mapa, ([categoria, monto]) => ({ categoria, monto }))
    .filter((g) => g.monto > 0)
    .sort((a, b) => b.monto - a.monto);
}

export const sumaMontos = (filas: { monto: number }[]) => filas.reduce((acc, f) => acc + f.monto, 0);

/**
 * Tabla «Por proyecto»: una fila por proyecto del alcance con algo que mostrar (o el único
 * proyecto del alcance), más «Sin proyecto» al final si hay unidades o gasto sin proyecto.
 * Unidades por su proyecto actual; gasto por el proyecto ya atribuido en SQL. Las filas
 * suman los totales del alcance porque salen de los mismos datos.
 */
export function armarFilasProyecto({ proyectos, unidades, gasto, presupuesto }: {
  proyectos: { id: string; nombre: string }[];
  /** Unidades activas (no BAJA) del alcance. */
  unidades: { proyectoId: string | null; disponible: boolean; sla: number | null }[];
  gasto: { proyectoId: string | null; categoria: CategoriaGasto; periodo: number; anio: number }[];
  presupuesto: { proyectoId: string; monto: number }[];
}): FilaProyectoReporte[] {
  const nombre = new Map(proyectos.map((p) => [p.id, p.nombre]));
  const ids = new Set<string | null>([...proyectos.map((p) => p.id), ...unidades.map((u) => u.proyectoId), ...gasto.map((g) => g.proyectoId), ...presupuesto.map((p) => p.proyectoId)]);
  // shortcut: el filtro > 0 por partida va por fila; con montos netos negativos (no hay al 2026-12-14) las filas dejarían de sumar el total, filtrar sobre la suma del alcance si aparecen.
  const filas = Array.from(ids, (id) => {
    const us = unidades.filter((u) => u.proyectoId === id);
    const gs = gasto.filter((g) => g.proyectoId === id);
    const gastoPorCategoria = porCategoria(gs.map((g) => ({ categoria: g.categoria, monto: g.periodo })));
    const gastoAcumuladoAnio = sumaMontos(porCategoria(gs.map((g) => ({ categoria: g.categoria, monto: g.anio }))));
    const presupuestoAnual = sumaMontos(presupuesto.filter((p) => p.proyectoId === id));
    const disponiblesAlCorte = us.filter((u) => u.disponible).length;
    const fila: FilaProyectoReporte = {
      proyecto: id === null ? SIN_PROYECTO : nombre.get(id) ?? id,
      totalUnidades: us.length,
      disponiblesAlCorte,
      noDisponiblesAlCorte: us.length - disponiblesAlCorte,
      slaPromedio: promedioSla(us.map((u) => u.sla)),
      gastoPorCategoria,
      gastoTotal: sumaMontos(gastoPorCategoria),
      presupuestoAnual,
      gastoAcumuladoAnio,
      pctPresupuestoAnual: porcentaje(gastoAcumuladoAnio, presupuestoAnual, 1),
    };
    return { id, fila };
  });
  return filas
    .filter(({ id, fila }) => fila.totalUnidades > 0 || fila.gastoTotal !== 0 || fila.gastoAcumuladoAnio !== 0 || fila.presupuestoAnual !== 0 || (proyectos.length === 1 && id === proyectos[0].id))
    .sort((a, b) => Number(a.id === null) - Number(b.id === null) || a.fila.proyecto.localeCompare(b.fila.proyecto, "es", { numeric: true }))
    .map(({ fila }) => fila);
}

/** Presupuesto anual vs. ejercido por partida: incluye gasto sin presupuesto (pct null) y presupuesto sin gasto. Sin tope. */
export function armarPresupuestoPorPartida(presupuesto: MontoCategoria[], ejercido: MontoCategoria[]): PresupuestoPartidaReporte[] {
  const filas = new Map<CategoriaGasto, { presupuestoAnual: number; ejercido: number }>();
  const fila = (categoria: CategoriaGasto) => filas.get(categoria) ?? filas.set(categoria, { presupuestoAnual: 0, ejercido: 0 }).get(categoria)!;
  for (const p of presupuesto) fila(p.categoria).presupuestoAnual += p.monto;
  for (const e of ejercido) fila(e.categoria).ejercido += e.monto;
  return Array.from(filas, ([categoria, f]) => ({ categoria, ...f, pct: porcentaje(f.ejercido, f.presupuestoAnual, 1) }))
    .filter((f) => f.presupuestoAnual !== 0 || f.ejercido !== 0)
    .sort((a, b) => b.presupuestoAnual - a.presupuestoAnual || b.ejercido - a.ejercido);
}

/** Conteos de las OC sin pagar; porEstatus en el orden del flujo (Programado → Pendiente de pago). */
export function armarOcSinPagar(items: OcSinPagarItem[]): OcSinPagarReporte {
  const porEstatus = (Object.keys(ESTATUS_GASTO_LABEL) as EstatusGasto[])
    .map((estatus) => {
      const del = items.filter((i) => i.estatus === estatus);
      return { estatus, cantidad: del.length, monto: sumaMontos(del.map((i) => ({ monto: i.costo }))) };
    })
    .filter((e) => e.cantidad > 0);
  return {
    total: items.length,
    monto: sumaMontos(items.map((i) => ({ monto: i.costo }))),
    porEstatus,
    scSinOdc: items.filter((i) => i.sc && !i.odc).length,
    items,
  };
}

/** Diario: base = días con cambio de operador en Mi Turno. */
export function cumplimientoDiario(dias: { conDiario: boolean }[]) {
  const diasConDiario = dias.filter((d) => d.conDiario).length;
  return { diasConCambio: dias.length, diasConDiario, pct: porcentaje(diasConDiario, dias.length) };
}

/** Semanal: base = unidades disponibles al corte; cuenta las que tienen ≥ 1 semanal en el rango. */
export function cumplimientoSemanal(disponibles: string[], conSemanal: Set<string>) {
  const con = disponibles.filter((e) => conSemanal.has(e)).length;
  return { disponibles: disponibles.length, conSemanal: con, pct: porcentaje(con, disponibles.length) };
}

export type ValoresMes = { sla: number | null; gasto: MontoCategoria[]; siniestros: number; pctDiario: number | null; pctSemanal: number | null };

/** Mes contra mes (meses completos); null si el mes anterior no tiene ningún dato con qué comparar. */
export function armarMesVsMes(meses: { actual: RangoMes; anterior: RangoMes }, actual: ValoresMes, anterior: ValoresMes): MesVsMesReporte | null {
  const montoDe = (v: ValoresMes, categorias: CategoriaGasto[]) => sumaMontos(v.gasto.filter((g) => categorias.includes(g.categoria)));
  const fila = (indicador: string, formato: "pct" | "mxn" | "num", mejorSiSube: boolean, valor: (v: ValoresMes) => number | null) =>
    ({ indicador, actual: valor(actual), anterior: valor(anterior), formato, mejorSiSube });
  const filas = [
    fila("SLA promedio", "pct", true, (v) => v.sla),
    fila("Gasto total", "mxn", false, (v) => sumaMontos(v.gasto)),
    fila("Gasolina", "mxn", false, (v) => montoDe(v, ["GASOLINA"])),
    fila("Casetas", "mxn", false, (v) => montoDe(v, ["CASETAS"])),
    fila("Mantenimiento (preventivo y correctivo)", "mxn", false, (v) => montoDe(v, ["MANTENIMIENTO_PREVENTIVO", "MANTENIMIENTO_CORRECTIVO"])),
    fila("Siniestros", "num", false, (v) => v.siniestros),
    fila("Checklist diario", "pct", true, (v) => v.pctDiario),
    fila("Checklist semanal", "pct", true, (v) => v.pctSemanal),
  ];
  if (filas.every((f) => !f.anterior)) return null;
  return { mesActual: meses.actual, mesAnterior: meses.anterior, filas };
}

// ── Texto ────────────────────────────────────────────────────────────────

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** 'YYYY-MM-DD' → 'dd/mm'. */
const ddmm = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

/** «N día(s): dd/mm, dd/mm» */
export const detalleDias = (dias: string[]) => `${dias.length} día(s): ${dias.map(ddmm).join(", ")}`;

/** Días ('YYYY-MM-DD') de cada unidad, en el orden recibido. */
export function agruparDias(filas: { numeroEconomico: string; dia: string }[]): Map<string, string[]> {
  const porUnidad = new Map<string, string[]>();
  for (const f of filas) porUnidad.set(f.numeroEconomico, [...(porUnidad.get(f.numeroEconomico) ?? []), f.dia]);
  return porUnidad;
}

export const fmtDiaMx = (d: Date) => d.toLocaleDateString("es-MX", { timeZone: ZONA_HORARIA_MX, day: "2-digit", month: "2-digit" });
export const fmtDiaHoraMx = (d: Date) =>
  d.toLocaleString("es-MX", { timeZone: ZONA_HORARIA_MX, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).replace(",", "");

/** De dónde sale cada número, en texto llano; solo las notas que aplican. */
export function notasCuadre(x: {
  cuadre: ConteosCuadre;
  porMotivo: { motivo: MotivoIndisponibilidad | "SIN_MOTIVO"; cantidad: number }[];
  slaPromedio: number | null;
  desde: Date;
  hasta: Date;
  checklistDiario: { diasConCambio: number; diasConDiario: number };
  checklistSemanal: { disponibles: number; conSemanal: number };
  filasProyecto: FilaProyectoReporte[];
}): string[] {
  const c = x.cuadre;
  const notas: string[] = [];
  if (c.activas > 0) {
    const motivos = [...x.porMotivo]
      .sort((a, b) => b.cantidad - a.cantidad)
      .map((m) => `${m.motivo === "SIN_MOTIVO" ? "sin motivo" : LABEL_MOTIVO[m.motivo].toLowerCase()}: ${m.cantidad}`);
    notas.push(
      `${plural(c.activas, "unidad activa", "unidades activas")} = ${plural(c.disponiblesAlCorte, "disponible", "disponibles")} + ${plural(c.noDisponiblesAlCorte, "no disponible", "no disponibles")} al corte` +
        (motivos.length > 0 ? ` (${motivos.join(", ")})` : "")
    );
  }
  if (c.bajas > 0) notas.push(`No se ${c.bajas === 1 ? "cuenta 1 unidad dada" : `cuentan ${c.bajas} unidades dadas`} de baja`);
  if (x.slaPromedio !== null) {
    notas.push(`SLA del periodo ${x.slaPromedio} %: promedio del tiempo disponible de cada unidad del ${fmtDiaMx(x.desde)} al ${fmtDiaMx(x.hasta)}; el conteo de unidades es la foto del ${fmtDiaMx(x.hasta)}`);
  }
  if (c.activas > 0) notas.push(`GPS: ${c.gpsMovieron} se movieron + ${c.gpsSinMovimiento} sin movimiento + ${c.gpsSinReporte} sin reporte = ${c.activas}`);
  if (x.checklistSemanal.disponibles > 0) {
    notas.push(`Checklist semanal: ${x.checklistSemanal.conSemanal} de ${plural(x.checklistSemanal.disponibles, "disponible", "disponibles")} (las no disponibles no cuentan)`);
  }
  if (x.checklistDiario.diasConCambio > 0) {
    notas.push(`Checklist diario: ${x.checklistDiario.diasConDiario} de ${plural(x.checklistDiario.diasConCambio, "día", "días")} con cambio de operador tuvieron diario`);
  } else if (c.activas > 0) {
    notas.push("Checklist diario: sin cambios de operador en Mi Turno en el periodo (el diario solo se pide al cambiar de operador)");
  }
  if (x.filasProyecto.length > 1) {
    notas.push("Por proyecto: las unidades cuentan en su proyecto actual; cada gasto, una sola vez, en el proyecto registrado en el gasto o, si no tiene, en el de la unidad en la fecha del gasto");
  }
  const sinProyecto = x.filasProyecto.find((f) => f.proyecto === SIN_PROYECTO);
  if (sinProyecto && (sinProyecto.gastoTotal > 0 || sinProyecto.gastoAcumuladoAnio > 0)) {
    notas.push(`Gasto sin proyecto: ${fmtMoney(sinProyecto.gastoTotal)} en el periodo y ${fmtMoney(sinProyecto.gastoAcumuladoAnio)} en el año (sin proyecto en el registro ni historial de la unidad en esa fecha)`);
  }
  return notas;
}

/** Resumen breve (3 a 6 viñetas) con reglas fijas sobre los números ya calculados. */
export function armarResumenTexto(x: {
  cuadre: ConteosCuadre;
  slaPromedio: number | null;
  hasta: Date;
  gastoTotal: number;
  gastoPorCategoria: MontoCategoria[];
  anio: number;
  presupuestoAnual: number;
  gastoAcumuladoAnio: number;
  presupuestoPorPartida: PresupuestoPartidaReporte[];
  checklistDiario: { diasConCambio: number; diasConDiario: number; pct: number | null };
  checklistSemanal: { disponibles: number; conSemanal: number; pct: number | null };
  movimientoSinTurno: number;
  ocSinPagar: { total: number; monto: number; scSinOdc: number };
}): string[] {
  const c = x.cuadre;
  const resumen: string[] = [];

  resumen.push(
    c.activas > 0
      ? `${c.disponiblesAlCorte} de ${plural(c.activas, "unidad activa", "unidades activas")} disponibles al ${fmtDiaMx(x.hasta)}; ` +
          (x.slaPromedio !== null ? `SLA del periodo ${x.slaPromedio} %.` : "sin historial de disponibilidad para el SLA.")
      : "Sin unidades activas en el alcance."
  );

  const principal = x.gastoPorCategoria[0];
  resumen.push(
    principal && x.gastoTotal > 0
      ? `Gasto del periodo ${fmtMoney(x.gastoTotal)}; la partida principal es ${CATEGORIA_GASTO_LABEL[principal.categoria] ?? principal.categoria} con ${fmtMoney(principal.monto)} (${porcentaje(principal.monto, x.gastoTotal)} %).`
      : "Sin gasto registrado en el periodo."
  );

  const pctAnual = porcentaje(x.gastoAcumuladoAnio, x.presupuestoAnual, 1);
  if (pctAnual !== null) {
    const excedidas = x.presupuestoPorPartida.filter((p) => p.pct !== null && p.pct > 100).map((p) => CATEGORIA_GASTO_LABEL[p.categoria] ?? p.categoria);
    resumen.push(
      `Presupuesto ${x.anio}: ejercido ${fmtMoney(x.gastoAcumuladoAnio)} de ${fmtMoney(x.presupuestoAnual)} (${pctAnual} %)` +
        (pctAnual > 100 ? ", excedido" : "") +
        (excedidas.length > 0 ? `; ${excedidas.length === 1 ? "partida excedida" : "partidas excedidas"}: ${excedidas.join(", ")}` : "") +
        "."
    );
  } else if (x.gastoAcumuladoAnio > 0) {
    resumen.push(`Sin presupuesto capturado para ${x.anio}; ejercido ${fmtMoney(x.gastoAcumuladoAnio)}.`);
  }

  const diario = x.checklistDiario.pct !== null
    ? `Checklist diario ${x.checklistDiario.pct} % (${x.checklistDiario.diasConDiario} de ${plural(x.checklistDiario.diasConCambio, "día", "días")} con cambio de operador)`
    : "Checklist diario: sin cambios de operador en el periodo";
  const semanal = x.checklistSemanal.pct !== null
    ? `semanal ${x.checklistSemanal.pct} % (${x.checklistSemanal.conSemanal} de ${plural(x.checklistSemanal.disponibles, "disponible", "disponibles")})`
    : "semanal: sin unidades disponibles";
  resumen.push(`${diario}; ${semanal}.`);

  const sinGps = c.gpsSinMovimiento + c.gpsSinReporte;
  const alertas = [
    x.movimientoSinTurno > 0 ? `${plural(x.movimientoSinTurno, "unidad", "unidades")} con movimiento sin turno` : null,
    sinGps > 0 ? `${plural(sinGps, "unidad", "unidades")} sin movimiento GPS` + (c.gpsSinReporte > 0 ? ` (${c.gpsSinReporte} sin reporte)` : "") : null,
  ].filter((a): a is string => a !== null);
  if (alertas.length > 0) resumen.push(`Alertas: ${alertas.join("; ")}.`);

  if (x.ocSinPagar.total > 0) {
    resumen.push(`${x.ocSinPagar.total} OC sin pagar por ${fmtMoney(x.ocSinPagar.monto)}` + (x.ocSinPagar.scSinOdc > 0 ? `; ${x.ocSinPagar.scSinOdc} con SC sin ODC.` : "."));
  }
  return resumen;
}
