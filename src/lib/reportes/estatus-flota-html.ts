// Cuerpo HTML del correo de "Estatus de flota": corto, con las tarjetas del
// tablero, resumen breve, tabla por proyecto (todo con liga a su detalle) y la liga a la foto completa en línea (/r/[token], con
// históricos y agente de IA); el detalle ya no va en el cuerpo ni en un PDF
// adjunto. Maquetado con <table> y estilos en línea para que se vea bien en
// Outlook de escritorio (no soporta flexbox/grid).
import { fmtMoney } from "@/lib/formato";
import { formatearValorBI, formatearCeldaBI } from "@/lib/bi/formato-valor";
import type { VistaDashboardReporte, WidgetReporte } from "@/lib/reportes/vista-dashboard-reporte";
import { KABAT_LOGO_DATA_URI } from "@/components/dashboard/kabat-logo-base64";
import type { EstatusFlota, EstatusFlotaReporte, FilaProyectoReporte } from "@/lib/reportes/estatus-flota";
import { ORDEN_SECCIONES_DEFAULT, type SeccionReporteId } from "@/lib/reportes/estatus-flota-secciones";
import { fmtMxn, fmtMxnCompacto } from "@/components/reportes/en-linea/reglas-reporte";
import { armarInformeDireccion } from "@/lib/reportes/informe-direccion";
import type { TendenciaReporte } from "@/lib/reportes/reporte-generado";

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

/**
 * Liga a un lugar del reporte en línea: `bloque` es la pestaña (#general o
 * #proyecto-N) y `ver` la tarjeta cuyo detalle abre la página al cargar (ver
 * BloqueReporte). Sin liga (no se guardó la foto), no hay a dónde llevar.
 */
type Destino = { ver?: string; bloque?: string };
function ligaA(liga: string | null, d: Destino = {}): string | null {
  if (!liga) return null;
  return `${liga}${d.ver ? `?ver=${d.ver}` : ""}${d.bloque ? `#${d.bloque}` : ""}`;
}

function vinculo(href: string | null, contenido: string, estilo = "color:inherit;"): string {
  return href ? `<a href="${esc(href)}" style="${estilo} text-decoration:none;">${contenido}</a>` : contenido;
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

function tarjeta(titulo: string, contenidoHtml: string, href: string | null = null): string {
  const cuerpo = `
    <div style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; padding:14px; min-height:88px;">
      <div style="font-size:11px; font-weight:bold; color:${SLATE}; letter-spacing:0.6px; margin-bottom:8px;">${esc(titulo.toUpperCase())}</div>
      ${contenidoHtml}
      ${href ? `<div style="font-size:11px; font-weight:600; color:${BLUE}; margin-top:8px;">Ver detalle &rarr;</div>` : ""}
    </div>`;
  return vinculo(href, cuerpo, `display:block; color:${NAVY};`);
}

function kpi(valor: string, caption?: string, color?: string | null): string {
  return `
    <div style="font-size:22px; font-weight:bold; color:${color ?? NAVY};">${valor}</div>
    ${caption ? `<div style="font-size:11px; color:${SLATE}; margin-top:4px;">${esc(caption)}</div>` : ""}`;
}

function seccionTitulo(texto: string, href: string | null = null): string {
  const liga = href ? ` <a href="${esc(href)}" style="font-weight:600; color:${BLUE}; text-decoration:none; letter-spacing:0;">&middot; Ver en el reporte &rarr;</a>` : "";
  return `<div style="font-size:11px; font-weight:bold; color:${NAVY}; letter-spacing:0.5px; margin-bottom:8px;">${esc(texto)}${liga}</div>`;
}

const pctTexto = (v: number | null) => (v === null ? "—" : `${Math.round(v * 10) / 10}%`);
const n = (v: number) => v.toLocaleString("es-MX");
// Mismos montos que las tarjetas de la página: sin centavos, y en millones arriba de 1 M.
const mxn = (v: number) => (Math.abs(v) >= 1e6 ? fmtMxnCompacto(v) : fmtMxn(v));

/** Las tarjetas de la página, en el mismo orden y según las mismas secciones; cada una abre su detalle en línea. */
function tarjetasKpi(d: EstatusFlota, secciones: SeccionReporteId[], liga: string | null): string {
  const vis = new Set(secciones);
  const c = d.cuadre;
  const a = (ver: string) => ligaA(liga, { ver, bloque: "general" });
  const pctAnual = d.presupuestoAnual > 0 ? (d.gastoAcumuladoAnio / d.presupuestoAnual) * 100 : null;
  const t: string[] = [];
  if (vis.has("disponibilidad")) {
    const pctDisp = c.activas > 0 ? pctTexto((c.disponiblesAlCorte / c.activas) * 100) : null;
    t.push(tarjeta("Unidades disponibles", kpi(`${n(c.disponiblesAlCorte)} / ${n(c.activas)}`, `${pctDisp ? `${pctDisp} de disponibilidad · ` : ""}${n(c.noDisponiblesAlCorte)} fuera de servicio`), a("disponibles")));
    t.push(tarjeta("SLA del periodo", kpi(pctTexto(d.slaPromedio), "Disponibilidad promedio"), a("sla")));
  }
  const asignado = d.presupuestoMes.asignado;
  if (vis.has("tablaProyectos"))
    t.push(tarjeta("Gasto del mes", kpi(esc(mxn(d.gastoTotalMes)), asignado > 0 ? `${pctTexto((d.gastoTotalMes / asignado) * 100)} del presupuesto mensual de ${fmtMxnCompacto(asignado)}` : "Sin presupuesto mensual capturado"), a("gasto")));
  if (vis.has("presupuestoPartidas"))
    t.push(tarjeta("Presupuesto anual ejercido", kpi(pctAnual === null ? "Sin presupuesto" : pctTexto(pctAnual), `${fmtMxnCompacto(d.gastoAcumuladoAnio)} de ${fmtMxnCompacto(d.presupuestoAnual)}`, pctAnual === null ? null : pctAnual > 100 ? RED : GREEN), a("presupuesto")));
  if (vis.has("ocSinPagar")) t.push(tarjeta("OC sin pagar", kpi(n(d.ocSinPagar.total), mxn(d.ocSinPagar.monto)), a("oc")));
  if (vis.has("checklistsPendientes")) {
    t.push(tarjeta("Checklist diario", kpi(pctTexto(d.checklistDiario.pct), `${n(d.checklistDiario.diasConDiario)} de ${n(d.checklistDiario.diasConCambio)} días con cambio de operador`), a("diario")));
    t.push(tarjeta("Checklist semanal", kpi(pctTexto(d.checklistSemanal.pct), `${n(d.checklistSemanal.conSemanal)} de ${n(d.checklistSemanal.disponibles)} unidades disponibles`), a("semanal")));
  }
  if (vis.has("siniestros")) t.push(tarjeta("Siniestros en el año", kpi(n(d.siniestrosAcumuladoAnio), `${n(d.siniestrosPeriodo)} en el periodo`), a("siniestros")));
  if (vis.has("gpsSinMovimiento")) t.push(tarjeta("Sin movimiento GPS", kpi(n(c.gpsSinMovimiento + c.gpsSinReporte), `${n(c.gpsSinMovimiento)} sin movimiento · ${n(c.gpsSinReporte)} sin reporte`), a("gps")));
  // De 4 en 4 (en 680 px caben sin apretar las cifras), o de 3 en 3 si con 4 quedaría una sola en la última fila.
  const porFila = t.length % 4 === 1 && t.length % 3 !== 1 ? 3 : 4;
  return Array.from({ length: Math.ceil(t.length / porFila) }, (_, i) => filaTarjetas(t.slice(i * porFila, i * porFila + porFila))).join("");
}

/** Viñetas del resumen breve; sin el bloque general, cada proyecto lleva su nombre arriba de las suyas. */
/** Resumen con el formato de dirección (ver informe-direccion.ts): indicadores, hallazgos y acciones de cada bloque. */
function resumenBreve(bloques: EstatusFlota[], conNombre: boolean, liga: string | null, bloqueDe: (b: EstatusFlota) => string, tendencia: TendenciaReporte): string {
  const conTexto = bloques;
  if (conTexto.length === 0) return "";
  const vineta = (t: string) => `<tr><td width="16" valign="top" style="font-size:13px; line-height:20px; color:${BLUE};">•</td><td valign="top" style="font-size:13px; line-height:20px; color:${NAVY}; padding-bottom:4px;">${esc(t)}</td></tr>`;
  const vinetas = (b: EstatusFlota) => {
    const inf = armarInformeDireccion(b, tendencia[conNombre ? b.proyectoLabel : "general"] ?? []);
    const grupo = (titulo: string, lineas: string[]) =>
      lineas.length === 0 ? "" : `<div style="font-size:10px; font-weight:bold; color:${SLATE}; letter-spacing:0.6px; margin:10px 0 4px 0;">${titulo}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${lineas.map(vineta).join("")}</table>`;
    return `
      ${conNombre ? `<div style="font-size:12px; font-weight:bold; color:${NAVY}; margin:8px 0 4px 0;">${vinculo(ligaA(liga, { bloque: bloqueDe(b) }), esc(b.proyectoLabel))}</div>` : ""}
      ${grupo("INDICADORES PRINCIPALES", inf.indicadores)}${grupo("PRINCIPALES HALLAZGOS", inf.hallazgos)}${grupo("ACCIONES PRIORITARIAS", inf.acciones)}`;
  };
  return `
    <div style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; padding:14px 18px; margin-bottom:16px;">
      ${seccionTitulo("RESUMEN PARA DIRECCIÓN", ligaA(liga, { bloque: conNombre ? undefined : "general" }))}
      ${conTexto.map(vinetas).join("")}
    </div>`;
}

/** % ejercido del presupuesto anual: rojo SOLO si se excede lo presupuestado (> 100 %), verde si no. */
function celdaPresupuesto(pct: number | null): string {
  if (pct === null) return `<span style="color:${SLATE};">Sin presupuesto</span>`;
  return `<span style="font-weight:bold; color:${pct > 100 ? RED : GREEN};">${Math.round(pct * 10) / 10}%</span>`;
}

function tablaProyectos(filas: FilaProyectoReporte[], liga: string | null, bloqueDeProyecto: (proyecto: string) => string | undefined, gastoMes: (proyecto: string) => number | null): string {
  if (filas.length === 0) return "";
  const th = (texto: string, align = "right") =>
    `<td align="${align}" style="padding:6px 10px; font-size:9px; font-weight:bold; color:${SLATE}; border-bottom:1px solid ${BORDER};">${texto}</td>`;
  const td = (contenido: string, align = "right", href: string | null = null) => `<td align="${align}" style="padding:6px 10px; color:${NAVY}; border-bottom:1px solid ${BORDER};">${vinculo(href, contenido, `color:${NAVY};`)}</td>`;
  return `
    <div style="margin-bottom:16px;">
      ${seccionTitulo("POR PROYECTO", ligaA(liga, { ver: "gasto", bloque: "general" }))}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff; border:1px solid ${BORDER}; border-radius:8px; border-collapse:collapse; font-size:12px;">
        <tr style="background:${SURFACE};">${th("PROYECTO", "left")}${th("UNIDADES DISP./TOTAL")}${th("SLA")}${th("GASTO DEL MES")}${th("EJERCIDO ANUAL VS. PRESUPUESTO")}</tr>
        ${filas
          .map(
            (f) => {
              // Cada celda abre en la pestaña del proyecto el detalle de su cifra.
              const bloque = bloqueDeProyecto(f.proyecto);
              const a = (ver?: string) => ligaA(liga, { ver, bloque });
              return `<tr>${td(`<span style="font-weight:600;">${esc(f.proyecto)}</span>`, "left", a())}${td(`${f.disponiblesAlCorte}/${f.totalUnidades}`, "right", a("disponibles"))}${td(f.slaPromedio !== null ? `${f.slaPromedio}%` : "—", "right", a("sla"))}${td(gastoMes(f.proyecto) === null ? "—" : esc(fmtMoney(gastoMes(f.proyecto) ?? 0)), "right", a("gasto"))}${td(celdaPresupuesto(f.pctPresupuestoAnual), "right", a("presupuesto"))}</tr>`;
            }
          )
          .join("")}
      </table>
    </div>`;
}

/** Botón a la foto en línea (mismo botón que los demás correos, src/lib/email.ts); sin liga, un aviso. */
function bloqueLiga(liga: string | null): string {
  if (!liga) {
    return `
    <div style="background:#fff7ed; border:1px solid #fed7aa; border-radius:8px; padding:12px 16px; margin-bottom:16px; font-size:12px; color:#9a3412;">
      Esta vez no se pudo generar la liga al reporte completo. Puedes consultarlo en Orión: Dashboards → Generar reporte.
    </div>`;
  }
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:20px;">
      <tr>
        <td align="center">
          <table role="presentation" cellpadding="0" cellspacing="0">
            <tr>
              <td style="border-radius:8px; background:${BLUE};">
                <a href="${esc(liga)}" style="display:inline-block; padding:12px 28px; font-size:14px; font-weight:600; color:#ffffff; text-decoration:none;">Ver reporte completo</a>
              </td>
            </tr>
          </table>
          <div style="font-size:11px; color:${SLATE}; margin-top:10px; line-height:16px;">
            Incluye los históricos y el agente de IA, y no requiere iniciar sesión.<br />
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
 * Correo de "Estatus de flota" (envío manual y programado): resumen breve y
 * tabla por proyecto — del bloque general, o de los proyectos elegidos si no
 * se incluye el general —, el botón a la foto en línea (`liga`; null = no se
 * pudo guardar) y las vistas de dashboard elegidas. `secciones` (visibles, en
 * orden) decide si van el resumen y la tabla; el resto vive en la página.
 */
export function generarEstatusFlotaHtml(
  datos: EstatusFlotaReporte,
  liga: string | null,
  secciones: SeccionReporteId[] = ORDEN_SECCIONES_DEFAULT,
  incluirGeneral = true,
  vistasDashboard: VistaDashboardReporte[] = [],
  tendencia: TendenciaReporte = {}
): string {
  const bloques = incluirGeneral ? [datos.general] : datos.porProyecto;
  // Mismas pestañas que arma la página (tablero-reporte.tsx): #proyecto-N en el orden de porProyecto.
  const bloqueDeProyecto = (proyecto: string) => {
    const i = datos.porProyecto.findIndex((p) => p.proyectoLabel === proyecto);
    return i >= 0 ? `proyecto-${i + 1}` : incluirGeneral ? "general" : undefined;
  };
  // Gasto del mes por proyecto desde su propio bloque; «Sin proyecto» es lo que resta del total del mes (mismo criterio que la página).
  const asignadoMes = datos.porProyecto.reduce((t, p) => t + p.gastoTotalMes, 0);
  const gastoMesDe = (proyecto: string) =>
    datos.porProyecto.find((p) => p.proyectoLabel === proyecto)?.gastoTotalMes ?? (incluirGeneral && proyecto === "Sin proyecto" ? Math.max(0, datos.general.gastoTotalMes - asignadoMes) : null);
  const seccionesCorreo: Partial<Record<SeccionReporteId, () => string>> = {
    resumenBreve: () => resumenBreve(bloques, !incluirGeneral, liga, (b) => bloqueDeProyecto(b.proyectoLabel) ?? "", tendencia),
    tablaProyectos: () => tablaProyectos(bloques.flatMap((b) => b.filasProyecto), liga, bloqueDeProyecto, gastoMesDe),
  };
  const cuerpo = [incluirGeneral ? tarjetasKpi(datos.general, secciones, liga) : "", ...secciones.map((id) => seccionesCorreo[id]?.() ?? ""), bloqueLiga(liga), ...vistasDashboard.map(bloqueVistaDashboard)].join("");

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
