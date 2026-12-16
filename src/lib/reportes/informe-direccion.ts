// Resumen del reporte con el formato que usa dirección: indicadores principales,
// principales hallazgos y acciones prioritarias. Se arma con reglas fijas (sin IA)
// a partir de los datos del bloque, al mostrarlo, así que también sirve para las
// fotos ya guardadas. Sin metas definidas todavía: las acciones solo nombran lo que
// los datos muestran pendiente, no comparan contra un objetivo.
import { fmtMoney } from "@/lib/formato";
import { CATEGORIA_GASTO_LABEL } from "@/lib/categorias-gasto";
import type { EstatusFlota } from "@/lib/reportes/estatus-flota";
import type { PuntoTendencia } from "@/lib/reportes/reporte-generado";

export type InformeDireccion = { indicadores: string[]; hallazgos: string[]; acciones: string[] };

const TZ = "America/Mexico_City";
const pct = (parte: number, base: number) => (base > 0 ? Math.round((parte / base) * 1000) / 10 : null);
const fmtPct = (v: number) => `${v.toLocaleString("es-MX", { maximumFractionDigits: 1 })}%`;
const n = (v: number) => v.toLocaleString("es-MX");
const plural = (v: number, uno: string, varios: string) => `${n(v)} ${v === 1 ? uno : varios}`;
const partida = (c: string) => CATEGORIA_GASTO_LABEL[c] ?? c;
const DIA = 86_400_000;

/** «A, B y C» */
function lista(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`;
}

/** Rango de una métrica en los últimos cortes guardados (incluido el actual); null con menos de 2 cortes. */
function rango(tendencia: PuntoTendencia[], valor: (p: PuntoTendencia) => number | null, cortes = 6) {
  const vs = tendencia
    .slice(-cortes)
    .map(valor)
    .filter((v): v is number => v !== null);
  return vs.length >= 2 ? { min: Math.min(...vs), max: Math.max(...vs), n: vs.length } : null;
}

export function armarInformeDireccion(d: EstatusFlota, tendencia: PuntoTendencia[] = []): InformeDireccion {
  const c = d.cuadre;
  const indicadores: string[] = [];
  const hallazgos: string[] = [];
  const acciones: string[] = [];
  const mes = d.hasta.toLocaleDateString("es-MX", { month: "long", timeZone: TZ });
  const dia = d.hasta.toLocaleDateString("es-MX", { day: "numeric", timeZone: TZ });

  // ── Indicadores principales ──
  const pctDisp = pct(c.disponiblesAlCorte, c.activas);
  if (c.activas > 0)
    indicadores.push(`Flota total: ${plural(c.activas, "unidad", "unidades")}; ${n(c.disponiblesAlCorte)} disponibles y ${n(c.noDisponiblesAlCorte)} fuera de servicio (${fmtPct(pctDisp ?? 0)} de disponibilidad).`);
  if (d.slaPromedio !== null) indicadores.push(`SLA del periodo: ${fmtPct(d.slaPromedio)}.`);
  const asignado = d.presupuestoMes.asignado;
  const pctMes = pct(d.gastoTotalMes, asignado);
  indicadores.push(
    `Gasto de ${mes} al día ${dia}: ${fmtMoney(d.gastoTotalMes)}` + (pctMes !== null ? `, equivalente al ${fmtPct(pctMes)} del presupuesto mensual de ${fmtMoney(asignado)}.` : "; sin presupuesto mensual capturado."),
  );
  const pctAnual = pct(d.gastoAcumuladoAnio, d.presupuestoAnual);
  indicadores.push(`Gasto anual acumulado: ${fmtMoney(d.gastoAcumuladoAnio)}` + (pctAnual !== null ? ` (${fmtPct(pctAnual)} del presupuesto anual).` : "."));
  indicadores.push(`Siniestros acumulados en el año: ${n(d.siniestrosAcumuladoAnio)}.`);

  // ── Principales hallazgos ──
  // Disponibilidad: rango del SLA en los últimos cortes y los proyectos más bajos al corte.
  const proyectos = d.filasProyecto
    .filter((f) => f.totalUnidades > 0 && f.proyecto !== "Sin proyecto")
    .map((f) => ({ nombre: f.proyecto, pct: pct(f.disponiblesAlCorte, f.totalUnidades) ?? 0 }))
    .sort((a, b) => a.pct - b.pct);
  const bajos = proyectos.filter((p) => pctDisp !== null && p.pct < pctDisp).slice(0, 3);
  const rSla = rango(tendencia, (p) => p.sla);
  const partesDisp = [
    rSla && rSla.min !== rSla.max ? `el SLA osciló entre ${fmtPct(rSla.min)} y ${fmtPct(rSla.max)} en los últimos ${rSla.n} cortes` : null,
    proyectos.length > 1 && bajos.length > 0 ? `${bajos[0].nombre} presenta la menor disponibilidad (${fmtPct(bajos[0].pct)})` + (bajos.length > 1 ? `, seguido por ${lista(bajos.slice(1).map((p) => `${p.nombre} (${fmtPct(p.pct)})`))}` : "") : null,
  ].filter((x): x is string => x !== null);
  if (partesDisp.length > 0) hallazgos.push(`Disponibilidad: ${partesDisp.join("; ")}.`);

  // Gasto del mes por partida: la principal con su peso y las 3 que le siguen.
  const partidas = [...d.gastoPorCategoriaMes].filter((p) => p.monto > 0).sort((a, b) => b.monto - a.monto);
  if (partidas.length > 0 && d.gastoTotalMes > 0) {
    const [p1, ...resto] = partidas;
    hallazgos.push(
      `Gastos: ${partida(p1.categoria).toLowerCase()} representó ${fmtMoney(p1.monto)}, aproximadamente ${fmtPct(Math.round((p1.monto / d.gastoTotalMes) * 100))} del gasto del mes.` +
        (resto.length > 0 ? ` Le siguen ${lista(resto.slice(0, 3).map((p) => `${partida(p.categoria).toLowerCase()} (${fmtMoney(p.monto)})`))}.` : ""),
    );
  }

  // Mantenimiento: unidades fuera de servicio, primero las que llevan más días.
  const fuera = d.indisponibilidadDetalle
    .map((u) => ({ eco: u.numeroEconomico, dias: u.fechaIngresoTaller ? Math.max(0, Math.floor((d.hasta.getTime() - u.fechaIngresoTaller.getTime()) / DIA)) : null }))
    .sort((a, b) => (b.dias ?? -1) - (a.dias ?? -1));
  if (fuera.length > 0) {
    const top = fuera.slice(0, 5).map((u) => (u.dias !== null ? `${u.eco} (${plural(u.dias, "día", "días")})` : u.eco));
    hallazgos.push(`Mantenimiento: requieren seguimiento ${lista(top)}` + (fuera.length > 5 ? `, entre ${n(fuera.length)} unidades fuera de servicio.` : "."));
  }

  // Control operativo: checklists (con su rango en los últimos cortes) y GPS.
  const sinGps = c.gpsSinMovimiento + c.gpsSinReporte;
  const rSem = rango(tendencia, (p) => p.semanalPct);
  const checklists = [
    d.checklistSemanal.pct !== null ? `semanales ${fmtPct(d.checklistSemanal.pct)}` + (rSem && rSem.min !== rSem.max ? ` (entre ${fmtPct(rSem.min)} y ${fmtPct(rSem.max)} en los últimos ${rSem.n} cortes)` : "") : null,
    d.checklistDiario.pct !== null ? `diarios ${fmtPct(d.checklistDiario.pct)}` : null,
  ].filter((x): x is string => x !== null);
  const control = [checklists.length > 0 ? `cobertura de checklists ${lista(checklists)}` : null, sinGps > 0 ? `${plural(sinGps, "unidad", "unidades")} sin movimiento o sin reporte GPS` : null].filter((x): x is string => x !== null);
  if (control.length > 0) hallazgos.push(`Control operativo: ${control.join("; ")}.`);

  // Pendientes administrativos: solicitudes a Compras y Finanzas aún sin pagar, y OC sin pagar.
  const solicitudes = [...d.apoyosCompras, ...d.apoyosFinanzas].filter((a) => a.estatus !== "PAGADO" && a.estatus !== "CANCELADO");
  const montoSolicitudes = solicitudes.reduce((s, a) => s + a.costo, 0);
  if (solicitudes.length > 0)
    hallazgos.push(`Pendientes administrativos: ${plural(solicitudes.length, "solicitud", "solicitudes")} a Compras y Finanzas por ${fmtMoney(montoSolicitudes)}, sujetas a conciliación para evitar duplicar el gasto` + (d.ocSinPagar.total > 0 ? `; ${n(d.ocSinPagar.total)} OC sin pagar por ${fmtMoney(d.ocSinPagar.monto)}.` : "."));
  else if (d.ocSinPagar.total > 0) hallazgos.push(`Pendientes administrativos: ${n(d.ocSinPagar.total)} OC sin pagar por ${fmtMoney(d.ocSinPagar.monto)}.`);

  // ── Acciones prioritarias (sin metas: solo lo que los datos marcan pendiente) ──
  if (c.noDisponiblesAlCorte > 0)
    acciones.push(`Recuperar ${c.noDisponiblesAlCorte === 1 ? "la unidad fuera de servicio" : `las ${n(c.noDisponiblesAlCorte)} unidades fuera de servicio`}` + (bajos.length > 0 && proyectos.length > 1 ? `, especialmente en ${lista(bajos.map((p) => p.nombre))}.` : "."));
  const sinSemanal = d.checklistSemanal.disponibles - d.checklistSemanal.conSemanal;
  const seguimiento = [
    sinSemanal > 0 ? `el checklist semanal de ${sinSemanal === 1 ? "1 unidad disponible que no lo tiene" : `${n(sinSemanal)} unidades disponibles que no lo tienen`}` : null,
    sinGps > 0 ? `el GPS de ${plural(sinGps, "unidad", "unidades")} sin movimiento o sin reporte` : null,
  ].filter((x): x is string => x !== null);
  if (seguimiento.length > 0) acciones.push(`Completar ${lista(seguimiento)}.`);
  if (solicitudes.length > 0) acciones.push(`Conciliar ${solicitudes.length === 1 ? "la solicitud pendiente" : `las ${n(solicitudes.length)} solicitudes pendientes`} con Compras y Finanzas.`);
  if (pctMes !== null && pctMes > 100) acciones.push(`Revisar el gasto de ${mes}: ya supera el presupuesto mensual (${fmtPct(pctMes)}).`);
  const excedidas = d.presupuestoPorPartida.filter((p) => p.pct !== null && p.pct > 100).map((p) => partida(p.categoria).toLowerCase());
  if (excedidas.length > 0) acciones.push(`Revisar las partidas que ya excedieron su presupuesto anual: ${lista(excedidas)}.`);

  return { indicadores, hallazgos, acciones };
}
