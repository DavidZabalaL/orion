// Cuerpo HTML del correo de "Estatus de flota" — reemplaza al PDF adjunto:
// mismo contenido/orden de secciones que EstatusFlotaDocument.tsx (ver ese
// archivo para la versión PDF de descarga), pero maquetado con <table> a la
// antigua para que se vea bien en clientes de correo (Outlook de escritorio
// no soporta flexbox/grid). Se pidió explícitamente que el correo ya no
// lleve PDF adjunto — todo el contenido va en el cuerpo.
import { CATEGORIA_GASTO_LABEL } from "@/lib/categorias-gasto";
import { LABEL_MOTIVO } from "@/lib/reportes/estatus-flota-labels";
import { TIPO_VEHICULO_LABEL } from "@/lib/estatus";
import { fmtMoney } from "@/lib/formato";
import { formatearValorBI, formatearCeldaBI } from "@/lib/bi/formato-valor";
import type { VistaDashboardReporte, WidgetReporte } from "@/lib/reportes/vista-dashboard-reporte";
import { KABAT_LOGO_DATA_URI } from "@/components/dashboard/kabat-logo-base64";
import {
  type EstatusFlota,
  type EstatusFlotaReporte,
  type FlotaProyecto,
  type ApoyoReporteItem,
  type UnidadReporteItem,
  TIPO_SINIESTRO_LABEL,
  ESTATUS_SINIESTRO_LABEL,
  ESTATUS_GASTO_LABEL,
} from "@/lib/reportes/estatus-flota";
import type { IndicadorDashboard } from "@/components/dashboard/EstatusFlotaDocument";
import { ORDEN_SECCIONES_DEFAULT, type SeccionReporteId } from "@/lib/reportes/estatus-flota-secciones";
import { AGRUPACION_TEMPORAL_LABEL } from "@/lib/reportes/campos-extra-tipos";
import { colorParaValor, promedioDe, type ReglaColorColumna } from "@/lib/bi/reglas-color";
import type { TipoVehiculo, CategoriaGasto } from "@/generated/prisma/enums";

const NAVY = "#0f1b2d";
const BLUE = "#2b7fff";
const GREEN = "#22c55e";
const RED = "#ef4444";
const SLATE = "#6b7785";
const BORDER = "#e8ecef";
const SURFACE = "#f6f9fc";
const PALETA_BARRAS = ["#f59e0b", "#22c55e", "#6366f1", "#38bdf8", "#ef4444", "#a855f7", "#14b8a6", "#f43f5e"];
const TIPOS_VEHICULO_ORDEN: TipoVehiculo[] = ["CAMIONETA", "GRUA", "AUTO", "MOTO", "OTRO"];

/** "General" es la etiqueta interna del alcance sin restricción de proyecto — se muestra como "Todos los proyectos", más claro para quien lee el reporte. */
function etiquetaAlcance(proyectoLabel: string): string {
  return proyectoLabel === "General" ? "Todos los proyectos" : proyectoLabel;
}

function esc(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function fmtFechaHtml(fecha: Date): string {
  return fecha.toLocaleDateString("es-MX", { year: "numeric", month: "short", day: "numeric", timeZone: "America/Mexico_City" }).replace(".", "");
}

function fmtFechaCorta(fecha: Date): string {
  return fecha.toLocaleDateString("es-MX", { month: "short", day: "numeric", timeZone: "America/Mexico_City" }).replace(".", "");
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

function barrasHorizontal(filas: { label: string; valor: number }[], vacio: string, formatear: (v: number) => string, reglasColor?: ReglaColorColumna[]): string {
  if (filas.length === 0) return `<div style="font-size:11px; color:${SLATE}; font-style:italic;">${esc(vacio)}</div>`;
  const max = Math.max(...filas.map((f) => f.valor));
  const promedio = promedioDe(filas.map((f) => f.valor));
  return filas
    .map((f, i) => {
      const pct = max > 0 ? Math.max(2, Math.round((f.valor / max) * 100)) : 0;
      const color = colorParaValor(f.valor, f.label, reglasColor, promedio) ?? PALETA_BARRAS[i % PALETA_BARRAS.length];
      return `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:8px;">
        <tr>
          <td width="30%" style="font-size:10px; color:${SLATE};">${esc(f.label)}</td>
          <td width="50%">
            <div style="background:${SURFACE}; border-radius:3px; height:9px; overflow:hidden;">
              <div style="background:${color}; width:${pct}%; height:9px;"></div>
            </div>
          </td>
          <td width="20%" align="right" style="font-size:10px; font-weight:bold; color:${NAVY};">${esc(formatear(f.valor))}</td>
        </tr>
      </table>`;
    })
    .join("");
}

function seccionTitulo(texto: string): string {
  return `<div style="font-size:11px; font-weight:bold; color:${NAVY}; letter-spacing:0.5px; margin-bottom:8px;">${esc(texto)}</div>`;
}

function tablaUnidadesNoDisponibles(datos: EstatusFlota): string {
  if (datos.indisponibilidadDetalle.length === 0) return tablaGastoPorPartida(datos);
  const filas = [...datos.indisponibilidadDetalle].sort((a, b) => {
    const etiquetaA = a.motivo === "SIN_MOTIVO" ? "Sin motivo" : LABEL_MOTIVO[a.motivo];
    const etiquetaB = b.motivo === "SIN_MOTIVO" ? "Sin motivo" : LABEL_MOTIVO[b.motivo];
    return etiquetaA !== etiquetaB ? etiquetaA.localeCompare(etiquetaB) : a.numeroEconomico.localeCompare(b.numeroEconomico);
  });
  return `
    <div style="margin-bottom:16px;">
      ${seccionTitulo(`UNIDADES NO DISPONIBLES — DETALLE (${filas.length})`)}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; border-collapse:collapse; font-size:11px;">
        <tr style="background:${SURFACE};">
          <td style="padding:6px 12px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">ECONÓMICO</td>
          <td style="padding:6px 12px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">VEHÍCULO</td>
          <td style="padding:6px 12px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">TIPO</td>
          <td style="padding:6px 12px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">PROYECTO</td>
          <td style="padding:6px 12px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">MOTIVO</td>
          <td style="padding:6px 12px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">DESCRIPCIÓN</td>
          <td style="padding:6px 12px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">INGRESO</td>
          <td style="padding:6px 12px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">SALIDA EST.</td>
          <td align="right" style="padding:6px 12px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">GASTO</td>
        </tr>
        ${filas
          .map(
            (u) => `
          <tr>
            <td style="padding:5px 12px; font-weight:bold; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(u.numeroEconomico)}</td>
            <td style="padding:5px 12px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(u.vehiculo ?? "—")}</td>
            <td style="padding:5px 12px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${u.tipoVehiculo ? esc(TIPO_VEHICULO_LABEL[u.tipoVehiculo]) : "—"}</td>
            <td style="padding:5px 12px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(u.proyecto ?? "—")}</td>
            <td style="padding:5px 12px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(u.motivo === "SIN_MOTIVO" ? "Sin motivo" : LABEL_MOTIVO[u.motivo])}</td>
            <td style="padding:5px 12px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(u.motivoDetalle ?? "—")}</td>
            <td style="padding:5px 12px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${u.fechaIngresoTaller ? esc(fmtFechaCorta(u.fechaIngresoTaller)) : "—"}</td>
            <td style="padding:5px 12px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${u.fechaEstimadaSalida ? esc(fmtFechaCorta(u.fechaEstimadaSalida)) : "—"}</td>
            <td align="right" style="padding:5px 12px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${u.costoMantenimiento !== null ? esc(fmtMoney(u.costoMantenimiento)) : "—"}</td>
          </tr>`
          )
          .join("")}
      </table>
    </div>
    ${tablaGastoPorPartida(datos)}`;
}

function subtablaGastoPorPartida(titulo: string, categorias: { categoria: CategoriaGasto; monto: number }[], total: number): string {
  if (categorias.length === 0) {
    return `
    <div style="margin-bottom:12px;">
      <div style="font-size:10px; font-weight:bold; color:${SLATE}; margin-bottom:4px;">${esc(titulo)}</div>
      <div style="font-size:11px; color:${SLATE}; font-style:italic;">Sin gastos registrados.</div>
    </div>`;
  }
  return `
    <div style="margin-bottom:12px;">
      <div style="font-size:10px; font-weight:bold; color:${SLATE}; margin-bottom:4px;">${esc(titulo)}</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; border-collapse:collapse; font-size:11px;">
        <tr style="background:${SURFACE};">
          <td style="padding:6px 12px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">PARTIDA</td>
          <td align="right" style="padding:6px 12px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">MONTO</td>
        </tr>
        ${categorias
          .map(
            (g) => `
          <tr>
            <td style="padding:5px 12px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(CATEGORIA_GASTO_LABEL[g.categoria] ?? g.categoria)}</td>
            <td align="right" style="padding:5px 12px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(fmtMoney(g.monto))}</td>
          </tr>`
          )
          .join("")}
        <tr>
          <td style="padding:6px 12px; font-weight:bold; color:${NAVY};">Total</td>
          <td align="right" style="padding:6px 12px; font-weight:bold; color:${NAVY};">${esc(fmtMoney(total))}</td>
        </tr>
      </table>
    </div>`;
}

/**
 * Siempre muestra TRES desgloses, claramente rotulados: el del periodo que
 * cubre este reporte (puede ser 7/15/30/60/90 días), el del mes en curso y el acumulado anual —
 * se pidió explícitamente no mostrar solo uno, para no confundir "gasto del
 * periodo" con "gasto del mes" cuando el periodo configurado no es el mes completo.
 */
function tablaGastoPorPartida(datos: EstatusFlota): string {
  if (datos.gastoPorCategoria.length === 0 && datos.gastoPorCategoriaMes.length === 0 && datos.gastoPorCategoriaAnio.length === 0) return "";
  const nombreMes = datos.hasta.toLocaleDateString("es-MX", { month: "long", year: "numeric", timeZone: "America/Mexico_City" });
  return `
    <div style="margin-bottom:16px;">
      ${seccionTitulo("GASTO DEL PROYECTO POR PARTIDA")}
      ${subtablaGastoPorPartida(`DEL PERIODO (${fmtFechaCorta(datos.desde)} – ${fmtFechaCorta(datos.hasta)})`, datos.gastoPorCategoria, datos.gastoTotal)}
      ${subtablaGastoPorPartida(`MES EN CURSO (${nombreMes.toUpperCase()}, AL ${fmtFechaCorta(datos.hasta)})`, datos.gastoPorCategoriaMes, datos.gastoTotalMes)}
      ${subtablaGastoPorPartida(`ACUMULADO ANUAL (1 ENE – ${fmtFechaCorta(datos.hasta)})`, datos.gastoPorCategoriaAnio, datos.gastoAcumuladoAnio)}
    </div>`;
}

function tablaFlotaPorProyecto(datos: FlotaProyecto[]): string {
  if (datos.length === 0) return "";
  const tiposPresentes = TIPOS_VEHICULO_ORDEN.filter((t) => datos.some((p) => (p.porTipo[t] ?? 0) > 0));
  const totalGeneral = datos.reduce((acc, p) => acc + p.total, 0);
  return `
    <div style="margin-bottom:16px;">
      ${seccionTitulo(`FLOTA POR PROYECTO (${totalGeneral} unidades activas)`)}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; border-collapse:collapse; font-size:11px;">
        <tr style="background:${SURFACE};">
          <td style="padding:6px 12px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">PROYECTO</td>
          ${tiposPresentes.map((t) => `<td align="right" style="padding:6px 12px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">${esc(TIPO_VEHICULO_LABEL[t].toUpperCase())}</td>`).join("")}
          <td align="right" style="padding:6px 12px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">TOTAL</td>
        </tr>
        ${datos
          .map(
            (p) => `
          <tr>
            <td style="padding:5px 12px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(p.proyecto)}</td>
            ${tiposPresentes.map((t) => `<td align="right" style="padding:5px 12px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${p.porTipo[t] ?? 0}</td>`).join("")}
            <td align="right" style="padding:5px 12px; font-weight:bold; color:${NAVY}; border-bottom:1px solid ${BORDER};">${p.total}</td>
          </tr>`
          )
          .join("")}
      </table>
    </div>`;
}

function listaProximosServicios(datos: EstatusFlota): string {
  if (datos.proximosServicios.length === 0) {
    return `<div style="font-size:11px; color:${SLATE}; font-style:italic;">Sin mantenimiento programado</div>`;
  }
  const MAX_MOSTRAR = 10;
  const filas = datos.proximosServicios.slice(0, MAX_MOSTRAR);
  const restantes = datos.proximosServicios.length - filas.length;
  const abrev: Record<string, string> = { MANTENIMIENTO_PREVENTIVO: "Prev", MANTENIMIENTO_CORRECTIVO: "Corr" };
  return `
    ${filas
      .map((f) => `<div style="font-size:11px; color:${NAVY}; margin-bottom:4px;">• ${esc(f.numeroEconomico)}${f.proyecto ? ` (${esc(f.proyecto)})` : ""} — ${esc(abrev[f.categoria] ?? CATEGORIA_GASTO_LABEL[f.categoria] ?? f.categoria)} - ${esc(fmtFechaCorta(f.fecha))}</div>`)
      .join("")}
    ${restantes > 0 ? `<div style="font-size:11px; color:${SLATE}; font-style:italic;">+ ${restantes} más</div>` : ""}`;
}

/** Lista simple de unidades (checklists / GPS): unidad, proyecto y una columna de detalle. */
function tablaUnidades(titulo: string, filas: UnidadReporteItem[], columnaDetalle: string, vacio: string): string {
  const th = (texto: string) => `<td style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">${esc(texto)}</td>`;
  const td = (texto: string) => `<td style="padding:5px 10px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(texto)}</td>`;
  return `
    <div style="margin-bottom:16px;">
      ${seccionTitulo(`${titulo} (${filas.length})`)}
      ${filas.length === 0
        ? `<div style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; padding:12px; font-size:11px; color:${SLATE}; font-style:italic;">${esc(vacio)}</div>`
        : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; border-collapse:collapse; font-size:11px;">
            <tr style="background:${SURFACE};">${th("UNIDAD")}${th("PROYECTO")}${th(columnaDetalle)}</tr>
            ${filas.map((u) => `<tr>${td(u.numeroEconomico + (u.vehiculo ? ` (${u.vehiculo})` : ""))}${td(u.proyecto ?? "—")}${td(u.detalle)}</tr>`).join("")}
          </table>`}
    </div>`;
}

function tablaSiniestros(datos: EstatusFlota): string {
  const filas = datos.siniestrosDetalle;
  return `
    <div style="margin-bottom:16px;">
      ${seccionTitulo(`SINIESTROS (${datos.siniestrosPeriodo} en el periodo · ${datos.siniestrosAcumuladoAnio} acumulados en el año)`)}
      ${filas.length === 0 ? `
        <div style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; padding:12px; font-size:11px; color:${SLATE}; font-style:italic;">
          Sin siniestros registrados en el periodo.
        </div>
      ` : `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; border-collapse:collapse; font-size:11px;">
          <tr style="background:${SURFACE};">
            <td style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">FOLIO</td>
            <td style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">FECHA</td>
            <td style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">UNIDAD</td>
            <td style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">PROYECTO</td>
            <td style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">TIPO</td>
            <td style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">ESTATUS</td>
            <td align="right" style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">COSTO/EST.</td>
            <td style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">DESCRIPCIÓN</td>
          </tr>
          ${filas.map((s) => `
            <tr>
              <td style="padding:5px 10px; font-weight:bold; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(s.folio)}</td>
              <td style="padding:5px 10px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(fmtFechaCorta(s.fecha))}</td>
              <td style="padding:5px 10px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(s.numeroEconomico)}${s.vehiculo ? ` (${esc(s.vehiculo)})` : ""}</td>
              <td style="padding:5px 10px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(s.proyecto ?? "—")}</td>
              <td style="padding:5px 10px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(TIPO_SINIESTRO_LABEL[s.tipo] ?? s.tipo)}</td>
              <td style="padding:5px 10px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(ESTATUS_SINIESTRO_LABEL[s.estatus] ?? s.estatus)}</td>
              <td align="right" style="padding:5px 10px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${s.costo !== null ? esc(fmtMoney(s.costo)) : "—"}</td>
              <td style="padding:5px 10px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(s.descripcion)}</td>
            </tr>
          `).join("")}
        </table>
      `}
    </div>`;
}

function renderSubtablaApoyoHtml(titulo: string, items: ApoyoReporteItem[], totalMonto: number): string {
  return `
    <div style="margin-bottom:12px;">
      <div style="font-size:10px; font-weight:bold; color:${SLATE}; margin-bottom:4px;">${esc(titulo)} (${items.length} solicitudes · ${esc(fmtMoney(totalMonto))})</div>
      ${items.length === 0 ? `
        <div style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; padding:8px 12px; font-size:11px; color:${SLATE}; font-style:italic;">
          Sin solicitudes registradas.
        </div>
      ` : `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; border-collapse:collapse; font-size:11px;">
          <tr style="background:${SURFACE};">
            <td style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">FECHA</td>
            <td style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">UNIDAD</td>
            <td style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">PROYECTO</td>
            <td style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">CONCEPTO</td>
            <td style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">PROVEEDOR</td>
            <td style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">ESTATUS</td>
            <td style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">ODC / SC</td>
            <td align="right" style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">IMPORTE</td>
          </tr>
          ${items.map((a) => `
            <tr>
              <td style="padding:5px 10px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(fmtFechaCorta(a.fecha))}</td>
              <td style="padding:5px 10px; font-weight:bold; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(a.numeroEconomico ?? "—")}</td>
              <td style="padding:5px 10px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(a.proyecto ?? "—")}</td>
              <td style="padding:5px 10px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(a.descripcion ?? a.servicio ?? CATEGORIA_GASTO_LABEL[a.categoria] ?? a.categoria)}</td>
              <td style="padding:5px 10px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(a.proveedor ?? "—")}</td>
              <td style="padding:5px 10px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(ESTATUS_GASTO_LABEL[a.estatus] ?? a.estatus)}</td>
              <td style="padding:5px 10px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc([a.odc ? `ODC: ${a.odc}` : null, a.sc ? `SC: ${a.sc}` : null].filter(Boolean).join(" · ") || "—")}</td>
              <td align="right" style="padding:5px 10px; font-weight:bold; color:${NAVY}; border-bottom:1px solid ${BORDER};">${esc(fmtMoney(a.costo))}</td>
            </tr>
          `).join("")}
        </table>
      `}
    </div>`;
}

function tablaApoyosComprasFinanzas(datos: EstatusFlota): string {
  const totalGeneral = datos.totalApoyosCompras + datos.totalApoyosFinanzas + datos.apoyosOtros.reduce((acc, a) => acc + a.costo, 0);
  const totalItems = datos.apoyosCompras.length + datos.apoyosFinanzas.length + datos.apoyosOtros.length;
  return `
    <div style="margin-bottom:16px;">
      ${seccionTitulo(`APOYOS DE COMPRAS Y FINANZAS (${totalItems} solicitudes · ${esc(fmtMoney(totalGeneral))})`)}
      ${renderSubtablaApoyoHtml("APOYOS DE COMPRAS", datos.apoyosCompras, datos.totalApoyosCompras)}
      ${renderSubtablaApoyoHtml("APOYOS DE FINANZAS", datos.apoyosFinanzas, datos.totalApoyosFinanzas)}
      ${datos.apoyosOtros.length > 0 ? renderSubtablaApoyoHtml("OTROS APOYOS", datos.apoyosOtros, datos.apoyosOtros.reduce((acc, a) => acc + a.costo, 0)) : ""}
    </div>`;
}

/**
 * true si algún indicador del dashboard (snapshot de "Mis dashboards" al
 * momento del envío, ej. "Enviar ahora") ya cubre este concepto — en ese
 * caso la tarjeta equivalente del resumen del reporte se omite para no
 * mostrar el mismo dato dos veces con cifras potencialmente distintas (una
 * es snapshot actual, la otra es el cálculo propio del periodo del reporte).
 */
function cubiertoPorDashboard(indicadoresDashboard: IndicadorDashboard[] | undefined, ...palabrasClave: string[]): boolean {
  if (!indicadoresDashboard || indicadoresDashboard.length === 0) return false;
  const titulos = indicadoresDashboard.map((i) => i.title.toLowerCase());
  return palabrasClave.some((p) => titulos.some((t) => t.includes(p)));
}

/** Bloque completo (todas las secciones, en el orden elegido) para un alcance — general o un proyecto individual. */
function bloqueEstatus(datos: EstatusFlota, indicadoresDashboard: IndicadorDashboard[] | undefined, ordenSecciones: SeccionReporteId[]): string {
  const pctPresupuesto = datos.presupuestoMes.asignado > 0 ? Math.round((datos.gastoTotal / datos.presupuestoMes.asignado) * 100) : 0;
  const totalDisp = datos.unidadesDisponibles + datos.unidadesNoDisponibles;
  const pctDisp = totalDisp > 0 ? Math.round((datos.unidadesDisponibles / totalDisp) * 1000) / 10 : 0;

  const secciones: Record<SeccionReporteId, () => string> = {
    // Contrato dic-2026: secciones nuevas, las pintan los agentes C1 (correo) y C2 (página y PDF).
    resumenBreve: () => "",
    tablaProyectos: () => "",
    mesVsMes: () => "",
    ocSinPagar: () => "",
    movimientoSinTurno: () => "",

    indicadoresDashboard: () => {
      const kpisEfectivos = (indicadoresDashboard ?? []).filter(
        (ind) => !ind.title.toLowerCase().includes("presupuesto")
      );
      return kpisEfectivos.length > 0
        ? Array.from({ length: Math.ceil(kpisEfectivos.length / 3) })
            .map((_, i) => filaTarjetas(kpisEfectivos.slice(i * 3, i * 3 + 3).map((ind) => tarjeta(ind.title, kpi(esc(ind.value))))))
            .join("")
        : "";
    },

    disponibilidad: () => {
      const tarjetasResumen: string[] = [];
      if (!cubiertoPorDashboard(indicadoresDashboard, "sla"))
        tarjetasResumen.push(
          tarjeta(
            "SLA del periodo",
            kpi(
              datos.slaPromedio !== null ? `${datos.slaPromedio}%` : "—",
              `Del ${esc(fmtFechaCorta(datos.desde))} al ${esc(fmtFechaCorta(datos.hasta))} (ponderado)`
            )
          )
        );
      if (!cubiertoPorDashboard(indicadoresDashboard, "unidades"))
        tarjetasResumen.push(
          tarjeta(
            "Disponibilidad al corte",
            kpi(
              String(datos.totalUnidades),
              `Al corte del ${esc(fmtFechaCorta(datos.hasta))} (${datos.unidadesDisponibles} disp. · ${datos.unidadesNoDisponibles} no disp.)`
            )
          )
        );
      tarjetasResumen.push(tarjeta("Siniestros", kpi(String(datos.siniestrosPeriodo), `en el periodo · ${datos.siniestrosAcumuladoAnio} acumulados en el año`)));
      if (!cubiertoPorDashboard(indicadoresDashboard, "checklist")) {
        const bloqueChk = (tipo: string, pct: number | null, con: number, total: number) => {
          const extraTotal = total > con ? ` (${total} en total)` : "";
          const detalle =
            datos.unidadesMovieron > 0
              ? `${con} de ${datos.unidadesMovieron} unidades que se movieron${extraTotal}`
              : `${con} con checklist (0 unidades con movimiento GPS)`;
          return `${kpi(pct !== null ? `${pct}%` : "—", detalle)}
             <div style="font-size:10px; color:${SLATE}; font-weight:600; text-transform:uppercase; letter-spacing:0.02em; margin-top:2px;">Checklists ${tipo} del periodo</div>`;
        };
        tarjetasResumen.push(
          tarjeta(
            "Actividad de checklists",
            `${bloqueChk("diarios", datos.pctChecklistDiario, datos.unidadesConChecklistDiario, datos.unidadesConChecklistDiarioTotal)}
             <div style="height:10px;"></div>
             ${bloqueChk("semanales", datos.pctChecklistSemanal, datos.unidadesConChecklistSemanal, datos.unidadesConChecklistSemanalTotal)}`
          )
        );
      }
      if (!cubiertoPorDashboard(indicadoresDashboard, "no disponible", "unidades", "disponible"))
        tarjetasResumen.push(
          tarjeta(
            "Unidades no disponibles al corte",
            kpi(
              String(datos.unidadesNoDisponibles),
              `Al corte del ${esc(fmtFechaCorta(datos.hasta))} (de ${datos.totalUnidades} totales)`
            )
          )
        );

      // Presupuesto anualizado: Gasto acumulado en lo que va del año y en el mismo recuadro el valor presupuestado
      const pctPresupuestoAnual = datos.presupuestoAnual > 0 ? Math.round((datos.gastoAcumuladoAnio / datos.presupuestoAnual) * 100) : 0;
      tarjetasResumen.push(
        tarjeta(
          "Presupuesto anualizado",
          `${kpi(esc(fmtMoney(datos.gastoAcumuladoAnio)))}
           <div style="font-size:10px; color:${SLATE}; font-weight:600; text-transform:uppercase; letter-spacing:0.02em; margin-top:2px;">Acumulado en lo que va del año</div>
           <div style="background:${SURFACE}; border-radius:4px; height:7px; overflow:hidden; margin-top:8px;">
             <div style="background:${pctPresupuestoAnual > 100 ? RED : GREEN}; width:${Math.min(100, pctPresupuestoAnual)}%; height:7px;"></div>
           </div>
           <div style="font-size:11px; color:${SLATE}; margin-top:5px;">
             <strong style="color:${NAVY};">Presupuestado:</strong> ${esc(fmtMoney(datos.presupuestoAnual))}${datos.presupuestoAnual > 0 ? ` · <span style="font-weight:600; color:${pctPresupuestoAnual > 100 ? RED : GREEN};">${pctPresupuestoAnual}% ejercido</span>` : ""}
           </div>`
        )
      );
      return Array.from({ length: Math.ceil(tarjetasResumen.length / 3) })
        .map((_, i) => filaTarjetas(tarjetasResumen.slice(i * 3, i * 3 + 3)))
        .join("");
    },

    presupuestoPartidas: () =>
      filaTarjetas([
        tarjeta(
          "Disponibilidad al corte",
          `<div style="font-size:20px; font-weight:bold; color:${totalDisp > 0 ? GREEN : SLATE};">${totalDisp > 0 ? `${pctDisp}%` : "—"}</div>
           <div style="font-size:11px; color:${SLATE}; margin-top:4px;">
             <span style="color:${GREEN};">●</span> Disp. (${datos.unidadesDisponibles}) &nbsp; <span style="color:${SLATE};">●</span> No disp. (${datos.unidadesNoDisponibles})
           </div>
           <div style="font-size:10px; color:${SLATE}; margin-top:4px;">Al corte del ${esc(fmtFechaCorta(datos.hasta))} (${datos.unidadesDisponibles} de ${datos.totalUnidades} unidades)</div>`
        ),
        tarjeta(
          "Gasto del periodo vs. presupuesto",
          `${kpi(esc(fmtMoney(datos.gastoTotal)))}
           <div style="background:${SURFACE}; border-radius:4px; height:7px; overflow:hidden; margin-top:10px;">
             <div style="background:${pctPresupuesto > 100 ? RED : GREEN}; width:${Math.min(100, pctPresupuesto)}%; height:7px;"></div>
           </div>
           <div style="font-size:11px; color:${SLATE}; margin-top:4px;">Mes: ${esc(fmtMoney(datos.presupuestoMes.asignado))} · ${pctPresupuesto}%</div>`
        ),
        tarjeta("Desglose de gastos del periodo", barrasHorizontal(datos.gastoPorCategoria.map((g) => ({ label: CATEGORIA_GASTO_LABEL[g.categoria] ?? g.categoria, valor: g.monto })), "Sin gastos registrados en el periodo.", (v) => fmtMoney(v))),
      ]),

    flotaPorProyecto: () => tablaFlotaPorProyecto(datos.flotaPorProyecto),

    proximosServicios: () => filaTarjetas([tarjeta("Próximos servicios (7 días)", listaProximosServicios(datos))]),

    unidadesNoDisponibles: () => tablaUnidadesNoDisponibles(datos),

    siniestros: () => tablaSiniestros(datos),

    apoyosComprasFinanzas: () => tablaApoyosComprasFinanzas(datos),

    checklistsPendientes: () =>
      tablaUnidades("CHECKLISTS DIARIOS PENDIENTES — DÍAS CON MOVIMIENTO GPS SIN DIARIO", datos.checklistsPendientes.diarios, "DIARIOS PENDIENTES (FECHAS)", "Ninguna unidad se movió sin checklist diario en el periodo.") +
      tablaUnidades("CHECKLISTS SEMANALES PENDIENTES — SIN SEMANAL EN EL PERIODO", datos.checklistsPendientes.semanales, "DISPONIBILIDAD AL CORTE", "Todas las unidades tienen al menos un checklist semanal en el periodo."),

    checklistsRealizados: () =>
      tablaUnidades("CHECKLISTS DIARIOS REALIZADOS EN EL PERIODO", datos.checklistsRealizados.diarios, "CHECKLISTS", "Ninguna unidad registró checklist diario en el periodo.") +
      tablaUnidades("CHECKLISTS SEMANALES REALIZADOS EN EL PERIODO", datos.checklistsRealizados.semanales, "CHECKLISTS", "Ninguna unidad registró checklist semanal en el periodo."),

    gpsSinMovimiento: () => tablaUnidades("UNIDADES SIN MOVIMIENTO GPS (MENOS DE 1 KM)", datos.gpsSinMovimiento, "RECORRIDO", "Todas las unidades que reportaron GPS se movieron."),

    datosAdicionales: () => {
      if (datos.camposExtra.length === 0) return "";
      const tarjetasHtml: string[] = [];
      for (const c of datos.camposExtra) {
        const sufijoAgrupacion = c.agrupacionTemporal ? ` (${AGRUPACION_TEMPORAL_LABEL[c.agrupacionTemporal]})` : "";
        const detalleCampo = `${c.campoLabel} · ${etiquetaAlcance(datos.proyectoLabel)}`;
        const etiquetaPeriodo = c.periodoAcotado ? `Periodo: ${esc(fmtFechaCorta(datos.desde))} – ${esc(fmtFechaCorta(datos.hasta))}` : "Histórico, sin acotar";
        const tituloPeriodo = `${c.datasetLabel} del periodo${sufijoAgrupacion}`;
        tarjetasHtml.push(
          c.tipoVisualizacion === "kpi"
            ? tarjeta(
                tituloPeriodo,
                kpi(esc(formatearValorBI(c.valorKpi ?? 0, c.sufijo)), `${detalleCampo} · ${etiquetaPeriodo}`, colorParaValor(c.valorKpi ?? 0, c.campoLabel, c.reglasColor))
              )
            : tarjeta(
                tituloPeriodo,
                barrasHorizontal((c.filas ?? []).map((f) => ({ label: f.label, valor: f.valor })), "Sin datos.", (v) => formatearValorBI(v, c.sufijo), c.reglasColor) +
                  `<div style="font-size:10px; color:${SLATE}; margin-top:6px;">${esc(detalleCampo)} · ${etiquetaPeriodo}</div>`
              )
        );
        if (c.acumuladoAnio) {
          const tituloAnio = `${c.datasetLabel} — Acumulado anual`;
          const etiquetaAnio = `Acumulado ${c.acumuladoAnio.anio}: 1 ene – ${esc(fmtFechaCorta(datos.hasta))}`;
          tarjetasHtml.push(
            c.tipoVisualizacion === "kpi"
              ? tarjeta(
                  tituloAnio,
                  kpi(esc(formatearValorBI(c.acumuladoAnio.valorKpi ?? 0, c.sufijo)), `${detalleCampo} · ${etiquetaAnio}`, colorParaValor(c.acumuladoAnio.valorKpi ?? 0, c.campoLabel, c.reglasColor))
                )
              : tarjeta(
                  tituloAnio,
                  barrasHorizontal((c.acumuladoAnio.filas ?? []).map((f) => ({ label: f.label, valor: f.valor })), "Sin datos.", (v) => formatearValorBI(v, c.sufijo), c.reglasColor) +
                    `<div style="font-size:10px; color:${SLATE}; margin-top:6px;">${esc(detalleCampo)} · ${etiquetaAnio}</div>`
                )
          );
        }
      }
      return Array.from({ length: Math.ceil(tarjetasHtml.length / 3) })
        .map((_, i) => filaTarjetas(tarjetasHtml.slice(i * 3, i * 3 + 3)))
        .join("");
    },
  };

  return `
    <div style="margin-bottom:24px;">
      <div style="background:${NAVY}; border-radius:8px; border-left:4px solid ${BLUE}; padding:14px 18px; margin-bottom:14px;">
        <div style="font-size:16px; font-weight:bold; color:#ffffff;">${esc(datos.proyectoLabel)}</div>
        <div style="font-size:10px; color:#a8b4c8; margin-top:3px; letter-spacing:0.3px;">ESTATUS DE FLOTA · ${esc(fmtFechaHtml(datos.desde).toUpperCase())} — ${esc(fmtFechaHtml(datos.hasta).toUpperCase())}</div>
      </div>
      ${ordenSecciones.map((id) => secciones[id]()).join("")}
    </div>`;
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

/** Bloque con la vista de "Mis dashboards" elegida al generar el reporte — mismo contenido que PaginaVistaDashboard del PDF. */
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
 * Cuerpo HTML completo del correo de "Estatus de flota" — un bloque por
 * alcance (general, cada proyecto seleccionado), mismo contenido y orden de
 * secciones que la versión PDF de descarga (EstatusFlotaDocument).
 * Reemplaza al adjunto PDF en el envío por correo (manual y programado).
 */
export function generarEstatusFlotaHtml(
  datos: EstatusFlotaReporte,
  indicadoresDashboard?: IndicadorDashboard[],
  ordenSecciones: SeccionReporteId[] = ORDEN_SECCIONES_DEFAULT,
  incluirGeneral = true,
  vistaDashboard?: VistaDashboardReporte | VistaDashboardReporte[] | null
): string {
  const vistas = Array.isArray(vistaDashboard) ? vistaDashboard : vistaDashboard ? [vistaDashboard] : [];
  const bloquesVistas = vistas.map((v) => bloqueVistaDashboard(v)).join("");

  const bloques = [
    bloquesVistas,
    incluirGeneral ? bloqueEstatus(datos.general, indicadoresDashboard, ordenSecciones) : "",
    ...datos.porProyecto.map((p) => bloqueEstatus(p, undefined, ordenSecciones)),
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
              <td>${bloques}</td>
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
