// Cuerpo HTML del correo de "Estatus de flota": dirección lo lee sin dar clics
// (2026-12-18), así que trae todo a la vista — tarjetas del General con su total
// y su desglose por proyecto, el resumen para dirección y luego cada proyecto con
// sus tarjetas y su desglose propio — y, hasta abajo, un solo botón a la foto en
// línea (/r/[token], con históricos y el agente de IA). Maquetado con <table> y estilos en línea para que se vea bien en
// Outlook de escritorio (no soporta flexbox/grid).
import { formatearValorBI, formatearCeldaBI } from "@/lib/bi/formato-valor";
import type { VistaDashboardReporte, WidgetReporte } from "@/lib/reportes/vista-dashboard-reporte";
import { KABAT_LOGO_DATA_URI } from "@/components/dashboard/kabat-logo-base64";
import type { EstatusFlota, EstatusFlotaReporte } from "@/lib/reportes/estatus-flota";
import { ORDEN_SECCIONES_DEFAULT, type SeccionReporteId } from "@/lib/reportes/estatus-flota-secciones";
import { cambioMes, columnasGasto, fmtCambioMes, fmtMxn, fmtMxnCompacto, type ColumnasGasto } from "@/components/reportes/en-linea/reglas-reporte";
import { CATEGORIA_GASTO_LABEL } from "@/lib/categorias-gasto";
import { ESTATUS_GASTO_LABEL, LABEL_MOTIVO, TIPO_SINIESTRO_LABEL } from "@/lib/reportes/estatus-flota-labels";
import { armarInformeDireccion } from "@/lib/reportes/informe-direccion";
import type { PuntoTendencia, TendenciaReporte } from "@/lib/reportes/reporte-generado";

const NAVY = "#0f1b2d";
const BLUE = "#2b7fff";
// Verde y rojo oscuros: van como texto sobre blanco y deben leerse (contraste AA).
const GREEN = "#15803d";
const RED = "#dc2626";
const SLATE = "#6b7785";
const BORDER = "#e8ecef";
const SURFACE = "#f6f9fc";

/** Liga absoluta a la foto del reporte para el correo — misma base que las demás ligas de correo (src/lib/email.ts). */
export function ligaReporteEnLinea(token: string): string {
  return `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/r/${token}`;
}

function esc(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function fmtFechaHtml(fecha: Date): string {
  return fecha.toLocaleDateString("es-MX", { year: "numeric", month: "short", day: "numeric", timeZone: "America/Mexico_City" }).replace(".", "");
}

/** Fila de tarjetas adaptables que se distribuyen uniformemente sin dejar huecos vacíos. */
function filaTarjetas(tarjetasHtml: string[]): string {
  if (tarjetasHtml.length === 0) return "";
  const ancho = Math.round(100 / tarjetasHtml.length);
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:14px;">
      <tr>
        ${tarjetasHtml
          .map(
            (html, i) => `
          <td width="${ancho}%" valign="top" style="padding-right:${i < tarjetasHtml.length - 1 ? 12 : 0}px;">${html}</td>`
          )
          .join("")}
      </tr>
    </table>`;
}

function tarjeta(titulo: string, contenidoHtml: string): string {
  return `
    <div style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; padding:14px; min-height:88px;">
      <div style="font-size:11px; font-weight:bold; color:${SLATE}; letter-spacing:0.6px; margin-bottom:8px;">${esc(titulo.toUpperCase())}</div>
      ${contenidoHtml}
    </div>`;
}

function kpi(valor: string, caption?: string, color?: string | null): string {
  return `
    <div style="font-size:22px; font-weight:bold; color:${color ?? NAVY};">${valor}</div>
    ${caption ? `<div style="font-size:11px; color:${SLATE}; margin-top:4px;">${esc(caption)}</div>` : ""}`;
}

function seccionTitulo(texto: string): string {
  return `<div style="font-size:11px; font-weight:bold; color:${NAVY}; letter-spacing:0.5px; margin-bottom:8px;">${esc(texto)}</div>`;
}

const pctTexto = (v: number | null) => (v === null ? "—" : `${Math.round(v * 10) / 10}%`);
const n = (v: number) => v.toLocaleString("es-MX");
// Mismos montos que las tarjetas de la página: sin centavos, y en millones arriba de 1 M.
const mxn = (v: number) => (Math.abs(v) >= 1e6 ? fmtMxnCompacto(v) : fmtMxn(v));

// Colores fijos por entidad (como la página): cada partida, estatus o caso conserva el suyo.
const GRIS = "#8592a6";
const COLOR_GRUPO: Record<keyof ColumnasGasto, string> = { gasolina: BLUE, casetas: "#e8743b", mantenimiento: "#3fae74", otros: GRIS };
const ETIQUETA_GRUPO: Record<keyof ColumnasGasto, string> = { gasolina: "Gasolina", casetas: "Casetas", mantenimiento: "Mantenimiento", otros: "Otros" };
const COLOR_ESTATUS: Record<string, string> = { PROGRAMADO: BLUE, EN_PROCESO: "#e8743b", REALIZADO: "#3fae74", PENDIENTE_DE_PAGO: "#e0a526", PAGADO: "#7c5cd6", CANCELADO: GRIS };
const COLOR_DEPTO = { Compras: BLUE, Finanzas: "#e8743b" } as const;
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const etiquetaMotivo = (m: keyof typeof LABEL_MOTIVO | "SIN_MOTIVO") => (m === "SIN_MOTIVO" ? "Sin motivo" : LABEL_MOTIVO[m]);
const etiquetaPartida = (c: string) => CATEGORIA_GASTO_LABEL[c] ?? c;
const etiquetaEstatus = (e: string) => ESTATUS_GASTO_LABEL[e as keyof typeof ESTATUS_GASTO_LABEL] ?? e;
/** Outlook no corta con «…»: el nombre se recorta a mano para que no empuje la cifra. */
const corto = (t: string, max = 24) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);

const FMT_DIA = new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", day: "numeric" });
const FMT_MES = new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", month: "short" });
/** «7–13 dic» o «30 nov–6 dic», como el «vs» de la página. */
function rangoCorto(p: { desde: Date; hasta: Date }) {
  const [a, b] = [FMT_MES.format(new Date(p.desde)), FMT_MES.format(new Date(p.hasta))];
  return `${FMT_DIA.format(new Date(p.desde))}${a === b ? "" : ` ${a}`}–${FMT_DIA.format(new Date(p.hasta))} ${b}`;
}

/** Barra de partes con celdas de tabla (Outlook no pinta flex ni divs con ancho). */
function barra(partes: { v: number; color: string }[], alto = 6): string {
  const total = partes.reduce((a, p) => a + Math.max(0, p.v), 0);
  const celda = (ancho: string, color: string) => `<td${ancho} style="background:${color}; height:${alto}px; font-size:0; line-height:0;">&nbsp;</td>`;
  const celdas = total <= 0 ? celda("", BORDER) : partes.filter((p) => p.v > 0).map((p) => celda(` width="${Math.max(1, Math.round((p.v / total) * 100))}%"`, p.color)).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate; border-radius:${alto / 2}px; overflow:hidden;"><tr>${celdas}</tr></table>`;
}
const medidor = (pct: number | null, color = BLUE, alto = 6) => {
  const p = Math.max(0, Math.min(100, pct ?? 0));
  return barra([{ v: p, color }, { v: 100 - p, color: BORDER }], alto);
};
const colorPpto = (pct: number | null) => (pct === null ? GRIS : pct > 100 ? RED : GREEN);

/** Cambio contra el envío anterior: verde si mejora; si empeora, gris (rojo solo para presupuesto excedido). */
function delta(actual: number | null, anterior: number | null | undefined, mejorSiSube: boolean, formato: "pct" | "mxn" | "num", previo: PuntoTendencia | null): string {
  if (!previo || anterior === undefined) return "";
  const c = cambioMes({ actual, anterior, mejorSiSube });
  if (!c) return "";
  const flecha = c.diferencia > 0 ? "&#9650;" : c.diferencia < 0 ? "&#9660;" : "=";
  return `<div style="margin-top:8px; font-size:11px; color:${SLATE};"><span style="display:inline-block; padding:2px 8px; border-radius:999px; font-weight:bold; background:${c.mejora ? "#dcfce7" : "#eef1f4"}; color:${c.mejora ? GREEN : NAVY};">${flecha} ${esc(c.mejora === null ? "Sin cambio" : fmtCambioMes(c.diferencia, formato))}</span> vs ${esc(rangoCorto(previo))}</div>`;
}

/** Renglón del desglose: con `pct`, nombre · barra · cifra; sin `pct` (una unidad), nombre en negritas y su detalle. */
type Fila = { nombre: string; valor: string; pct?: number | null; color?: string; resaltar?: boolean };
/** `nota`: cifra junto al título del desglose (ej. «3 OC · $12 k»), sin pasarla a mayúsculas. */
type Desglose = { cab: string; nota?: string; filas: Fila[] };
// shortcut: listas de unidades topadas en 10 renglones por tarjeta para que el correo no crezca sin fin; la lista completa está en la página.
const TOPE_UNIDADES = 10;

function desgloseHtml(d: Desglose | null): string {
  if (!d || (d.filas.length === 0 && !d.nota)) return "";
  const filas = d.filas[0]?.pct === undefined ? d.filas.slice(0, TOPE_UNIDADES) : d.filas;
  const resto = d.filas.length - filas.length;
  const renglon = (f: Fila) =>
    f.pct === undefined
      ? `<tr><td style="padding:3px 0; font-size:12px; font-weight:bold; color:${NAVY}; white-space:nowrap;">${esc(f.nombre)}</td><td align="right" style="padding:3px 0 3px 8px; font-size:11px; color:${SLATE};">${esc(f.valor)}</td></tr>`
      : // Resaltado (el mes actual): fondo azul tenue y negritas en toda la fila.
        `<tr${f.resaltar ? ` style="background:#eaf2ff;"` : ""}><td style="padding:3px ${f.resaltar ? "0 3px 6px" : "0"}; font-size:12px; color:${NAVY};${f.resaltar ? " font-weight:bold;" : ""}">${esc(corto(f.nombre))}</td><td width="60" style="padding:3px 8px;">${medidor(f.pct, f.color)}</td><td align="right" style="padding:3px ${f.resaltar ? "6px 3px 0" : "0"}; font-size:12px; font-weight:bold; color:${NAVY}; white-space:nowrap;">${esc(f.valor)}</td></tr>`;
  return `
    <div style="border-top:1px solid ${BORDER}; margin-top:12px; padding-top:10px;">
      <div style="font-size:10px; font-weight:bold; color:${SLATE}; letter-spacing:0.6px; margin-bottom:4px;">${esc(d.cab.toUpperCase())}${d.nota ? `<span style="font-weight:normal; letter-spacing:0; color:${NAVY};"> · ${esc(d.nota)}</span>` : ""}</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${filas.map(renglon).join("")}</table>
      ${resto > 0 ? `<div style="font-size:11px; color:${SLATE}; margin-top:4px;">y ${n(resto)} más</div>` : ""}
    </div>`;
}

function tarjetaKpi(t: { titulo: string; valor: string; color?: string | null; barra?: string; caption?: string; delta?: string; desglose?: Desglose | null | (Desglose | null)[] }): string {
  const desgloses = Array.isArray(t.desglose) ? t.desglose : [t.desglose ?? null];
  return tarjeta(
    t.titulo,
    `${kpi(esc(t.valor), undefined, t.color)}${t.barra ? `<div style="margin-top:8px;">${t.barra}</div>` : ""}${t.caption ? `<div style="font-size:11px; color:${SLATE}; margin-top:6px; line-height:15px;">${esc(t.caption)}</div>` : ""}${t.delta ?? ""}${desgloses.map(desgloseHtml).join("")}`,
  );
}

/** Agrupa una lista por proyecto: cantidad y suma de `monto`, de mayor a menor. */
function porProyecto<T extends { proyecto: string | null }>(items: T[], monto: (x: T) => number = () => 0) {
  const m = new Map<string, { n: number; monto: number }>();
  for (const x of items) {
    const k = x.proyecto ?? "Sin proyecto";
    const v = m.get(k) ?? { n: 0, monto: 0 };
    v.n += 1;
    v.monto += monto(x);
    m.set(k, v);
  }
  return [...m.entries()].map(([proyecto, v]) => ({ proyecto, ...v }));
}
const pctDe = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
const desc = <T,>(xs: T[], k: (x: T) => number) => [...xs].sort((a, b) => k(b) - k(a));

/**
 * Las tarjetas de un bloque, en el orden y con las secciones de la página. En General cada una se desglosa
 * por proyecto; dentro de un proyecto, por lo propio de su cifra (motivo, partida, estatus o unidades).
 */
function tarjetasBloque(d: EstatusFlota, secciones: SeccionReporteId[], previo: PuntoTendencia | null, bloques: Record<string, EstatusFlota>): string {
  const vis = new Set(secciones);
  const c = d.cuadre;
  const fp = d.filasProyecto;
  const general = fp.length > 1;
  const unidadesDe = new Map(fp.map((f) => [f.proyecto, f.totalUnidades]));
  const unidades = <T,>(xs: T[], nombre: (x: T) => string, texto: (x: T) => string): Fila[] => xs.map((x) => ({ nombre: nombre(x), valor: texto(x) }));
  const t: string[] = [];
  if (vis.has("disponibilidad")) {
    t.push(
      tarjetaKpi({
        titulo: "Unidades disponibles",
        valor: `${n(c.disponiblesAlCorte)} / ${n(c.activas)}`,
        barra: barra([{ v: c.disponiblesAlCorte, color: BLUE }, { v: c.noDisponiblesAlCorte, color: GRIS }]),
        caption: `${c.activas > 0 ? `${pctTexto((c.disponiblesAlCorte / c.activas) * 100)} de disponibilidad · ` : ""}${n(c.noDisponiblesAlCorte)} fuera de servicio al corte`,
        delta: delta(c.disponiblesAlCorte, previo?.disponibles, true, "num", previo),
        desglose: general
          ? { cab: "Disponibles por proyecto", filas: desc(fp, (f) => f.totalUnidades).map((f) => ({ nombre: f.proyecto, valor: `${n(f.disponiblesAlCorte)} / ${n(f.totalUnidades)}`, pct: pctDe(f.disponiblesAlCorte, f.totalUnidades) })) }
          : { cab: "No disponibles por motivo", filas: desc(d.porMotivo, (m) => m.cantidad).map((m) => ({ nombre: etiquetaMotivo(m.motivo), valor: n(m.cantidad), pct: pctDe(m.cantidad, c.noDisponiblesAlCorte), color: GRIS })) },
      }),
      tarjetaKpi({
        titulo: "SLA del periodo",
        valor: pctTexto(d.slaPromedio),
        barra: medidor(d.slaPromedio),
        caption: "Disponibilidad promedio del periodo",
        delta: delta(d.slaPromedio, previo?.sla, true, "pct", previo),
        desglose: general ? { cab: "SLA por proyecto", filas: desc(fp, (f) => -(f.slaPromedio ?? 101)).map((f) => ({ nombre: f.proyecto, valor: pctTexto(f.slaPromedio), pct: f.slaPromedio })) } : null,
      }),
    );
  }
  if (vis.has("tablaProyectos")) {
    const partes = (g: ColumnasGasto) => (Object.keys(COLOR_GRUPO) as (keyof ColumnasGasto)[]).map((k) => ({ k, v: g[k], color: COLOR_GRUPO[k] }));
    const g = partes(columnasGasto(d.gastoPorCategoriaMes));
    // Gasto del mes de cada proyecto desde su propio bloque (mismo criterio que la página).
    const conBloque = fp.flatMap((f) => (bloques[f.proyecto] ? [{ proyecto: f.proyecto, monto: bloques[f.proyecto].gastoTotalMes }] : []));
    const max = Math.max(1, ...conBloque.map((x) => x.monto));
    const asignado = d.presupuestoMes.asignado;
    t.push(
      tarjetaKpi({
        titulo: "Gasto del mes",
        valor: mxn(d.gastoTotalMes),
        barra: barra(g),
        caption: asignado > 0 ? `${pctTexto((d.gastoTotalMes / asignado) * 100)} del presupuesto mensual de ${fmtMxnCompacto(asignado)}` : "Sin presupuesto mensual capturado",
        desglose: [
          // La barra es lo gastado contra lo presupuestado de la partida en el mes: verde hasta 100 %, rojo al pasarse.
          d.presupuestoMesPorPartida
            ? { cab: "Por partida vs. presupuesto del mes", filas: d.presupuestoMesPorPartida.map((p) => ({ nombre: etiquetaPartida(p.categoria), valor: p.presupuesto > 0 ? `${fmtMxnCompacto(p.ejercido)} de ${fmtMxnCompacto(p.presupuesto)}` : `${fmtMxnCompacto(p.ejercido)} · sin ppto.`, pct: p.presupuesto > 0 ? p.pct : 0, color: colorPpto(p.pct) })) }
            : { cab: "Gasto del mes por partida", filas: desc(g.filter((p) => p.v > 0), (p) => p.v).map((p) => ({ nombre: ETIQUETA_GRUPO[p.k], valor: fmtMxnCompacto(p.v), pct: pctDe(p.v, d.gastoTotalMes), color: p.color })) },
          general ? { cab: "Gasto del mes por proyecto", filas: desc(conBloque, (x) => x.monto).map((x) => ({ nombre: x.proyecto, valor: fmtMxnCompacto(x.monto), pct: (x.monto / max) * 100 })) } : null,
        ],
      }),
    );
  }
  if (vis.has("presupuestoPartidas")) {
    const pctAnual = d.presupuestoAnual > 0 ? (d.gastoAcumuladoAnio / d.presupuestoAnual) * 100 : null;
    const fila = (nombre: string, presupuesto: number, pct: number | null): Fila => ({ nombre, valor: presupuesto > 0 ? pctTexto(pct) : "Sin ppto.", pct: presupuesto > 0 ? pct : 0, color: colorPpto(pct) });
    t.push(
      tarjetaKpi({
        titulo: "Presupuesto anual ejercido",
        valor: pctAnual === null ? "Sin presupuesto" : pctTexto(pctAnual),
        color: pctAnual === null ? null : colorPpto(pctAnual),
        barra: medidor(pctAnual, colorPpto(pctAnual)),
        caption: `${fmtMxnCompacto(d.gastoAcumuladoAnio)} de ${fmtMxnCompacto(d.presupuestoAnual)}${pctAnual !== null && pctAnual > 100 ? " · Excedido" : ""}`,
        desglose: [
          d.presupuestoPorMes
            ? {
                cab: "Mes por mes",
                filas: d.presupuestoPorMes.map((m, i, todos) => {
                  const pct = m.presupuesto > 0 ? (m.ejercido / m.presupuesto) * 100 : null;
                  const actual = i === todos.length - 1;
                  return { nombre: `${MESES[m.mes - 1]}${actual ? " (en curso)" : ""}`, valor: m.presupuesto > 0 ? `${fmtMxnCompacto(m.ejercido)} de ${fmtMxnCompacto(m.presupuesto)}` : `${fmtMxnCompacto(m.ejercido)} · sin ppto.`, pct: m.presupuesto > 0 ? pct : 0, color: colorPpto(pct), resaltar: actual };
                }),
              }
            : general ? null : { cab: "Ejercido por partida", filas: desc(d.presupuestoPorPartida, (p) => p.pct ?? -1).map((p) => fila(etiquetaPartida(p.categoria), p.presupuestoAnual, p.pct)) },
          general ? { cab: "Ejercido por proyecto", filas: desc(fp, (f) => f.pctPresupuestoAnual ?? -1).map((f) => fila(f.proyecto, f.presupuestoAnual, f.pctPresupuestoAnual)) } : null,
        ],
      }),
    );
  }
  if (vis.has("ocSinPagar")) {
    const o = d.ocSinPagar;
    const g = porProyecto(o.items, (x) => x.costo);
    const max = Math.max(1, ...g.map((x) => x.monto));
    // Solo son OC con apoyo de Compras o Finanzas (ocSinPagarDelAlcance); cada departamento con a qué partidas corresponden.
    const deptos = (["Compras", "Finanzas"] as const).map((dep) => {
      const items = o.items.filter((i) => i.departamento === dep);
      const monto = items.reduce((a, i) => a + i.costo, 0);
      const partidas = new Map<string, { n: number; monto: number }>();
      for (const i of items) {
        const p = partidas.get(i.categoria) ?? { n: 0, monto: 0 };
        p.n += 1;
        p.monto += i.costo;
        partidas.set(i.categoria, p);
      }
      return { dep, n: items.length, monto, partidas: desc([...partidas], ([, p]) => p.monto) };
    });
    const conDepto = o.items.some((i) => i.departamento);
    t.push(
      tarjetaKpi({
        titulo: "OC para apoyo",
        valor: n(o.total),
        barra: conDepto ? barra(deptos.map((x) => ({ v: x.monto, color: COLOR_DEPTO[x.dep] }))) : barra(o.porEstatus.map((e) => ({ v: e.monto, color: COLOR_ESTATUS[e.estatus] ?? GRIS }))),
        caption: conDepto ? `${mxn(o.monto)} · ${deptos.map((x) => `${n(x.n)} de ${x.dep}`).join(" · ")}` : `${mxn(o.monto)}${o.scSinOdc > 0 ? ` · ${n(o.scSinOdc)} SC sin ODC` : ""}`,
        delta: delta(o.monto, previo?.ocMonto, false, "mxn", previo),
        desglose: [
          ...(conDepto
            ? deptos.map((x) => ({
                cab: `Apoyo de ${x.dep}`,
                nota: x.n === 0 ? "sin OC" : `${n(x.n)} OC · ${fmtMxnCompacto(x.monto)}`,
                filas: x.partidas.map(([cat, p]) => ({ nombre: etiquetaPartida(cat), valor: `${n(p.n)} · ${fmtMxnCompacto(p.monto)}`, pct: pctDe(p.monto, x.monto), color: COLOR_DEPTO[x.dep] })),
              }))
            : [general ? null : { cab: "Monto por estatus", filas: desc(o.porEstatus, (e) => e.monto).map((e) => ({ nombre: etiquetaEstatus(e.estatus), valor: fmtMxnCompacto(e.monto), pct: pctDe(e.monto, o.monto), color: COLOR_ESTATUS[e.estatus] ?? GRIS })) }]),
          general ? { cab: "Monto por proyecto", filas: desc(g, (x) => x.monto).map((x) => ({ nombre: x.proyecto, valor: fmtMxnCompacto(x.monto), pct: (x.monto / max) * 100 })) } : null,
        ],
      }),
    );
  }
  if (vis.has("checklistsPendientes")) {
    const se = d.checklistSemanal;
    const pend = d.checklistsPendientes.semanales;
    t.push(
      tarjetaKpi({
        titulo: "Checklist semanal",
        valor: pctTexto(se.pct),
        barra: medidor(se.pct),
        caption: `${n(se.conSemanal)} de ${n(se.disponibles)} unidades disponibles`,
        delta: delta(se.pct, previo?.semanalPct, true, "pct", previo),
        desglose: general
          ? { cab: "Pendientes por proyecto", filas: desc(porProyecto(pend), (x) => x.n).map((x) => ({ nombre: x.proyecto, valor: n(x.n), pct: pctDe(x.n, unidadesDe.get(x.proyecto) ?? 0), color: GRIS })) }
          : { cab: "Unidades pendientes", filas: unidades(pend, (u) => u.numeroEconomico, (u) => u.vehiculo ?? "") },
      }),
    );
  }
  if (vis.has("gpsSinMovimiento")) {
    t.push(
      tarjetaKpi({
        titulo: "Sin movimiento GPS",
        valor: n(c.gpsSinMovimiento + c.gpsSinReporte),
        barra: barra([{ v: c.gpsMovieron, color: BLUE }, { v: c.gpsSinMovimiento, color: "#e8743b" }, { v: c.gpsSinReporte, color: GRIS }]),
        caption: `${n(c.gpsSinMovimiento)} sin movimiento · ${n(c.gpsSinReporte)} sin reporte`,
        desglose: general
          ? { cab: "Sin GPS por proyecto", filas: desc(porProyecto(d.gpsSinMovimiento), (x) => x.n).map((x) => ({ nombre: x.proyecto, valor: `${n(x.n)} de ${n(unidadesDe.get(x.proyecto) ?? 0)}`, pct: pctDe(x.n, unidadesDe.get(x.proyecto) ?? 0), color: GRIS })) }
          : { cab: "Sin movimiento o sin reporte", filas: unidades(d.gpsSinMovimiento, (u) => u.numeroEconomico, (u) => u.detalle) },
      }),
    );
  }
  if (vis.has("siniestros")) {
    t.push(
      tarjetaKpi({
        titulo: "Siniestros en el año",
        valor: n(d.siniestrosAcumuladoAnio),
        caption: `${n(d.siniestrosPeriodo)} en el periodo`,
        desglose: general
          ? { cab: "En el periodo por proyecto", filas: desc(porProyecto(d.siniestrosDetalle), (x) => x.n).map((x) => ({ nombre: x.proyecto, valor: n(x.n), pct: pctDe(x.n, d.siniestrosPeriodo), color: GRIS })) }
          : { cab: "En el periodo", filas: unidades(d.siniestrosDetalle, (s) => `${s.folio} · ${s.numeroEconomico}`, (s) => TIPO_SINIESTRO_LABEL[s.tipo] ?? s.tipo) },
      }),
    );
  }
  // De 2 en 2: con su desglose, más de dos tarjetas por fila no caben en 680 px. La última sola conserva su mitad.
  if (t.length % 2 === 1) t.push("");
  return Array.from({ length: t.length / 2 }, (_, i) => filaTarjetas(t.slice(i * 2, i * 2 + 2))).join("");
}

/** Resumen con el formato de dirección (ver informe-direccion.ts): indicadores, hallazgos y acciones. */
function resumenBreve(b: EstatusFlota, tendencia: PuntoTendencia[]): string {
  const inf = armarInformeDireccion(b, tendencia);
  const vineta = (t: string) => `<tr><td width="16" valign="top" style="font-size:13px; line-height:20px; color:${BLUE};">•</td><td valign="top" style="font-size:13px; line-height:20px; color:${NAVY}; padding-bottom:4px;">${esc(t)}</td></tr>`;
  const grupo = (titulo: string, lineas: string[]) =>
    lineas.length === 0 ? "" : `<div style="font-size:10px; font-weight:bold; color:${SLATE}; letter-spacing:0.6px; margin:10px 0 4px 0;">${titulo}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${lineas.map(vineta).join("")}</table>`;
  return `
    <div style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; padding:14px 18px; margin-bottom:16px;">
      ${seccionTitulo("RESUMEN PARA DIRECCIÓN")}
      ${grupo("INDICADORES PRINCIPALES", inf.indicadores)}${grupo("PRINCIPALES HALLAZGOS", inf.hallazgos)}${grupo("ACCIONES PRIORITARIAS", inf.acciones)}
    </div>`;
}

/** Encabezado de cada proyecto, como el de las vistas de dashboard. */
function encabezadoProyecto(d: EstatusFlota): string {
  return `
    <div style="background:${NAVY}; border-radius:8px; border-left:4px solid ${BLUE}; padding:12px 18px; margin:10px 0 14px 0;">
      <div style="font-size:16px; font-weight:bold; color:#ffffff;">${esc(d.proyectoLabel)}</div>
      <div style="font-size:10px; color:#a8b4c8; margin-top:3px; letter-spacing:0.3px;">${esc(`${n(d.cuadre.activas)} UNIDADES ACTIVAS`)}</div>
    </div>`;
}

/** Botón a la foto en línea (mismo botón que los demás correos, src/lib/email.ts); sin liga, un aviso. */
function bloqueLiga(liga: string | null, soloCorreo: boolean): string {
  if (soloCorreo) return "";
  if (!liga) {
    return `
    <div style="background:#fff7ed; border:1px solid #fed7aa; border-radius:8px; padding:12px 16px; margin-bottom:16px; font-size:12px; color:#9a3412;">
      Esta vez no se pudo generar la liga al reporte completo. Puedes consultarlo en Orión: Dashboards → Generar reporte.
    </div>`;
  }
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 20px 0;">
      <tr>
        <td align="center">
          <table role="presentation" cellpadding="0" cellspacing="0">
            <tr>
              <td style="border-radius:8px; background:${BLUE};">
                <a href="${esc(liga)}" style="display:inline-block; padding:12px 28px; font-size:14px; font-weight:600; color:#ffffff; text-decoration:none;">Abrir el reporte con IA</a>
              </td>
            </tr>
          </table>
          <div style="font-size:11px; color:${SLATE}; margin-top:10px; line-height:16px;">
            Pregúntale a Orión sobre estas cifras, consulta las listas completas y los históricos; no requiere iniciar sesión.<br />
            Cualquiera con la liga puede abrir el reporte: no reenvíes este correo fuera de la organización.
          </div>
        </td>
      </tr>
    </table>`;
}

function tablaWidgetVista(w: Extract<WidgetReporte, { tipo: "tabla" }>): string {
  const celdaHeader = (texto: string, derecha: boolean) =>
    `<td${derecha ? ' align="right"' : ""} style="padding:6px 12px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">${esc(texto.toUpperCase())}</td>`;
  const cuerpo =
    w.filas.length === 0
      ? `<tr><td colspan="${w.columnas.length}" style="padding:6px 12px; color:${SLATE}; font-style:italic;">Sin registros.</td></tr>`
      : w.filas
          .map(
            (fila, i) => `
          <tr>${fila
            .map((v, j) => {
              const col = w.columnas[j];
              const colorRegla = w.colores[i]?.[j];
              return `<td${col?.numerica ? ' align="right"' : ""} style="padding:5px 12px; color:${colorRegla ?? NAVY};${colorRegla ? " font-weight:bold;" : ""} border-bottom:1px solid ${BORDER};">${esc(formatearCeldaBI(v, col?.numerica ? "numero" : "texto", col?.sufijo))}</td>`;
            })
            .join("")}</tr>`
          )
          .join("");
  const nota =
    w.totalFilas > w.filas.length
      ? `<div style="font-size:10px; color:${SLATE}; margin-top:4px;">Se muestran ${w.filas.length} de ${w.totalFilas} registros — el detalle completo está en el dashboard.</div>`
      : "";
  return `
    <div style="margin-bottom:16px;">
      ${seccionTitulo(w.titulo.toUpperCase())}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; border-collapse:collapse; font-size:11px;">
        <tr style="background:${SURFACE};">${w.columnas.map((c) => celdaHeader(c.label, c.numerica)).join("")}</tr>
        ${cuerpo}
      </table>
      ${nota}
    </div>`;
}

/** Bloque con una vista de "Mis dashboards" elegida al configurar el reporte (solo en el correo: la foto de /r/[token] no las guarda). */
function bloqueVistaDashboard(vista: VistaDashboardReporte): string {
  const kpis = vista.widgets.filter((w): w is Extract<WidgetReporte, { tipo: "kpi" }> => w.tipo === "kpi");
  const filasKpi = Array.from({ length: Math.ceil(kpis.length / 3) })
    .map((_, i) => filaTarjetas(kpis.slice(i * 3, i * 3 + 3).map((k) => tarjeta(k.titulo, kpi(esc(formatearValorBI(k.valor, k.sufijo)), k.detalle, k.color)))))
    .join("");
  const resto = vista.widgets
    .map((w) =>
      w.tipo === "tabla"
        ? tablaWidgetVista(w)
        : w.tipo === "grafica"
          ? `<div style="margin-bottom:16px;">${seccionTitulo(w.titulo.toUpperCase())}<div style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; padding:8px;"><img src="cid:${w.cid}" width="640" alt="${esc(w.titulo)}" style="display:block; width:100%; max-width:640px; height:auto;" /></div>${w.nota ? `<div style="font-size:10px; color:${SLATE}; margin-top:4px;">${esc(w.nota)}</div>` : ""}</div>`
          : w.tipo === "nota"
          ? `<div style="margin-bottom:16px;">${seccionTitulo(w.titulo.toUpperCase())}<div style="font-size:11px; color:${SLATE}; font-style:italic;">${esc(w.texto)}</div></div>`
          : ""
    )
    .join("");
  return `
    <div style="margin-bottom:24px;">
      <div style="background:${NAVY}; border-radius:8px; border-left:4px solid ${BLUE}; padding:14px 18px; margin-bottom:14px;">
        <div style="font-size:16px; font-weight:bold; color:#ffffff;">${esc(vista.nombre)}</div>
        <div style="font-size:10px; color:#a8b4c8; margin-top:3px; letter-spacing:0.3px;">DASHBOARD · CIFRAS AL ${esc(fmtFechaHtml(new Date()).toUpperCase())}</div>
      </div>
      ${filasKpi}
      ${resto}
    </div>`;
}

/**
 * Correo de "Estatus de flota" (envío manual y programado): tarjetas del General
 * (si se incluye) con su desglose por proyecto, el resumen para dirección, cada
 * proyecto con sus tarjetas, las vistas de dashboard elegidas y, al final, el botón
 * a la foto en línea (`liga`; null = no se pudo guardar o es «solo correo»).
 * `secciones` (visibles) decide qué tarjetas y si va el resumen.
 */
export function generarEstatusFlotaHtml(
  datos: EstatusFlotaReporte,
  liga: string | null,
  secciones: SeccionReporteId[] = ORDEN_SECCIONES_DEFAULT,
  incluirGeneral = true,
  vistasDashboard: VistaDashboardReporte[] = [],
  tendencia: TendenciaReporte = {},
  /** «Solo correo»: sin botón ni aviso de la liga, porque no hay página en línea. */
  soloCorreo = false
): string {
  const bloques = Object.fromEntries(datos.porProyecto.map((p) => [p.proyectoLabel, p]));
  const tend = (clave: string) => tendencia[clave] ?? [];
  // La tendencia trae la foto actual al final: el envío anterior es el último con corte previo.
  const previoDe = (clave: string) => tend(clave).filter((p) => new Date(p.hasta) < datos.hasta).at(-1) ?? null;
  const conResumen = secciones.includes("resumenBreve");
  const bloque = (d: EstatusFlota, clave: string, resumen: boolean) => tarjetasBloque(d, secciones, previoDe(clave), bloques) + (resumen && conResumen ? resumenBreve(d, tend(clave)) : "");
  const cuerpo = [
    incluirGeneral ? bloque(datos.general, "general", true) : "",
    // Sin General, cada proyecto lleva su propio resumen.
    ...datos.porProyecto.map((p) => encabezadoProyecto(p) + bloque(p, p.proyectoLabel, !incluirGeneral)),
    ...vistasDashboard.map(bloqueVistaDashboard),
    bloqueLiga(liga, soloCorreo),
  ].join("");

  const rangoGeneral = `${fmtFechaHtml(datos.desde).toUpperCase()} — ${fmtFechaHtml(datos.hasta).toUpperCase()}`;
  // Hora de México explícita: el servidor corre en UTC y, sin timeZone, un
  // envío después de las 18:00 MX salía fechado al día siguiente.
  const fechaGeneracion = new Date().toLocaleDateString("es-MX", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "America/Mexico_City" });

  return `
<!DOCTYPE html>
<html lang="es">
  <body style="margin:0; padding:0; background:#f4f6f9; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f9; padding:24px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="680" cellpadding="0" cellspacing="0" style="max-width:680px; width:100%;">
            <tr>
              <td style="padding-bottom:16px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${NAVY}; background-image:linear-gradient(135deg, ${NAVY} 0%, #16294a 55%, #1c3f78 100%); border-radius:14px; overflow:hidden;">
                  <tr>
                    <td style="padding:26px 28px; border-top:4px solid ${BLUE};">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                        <tr>
                          <td valign="middle">
                            <div style="font-family:Georgia,serif; font-size:26px; font-weight:800; color:#ffffff; letter-spacing:0.3px;">Orión</div>
                            <div style="font-size:11px; color:#a8b4c8; margin-top:2px; letter-spacing:0.4px;">CONTROL VEHICULAR · GRUPO KABAT</div>
                          </td>
                          <td align="right" valign="middle" width="90">
                            <img src="${KABAT_LOGO_DATA_URI}" width="72" height="49" alt="Grupo Kabat" style="display:block; width:72px; height:49px; object-fit:contain;" />
                          </td>
                        </tr>
                      </table>
                      <div style="height:1px; background:rgba(255,255,255,0.12); margin:18px 0 16px 0;"></div>
                      <div style="font-size:19px; font-weight:bold; color:#ffffff;">Reporte semanal de flota</div>
                      <div style="font-size:11.5px; color:#c3cee2; margin-top:5px;">Periodo ${esc(rangoGeneral)} · Generado el ${esc(fechaGeneracion)}</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td>${cuerpo}</td>
            </tr>
            <tr>
              <td style="padding:12px 0; text-align:center; font-size:10px; color:${SLATE}; border-top:1px solid ${BORDER};">
                Reporte generado automáticamente por Orión · Control Vehicular — Grupo Kabat
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
