"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { History, MessageSquare } from "lucide-react";
import { OrionIcon } from "@/components/brand/orion-icon";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { EmptyState } from "@/components/ui/table";
import { AgenteReporte } from "@/components/reportes/agente-reporte";
import { SERIES_DARK, SERIES_LIGHT } from "@/lib/bi/paleta";
import { fmtFecha, fmtFechaHora } from "@/lib/formato";
import type { EstatusFlotaReporte } from "@/lib/reportes/estatus-flota";
import type { SeccionReporteId } from "@/lib/reportes/estatus-flota-secciones";
import type { ReporteEnLinea, TendenciaReporte } from "@/lib/reportes/reporte-generado";
import { BloqueReporte } from "./bloque-reporte";
import { DescargarPdfReporte } from "./descargar-pdf";
import { Pill, ProveedorTablero } from "./graficas";

/**
 * Página pública del reporte (/r/[token]) como tablero, al estilo de Orión BI:
 * encabezado fijo con pestañas (General y cada proyecto, según el hash de la
 * URL), el reporte a todo lo ancho y el chat con el agente en un botón
 * flotante «Pregúntale a Orión» abajo a la derecha (pantalla completa en celular).
 */

const suscribirHash = (avisar: () => void) => {
  window.addEventListener("hashchange", avisar);
  return () => window.removeEventListener("hashchange", avisar);
};
const leerHash = () => window.location.hash.slice(1);

type Props = {
  token: string;
  nombre: string;
  desde: Date;
  hasta: Date;
  creadoEn: Date;
  recalculado: boolean;
  historial: ReporteEnLinea["historial"];
  datos: EstatusFlotaReporte;
  secciones: SeccionReporteId[];
  incluirGeneral: boolean;
  tendencia: TendenciaReporte;
  nombreArchivo: string;
};

export function TableroReporte({ token, nombre, desde, hasta, creadoEn, recalculado, historial, datos, secciones, incluirGeneral, tendencia, nombreArchivo }: Props) {
  const bloques = [
    ...(incluirGeneral ? [{ id: "general", etiqueta: "General", datos: datos.general }] : []),
    ...datos.porProyecto.map((d, i) => ({ id: `proyecto-${i + 1}`, etiqueta: d.proyectoLabel, datos: d })),
  ];
  const bloquePorProyecto = Object.fromEntries(datos.porProyecto.map((d, i) => [d.proyectoLabel, `proyecto-${i + 1}`]));
  const datosProyecto = Object.fromEntries(datos.porProyecto.map((d) => [d.proyectoLabel, d]));
  const hash = useSyncExternalStore(suscribirHash, leerHash, () => "");
  const activo = bloques.find((b) => b.id === hash) ?? bloques[0];
  const [chatAbierto, setChatAbierto] = useState(false);
  const raizRef = useRef<HTMLDivElement>(null);
  const encabezadoRef = useRef<HTMLElement>(null);
  const botonChatRef = useRef<HTMLButtonElement>(null);

  // El panel del chat no debe subir más allá del encabezado, que cambia de alto con las pestañas y el ancho.
  useEffect(() => {
    const raiz = raizRef.current;
    const encabezado = encabezadoRef.current;
    if (!raiz || !encabezado) return;
    const ro = new ResizeObserver(() => raiz.style.setProperty("--rl-hdr", `${encabezado.offsetHeight}px`));
    ro.observe(encabezado);
    return () => ro.disconnect();
  }, []);

  // Ligas del correo: ?ver=<tarjeta> abre su detalle al cargar. Espera a que la pestaña del hash esté montada
  // (al hidratar se pinta primero sin hash) y quita ?ver para no reabrirlo al cambiar de pestaña.
  useEffect(() => {
    const url = new URL(window.location.href);
    const ver = url.searchParams.get("ver");
    if (!ver || url.hash.slice(1) !== hash) return;
    url.searchParams.delete("ver");
    window.history.replaceState(null, "", url);
    document.querySelector<HTMLButtonElement>(`button[data-kpi="${window.CSS.escape(ver)}"]`)?.click();
  }, [hash]);

  // Escape cierra el chat y el foco regresa al botón flotante.
  useEffect(() => {
    if (!chatAbierto) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setChatAbierto(false);
      botonChatRef.current?.focus();
    };
    document.addEventListener("keydown", alTeclear);
    return () => document.removeEventListener("keydown", alTeclear);
  }, [chatAbierto]);

  return (
    <div ref={raizRef} className="rl-root">
      <style>{CSS}</style>
      <ProveedorTablero>
        <header ref={encabezadoRef} className="rl-hdr">
          <div className="rl-hdr-in">
            <OrionIcon size={30} />
            <span className="rl-sep" aria-hidden />
            <div className="rl-hdr-t">
              <h1>{nombre}</h1>
              <p>Estatus de flota · Orión · Grupo Kabat</p>
            </div>
            <div className="rl-hdr-a">
              {historial.length > 1 && (
                <details className="rl-hist">
                  <summary className="rl-btn" aria-label={`Históricos (${historial.length})`}>
                    <History size={14} aria-hidden />
                    <span className="rl-txt">Históricos ({historial.length})</span>
                  </summary>
                  <nav aria-label="Históricos del reporte">
                    <ul>
                      {historial.map((h) => {
                        const actual = h.token === token;
                        return (
                          <li key={h.token}>
                            {/* Navegación completa (no <Link>): cada foto es otra página, y así el agente y el PDF arrancan limpios. */}
                            <a href={`/r/${h.token}`} aria-current={actual ? "page" : undefined}>
                              <span>
                                {fmtFecha(h.desde)} – {fmtFecha(h.hasta)}
                              </span>
                              {(actual || h.recalculado) && <small>{actual ? "Actual" : "Recalculado"}</small>}
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                  </nav>
                </details>
              )}
              <DescargarPdfReporte datos={datos} ordenSecciones={secciones} incluirGeneral={incluirGeneral} nombreArchivo={nombreArchivo} />
              <ThemeToggle />
            </div>
          </div>
          {bloques.length > 1 && (
            <nav className="rl-tabs" aria-label="Bloques del reporte">
              {bloques.map((b) => (
                <a key={b.id} href={`#${b.id}`} aria-current={b.id === activo.id ? "page" : undefined} onClick={() => window.scrollTo({ top: 0 })}>
                  {b.etiqueta}
                </a>
              ))}
            </nav>
          )}
        </header>

        <div className="rl-app">
          <main className="rl-main">
            {activo ? (
              <>
                <div className="rl-blk-hd">
                  <h2>
                    {activo.etiqueta}
                    {activo.id === "general" && <span> · todos los proyectos del alcance</span>}
                  </h2>
                  <p>
                    Del {fmtFecha(desde)} al {fmtFecha(hasta)} · Generado el {fmtFechaHora(creadoEn)}
                  </p>
                  {recalculado && (
                    <p>
                      <Pill tono="info">Recalculado</Pill>
                      Reconstruido con las reglas vigentes; puede diferir del correo que se envió en su momento.
                    </p>
                  )}
                </div>
                {/* key: cada bloque arranca con sus filtros, páginas y orden limpios. */}
                <BloqueReporte key={activo.id} datos={activo.datos} secciones={secciones} tendencia={tendencia[activo.id === "general" ? "general" : activo.etiqueta] ?? []} token={token} bloquePorProyecto={bloquePorProyecto} datosProyecto={datosProyecto} />
              </>
            ) : (
              <EmptyState>Este reporte no incluye el resumen general ni proyectos.</EmptyState>
            )}
            <footer className="rl-pie">Orión · Control Vehicular — Grupo Kabat</footer>
          </main>
          <AgenteReporte
            token={token}
            bloque={activo && activo.id !== "general" ? activo.etiqueta : null}
            abierto={chatAbierto}
            onCerrar={() => {
              setChatAbierto(false);
              botonChatRef.current?.focus();
            }}
          />
        </div>
        <button ref={botonChatRef} type="button" className="rl-fab" aria-expanded={chatAbierto} onClick={() => setChatAbierto(true)}>
          <MessageSquare size={18} aria-hidden />
          Pregúntale a Orión
        </button>
      </ProveedorTablero>
    </div>
  );
}

// Colores de serie de la paleta validada de BI (src/lib/bi/paleta.ts), en el mismo orden fijo.
const series = (colores: string[]) => colores.slice(0, 5).map((c, i) => `--s${i + 1}:${c}`).join(";");

// Global y en :root porque la ventana de detalle (Modal) se pinta fuera de la página, en <body>.
// Contraste AA también en tema claro: los tokens de estado, el azul de enlace y el gris secundario no llegan a 4.5:1 como texto chico sobre fondo claro.
const CSS = `
:root{${series(SERIES_DARK)};--rl-gris:#64748b;--rl-acento-suave:rgba(43,127,255,.18);--rep-ok:var(--color-status-cerrado);--rep-excedido:var(--color-status-escena);--rep-alerta:var(--color-status-revision);--rep-enlace:var(--color-primary)}
:root[data-theme="light"]{${series(SERIES_LIGHT)};--rl-gris:#8592a6;--rl-acento-suave:rgba(43,127,255,.14);--rep-ok:#047857;--rep-excedido:#be123c;--rep-alerta:#b45309;--rep-enlace:#2563eb;--sidebar-text:#475569}
.rl-root{min-height:100vh;background:var(--color-bg);color:var(--field-text);font-family:var(--font-ui);font-size:var(--text-base)}
.rl-hdr{position:sticky;top:0;z-index:30;background:var(--header-bg);border-bottom:1px solid var(--header-border)}
.rl-hdr-in{max-width:1640px;margin:0 auto;padding:10px 20px;display:flex;align-items:center;gap:12px}
.rl-sep{flex:none;width:1px;height:28px;background:var(--field-border)}
.rl-hdr-t{min-width:0}
.rl-hdr-t h1{font-family:var(--font);font-size:var(--text-lg);font-weight:700;color:var(--sidebar-text-active);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rl-hdr-t p{font-size:var(--text-sm);color:var(--sidebar-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rl-hdr-a{margin-left:auto;flex:none;display:flex;align-items:center;gap:8px}
.rl-btn{display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 12px;border-radius:8px;border:1px solid var(--field-border);background:var(--panel-bg);color:var(--sidebar-text-active);font-size:var(--text-sm);font-weight:600;white-space:nowrap;cursor:pointer;list-style:none}
.rl-btn::-webkit-details-marker{display:none}
.rl-btn:hover{border-color:color-mix(in srgb,var(--color-primary) 55%,transparent)}
.rl-btn:disabled{opacity:.5;cursor:default}
.rl-btn-sm{height:28px;padding:0 8px;font-size:var(--text-xs)}
.rl-btn-primario{background:#2563eb;border-color:transparent;color:#fff}
.rl-btn-primario:hover{background:#1d4ed8;border-color:transparent}
.rl-hist{position:relative}
.rl-hist nav{position:absolute;right:0;top:calc(100% + 6px);z-index:40;width:300px;max-width:calc(100vw - 24px);max-height:360px;overflow-y:auto;padding:4px 0;background:var(--panel-bg);border:1px solid var(--field-border);border-radius:12px;box-shadow:var(--shadow-panel)}
.rl-hist a{display:flex;justify-content:space-between;gap:8px;padding:8px 12px;font-size:var(--text-sm);color:var(--field-text);text-decoration:none}
.rl-hist a:hover{background:var(--row-hover)}
.rl-hist a[aria-current]{font-weight:700;background:var(--sidebar-item-active)}
.rl-hist small{font-size:var(--text-xs);color:var(--sidebar-text)}
.rl-tabs{max-width:1640px;margin:0 auto;padding:0 20px;display:flex;gap:2px;overflow-x:auto;scrollbar-width:none}
.rl-tabs a{padding:8px 12px 10px;border-bottom:2px solid transparent;font-size:var(--text-md);font-weight:600;color:var(--sidebar-text);white-space:nowrap;text-decoration:none}
.rl-tabs a:hover{color:var(--sidebar-text-active)}
.rl-tabs a[aria-current]{color:var(--sidebar-text-active);border-bottom-color:var(--color-primary)}
.rl-app{max-width:1640px;margin:0 auto;padding:20px 20px 88px;display:grid;grid-template-columns:minmax(0,1fr);gap:20px;align-items:start}
.rl-main{container:rlmain/inline-size;min-width:0;display:flex;flex-direction:column;gap:16px}
.rl-blk-hd h2{font-family:var(--font);font-size:var(--text-2xl);font-weight:700;color:var(--sidebar-text-active)}
.rl-blk-hd h2 span{font-size:var(--text-md);font-weight:400;color:var(--sidebar-text)}
.rl-blk-hd p{margin-top:4px;display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:var(--text-sm);color:var(--sidebar-text)}
.rl-pie{padding:4px 0;font-size:var(--text-sm);color:var(--sidebar-text)}

.rl-kpis{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px}
.rl-kpi-p{display:grid;gap:4px;margin-top:2px;padding-top:10px;border-top:1px solid var(--field-border)}
.rl-kpi-pc{font-size:var(--text-xs);font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--sidebar-text)}
.rl-kpi-pf{display:grid;grid-template-columns:minmax(0,1fr) 56px minmax(44px,auto);align-items:center;gap:8px;font-size:var(--text-sm);color:var(--field-text)}
.rl-kpi-pb .rl-medidor,.rl-kpi-pb .rl-seg{height:6px!important}
.rl-kpi-pf b{font-weight:600;font-variant-numeric:tabular-nums;text-align:right;color:var(--sidebar-text-active)}
.rl-kpi{min-width:0;display:flex;flex-direction:column;gap:8px;padding:14px 16px;border-radius:12px;border:1px solid var(--field-border);background:var(--panel-bg);color:inherit;text-align:left}
button.rl-kpi{cursor:pointer;transition:border-color .15s,background-color .15s}
button.rl-kpi:hover{border-color:color-mix(in srgb,var(--color-primary) 60%,transparent);background:color-mix(in srgb,var(--color-primary) 6%,var(--panel-bg))}
.rl-kpi-l{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:var(--text-sm);font-weight:500;color:var(--sidebar-text)}
.rl-kpi-v{font-family:var(--font);font-size:26px;font-weight:700;line-height:1.15;letter-spacing:-.01em;color:var(--sidebar-text-active)}
.rl-kpi-s{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:var(--text-sm);color:var(--sidebar-text)}
.rl-delta{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:var(--text-xs);color:var(--sidebar-text)}

.rl-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-flow:row dense;gap:16px}
.rl-panel{min-width:0;display:flex;flex-direction:column;gap:14px;padding:16px;border-radius:12px;border:1px solid var(--field-border);background:var(--panel-bg)}
.rl-ancho{grid-column:1/-1}
.rl-panel-hd{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:8px 12px}
.rl-panel-hd h2{font-family:var(--font);font-size:15px;font-weight:600;color:var(--sidebar-text-active)}
.rl-sub{margin-top:2px;max-width:72ch;font-size:var(--text-sm);color:var(--sidebar-text)}
.rl-h3{margin-bottom:8px;font-size:var(--text-sm);font-weight:600;color:var(--sidebar-text-active)}
.rl-vacio{padding:4px 0;font-size:var(--text-base);font-style:italic;color:var(--sidebar-text)}
.rl-tenue{color:var(--sidebar-text)}
.rl-nowrap{white-space:nowrap}
.rl-nota{font-size:var(--text-sm);color:var(--sidebar-text)}
.rl-notas{padding-left:18px;list-style:disc;display:flex;flex-direction:column;gap:4px;font-size:var(--text-sm);color:var(--sidebar-text)}
.rl-eco{font-weight:600;color:var(--sidebar-text-active);white-space:nowrap}
.rl-enlace{font-weight:600;color:var(--rep-enlace);text-decoration:none}
.rl-enlace:hover{text-decoration:underline}
.rl-link{align-self:flex-start;display:inline-flex;align-items:center;gap:2px;font-size:var(--text-base);font-weight:600;color:var(--rep-enlace);cursor:pointer}
.rl-link:hover{text-decoration:underline}
.rl-insight{background:linear-gradient(135deg,color-mix(in srgb,var(--color-primary) 16%,var(--panel-bg)),var(--panel-bg) 65%);border-color:color-mix(in srgb,var(--color-primary) 35%,var(--field-border))}
.rl-insight-t{display:flex;align-items:flex-start;gap:10px}
.rl-insight-ico{flex:none;display:grid;place-items:center;width:32px;height:32px;border-radius:10px;background:var(--color-primary);color:#fff}
.rl-insight-l{display:grid;gap:8px;font-size:var(--text-md);line-height:1.5;color:var(--field-text)}
.rl-insight-l li{position:relative;padding-left:16px}
.rl-insight-l li::before{content:"";position:absolute;left:2px;top:.6em;width:6px;height:6px;border-radius:999px;background:var(--color-primary)}
.rl-tendencia{height:240px}
.rl-tendencia svg{display:block;overflow:visible}
.rl-eje-l{stroke:var(--field-border)}
.rl-eje-t{font-size:11px;fill:var(--sidebar-text);font-variant-numeric:tabular-nums}
.rl-eje-actual{font-weight:700;fill:var(--sidebar-text-active)}
.rl-col:hover>rect{fill:var(--row-hover)}
.rl-col:hover>path{filter:brightness(1.15)}
.rl-detalles summary{cursor:pointer;font-size:var(--text-sm);font-weight:600;color:var(--rep-enlace)}
.rl-detalles[open] summary{margin-bottom:8px}

.rl-tabla-wrap{position:relative;overflow-x:auto;border-radius:8px}
.rl-tabla{width:100%;border-collapse:collapse;font-size:var(--text-base);color:var(--field-text)}
.rl-tabla th{padding:8px 10px;border-bottom:1px solid var(--field-border);text-align:left;white-space:nowrap;font-size:var(--text-xs);font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--sidebar-text)}
.rl-tabla td{padding:9px 10px;border-bottom:1px solid var(--field-border);vertical-align:top}
.rl-tabla .num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.rl-tabla tbody tr:hover td{background:var(--row-hover)}
.rl-tabla tfoot td{font-weight:700;border-top:2px solid var(--field-border);border-bottom:0}
.rl-fila-enlace{cursor:pointer}
.rl-celda{display:inline-flex;flex-direction:column;align-items:flex-end;gap:5px;min-width:130px}
.rl-celda .rl-seg,.rl-celda .rl-medidor{width:100%}
.rl-th-btn{font:inherit;letter-spacing:inherit;text-transform:inherit;color:inherit;white-space:nowrap;cursor:pointer}
.rl-th-btn:hover{color:var(--sidebar-text-active)}
.rl-tabla-blk{min-width:0;display:flex;flex-direction:column;gap:10px}
.rl-filtros{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
.rl-segctl{display:inline-flex;flex-wrap:wrap;gap:2px;padding:3px;border-radius:9px;background:var(--chip)}
.rl-segctl button{padding:5px 10px;border-radius:7px;font-size:var(--text-sm);font-weight:500;color:var(--sidebar-text);white-space:nowrap;cursor:pointer}
.rl-segctl button:hover{color:var(--sidebar-text-active)}
.rl-segctl button[aria-pressed=true]{background:var(--field-bg);color:var(--sidebar-text-active);font-weight:600;box-shadow:var(--shadow-sm),inset 0 0 0 1px color-mix(in srgb,var(--color-primary) 45%,transparent)}
.rl-buscar{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 10px;border-radius:8px;border:1px solid var(--field-border);background:var(--field-bg);color:var(--sidebar-text)}
.rl-buscar:focus-within{border-color:var(--color-primary)}
.rl-buscar input{width:190px;max-width:50vw;border:0;outline:0;background:transparent;font-size:var(--text-base);color:var(--field-text)}
.rl-pag{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;font-size:var(--text-sm);color:var(--sidebar-text)}
.rl-pag-b{display:inline-flex;align-items:center;gap:8px}
.rl-ico{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:8px;border:1px solid var(--field-border);color:var(--sidebar-text-active);cursor:pointer}
.rl-ico:hover{background:var(--row-hover)}
.rl-ico:disabled{opacity:.4;cursor:default;background:none}

.rl-seg{display:flex;gap:2px;width:100%}
.rl-seg>span{position:relative;min-width:3px;transition:filter .15s}
.rl-seg>span:first-child{border-top-left-radius:4px;border-bottom-left-radius:4px}
.rl-seg>span:last-child{border-top-right-radius:4px;border-bottom-right-radius:4px}
.rl-seg>span::after{content:"";position:absolute;inset:-6px 0}
.rl-seg>span:hover{filter:brightness(1.2)}
.rl-medidor{display:block;width:100%;border-radius:999px;overflow:hidden}
.rl-medidor>span{display:block;height:100%;border-radius:999px}
.rl-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:var(--text-xs);font-weight:600;line-height:1.5;white-space:nowrap}
.rl-pill-ok{color:var(--rep-ok);background:var(--status-cerrado-bg)}
.rl-pill-excedido{color:var(--rep-excedido);background:var(--status-escena-bg)}
.rl-pill-alerta{color:var(--rep-alerta);background:var(--status-revision-bg)}
.rl-pill-info{color:var(--rep-enlace);background:var(--status-asignado-bg)}
.rl-pill-neutro{color:var(--sidebar-text-active);background:var(--chip)}
.rl-dot{display:inline-block;width:8px;height:8px;border-radius:999px;vertical-align:middle}
.rl-tip{position:fixed;z-index:60;pointer-events:none;min-width:160px;max-width:260px;padding:8px 10px;border-radius:8px;border:1px solid var(--field-border);background:var(--field-bg);box-shadow:var(--shadow-lg);font-size:var(--text-sm);color:var(--field-text)}
.rl-tip-t{margin-bottom:4px;font-weight:600;color:var(--sidebar-text-active)}
.rl-tip-r{display:flex;justify-content:space-between;gap:12px}
.rl-tip-r span{display:inline-flex;align-items:center;gap:6px;color:var(--sidebar-text)}
.rl-tip-r i{display:inline-block;width:12px;height:3px;border-radius:2px}
.rl-tip-r b{font-variant-numeric:tabular-nums;color:var(--sidebar-text-active)}

.rl-informe{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px 24px}
.rl-informe h3{margin-bottom:6px;font-size:var(--text-xs);font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--sidebar-text)}
.rl-hbars{display:grid;gap:4px}
.rl-hbar{display:grid;grid-template-columns:minmax(90px,36%) minmax(0,1fr) auto;align-items:center;gap:10px;width:100%;padding:5px 6px;border-radius:6px;font-size:var(--text-base);color:var(--field-text);text-align:left}
button.rl-hbar{cursor:pointer}
button.rl-hbar:hover{background:var(--row-hover)}
.rl-hbar-n{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rl-hbar-t{height:8px;border-radius:4px;background:var(--chip);overflow:hidden}
.rl-hbar-f{display:block;height:100%;border-radius:4px;background:var(--rl-gris)}
.rl-hbar-n .rl-hbar-flecha{display:inline;vertical-align:-2px;margin-right:4px;color:var(--sidebar-text);transition:transform .15s}
.rl-hbar[aria-expanded=true]{background:var(--sidebar-item-active)}
.rl-hbar[aria-expanded=true] .rl-hbar-flecha{transform:rotate(90deg)}
.rl-hbar-det{display:flex;flex-direction:column;align-items:flex-start;gap:10px;margin:4px 0 10px 12px;padding:4px 0 4px 12px;border-left:2px solid var(--color-primary)}
.rl-hbar-det>.rl-pila{align-self:stretch}
.rl-hbar-v{font-weight:600;font-variant-numeric:tabular-nums;color:var(--sidebar-text-active)}
.rl-ecuacion{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 12px;font-size:var(--text-md);color:var(--field-text)}
.rl-ecuacion>span{display:inline-flex;align-items:baseline;gap:6px}
.rl-ecuacion i{display:inline-block;width:9px;height:9px;border-radius:2px}
.rl-ecuacion b{font-family:var(--font);font-size:var(--text-lg);color:var(--sidebar-text-active)}
.rl-ley{display:grid;gap:6px}
.rl-ley li{display:grid;grid-template-columns:10px minmax(0,1fr) auto 52px;align-items:center;gap:8px;font-size:var(--text-base)}
.rl-ley i{width:10px;height:10px;border-radius:3px}
.rl-ley b{font-weight:600;text-align:right;font-variant-numeric:tabular-nums;color:var(--sidebar-text-active)}
.rl-ley-p{text-align:right;font-size:var(--text-sm);font-variant-numeric:tabular-nums;color:var(--sidebar-text)}
.rl-ley-c{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:var(--text-sm);color:var(--sidebar-text)}
.rl-ley-c li{display:inline-flex;align-items:center;gap:6px}
.rl-ley-c i{width:9px;height:9px;border-radius:2px}
.rl-total{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding-top:10px;border-top:1px dashed var(--field-border);font-size:var(--text-base)}
.rl-total b{font-family:var(--font);font-size:var(--text-lg);color:var(--sidebar-text-active)}
.rl-metros{display:grid;gap:12px}
.rl-metro{display:grid;gap:6px}
.rl-metro-hd{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 10px;font-size:var(--text-base)}
.rl-metro-v{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px;font-variant-numeric:tabular-nums}
.rl-metro-total{padding-top:12px;border-top:1px solid var(--field-border);font-weight:600}
.rl-mes-c,.rl-mini>div,.rl-oc-g,.rl-medida,.rl-dato,.rl-conteos li{border-radius:10px;background:var(--chip)}
.rl-mes{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px}
.rl-mes-c{display:flex;flex-direction:column;align-items:flex-start;gap:4px;padding:12px;font-size:var(--text-sm)}
.rl-mes-l{color:var(--sidebar-text)}
.rl-mes-v{font-family:var(--font);font-size:var(--text-xl);font-weight:700;color:var(--sidebar-text-active)}
.rl-mini{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}
.rl-mini>div{display:flex;flex-direction:column;gap:2px;padding:10px 12px}
.rl-mini-v{font-family:var(--font);font-size:22px;font-weight:700;color:var(--sidebar-text-active)}
.rl-oc{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.rl-oc-g{display:flex;flex-direction:column;align-items:stretch;gap:2px;padding:10px 12px;border:1px solid transparent;font-size:var(--text-sm);text-align:left}
.rl-oc-total{background:var(--sidebar-item-active)}
.rl-oc-v{font-family:var(--font);font-size:var(--text-lg);font-weight:700;color:var(--sidebar-text-active)}
.rl-oc-sel{cursor:pointer}
.rl-oc-sel:hover{border-color:color-mix(in srgb,var(--color-primary) 45%,transparent)}
.rl-oc-sel[aria-pressed=true]{border-color:var(--color-primary);background:var(--sidebar-item-active)}
.rl-dos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.rl-pila{min-width:0;display:flex;flex-direction:column;gap:14px}
.rl-medida{display:flex;flex-direction:column;gap:6px;padding:12px;font-size:var(--text-sm)}
.rl-conteos{display:grid;gap:8px}
.rl-conteos li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;font-size:var(--text-base)}
.rl-conteos b{font-family:var(--font);font-size:var(--text-lg);color:var(--sidebar-text-active)}
.rl-datos{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
.rl-dato{display:flex;flex-direction:column;gap:8px;padding:12px}
.rl-lista li{display:grid;grid-template-columns:auto minmax(0,1fr);gap:10px;padding:7px 0;border-bottom:1px solid var(--field-border);font-size:var(--text-base)}
.rl-agenda{display:grid;gap:8px}
.rl-agenda li{display:flex;align-items:center;gap:10px;font-size:var(--text-base)}
.rl-fecha-chip{flex:none;display:inline-flex;flex-direction:column;align-items:center;justify-content:center;width:42px;height:42px;border-radius:10px;background:var(--sidebar-item-active);line-height:1.1}
.rl-fecha-chip b{font-size:var(--text-lg);color:var(--sidebar-text-active)}
.rl-fecha-chip span{font-size:var(--text-xs);text-transform:uppercase;color:var(--sidebar-text)}
.rl-barras-proy{display:grid;gap:8px}
.rl-barras-proy li{display:grid;grid-template-columns:minmax(90px,32%) minmax(0,1fr) 40px;align-items:center;gap:10px;font-size:var(--text-base)}
.rl-barras-proy-n{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rl-barras-proy-b{display:block;min-width:4px}
.rl-barras-proy b{text-align:right;font-variant-numeric:tabular-nums;color:var(--sidebar-text-active)}

.rl-fab{position:fixed;right:20px;bottom:20px;z-index:44;display:inline-flex;align-items:center;gap:8px;padding:12px 18px;border-radius:999px;background:#2563eb;color:#fff;font-weight:600;box-shadow:var(--shadow-lg);cursor:pointer}
.rl-fab:hover{background:#1d4ed8}
.rl-fab:focus-visible{outline:2px solid var(--color-primary);outline-offset:3px}
.rl-chat{display:none;position:fixed;right:20px;bottom:20px;z-index:45;width:min(420px,calc(100vw - 40px));height:min(640px,calc(100dvh - var(--rl-hdr,100px) - 40px));flex-direction:column;background:var(--panel-bg);border:1px solid var(--field-border);border-radius:12px;box-shadow:var(--shadow-lg);overflow:hidden}
.rl-chat[data-abierto]{display:flex}
.rl-chat-hd{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid var(--field-border)}
.rl-chat-hd h2{flex:1;display:flex;align-items:center;gap:8px;font-size:var(--text-md);font-weight:600;color:var(--sidebar-text-active)}
.rl-chat-cuerpo{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:12px}
.rl-chat-log{display:flex;flex-direction:column;gap:12px}
.rl-chat-vacio{display:flex;flex-direction:column;gap:12px;font-size:var(--text-base);color:var(--sidebar-text)}
.rl-chips{display:flex;flex-wrap:wrap;gap:6px}
.rl-chips button{padding:7px 10px;border-radius:10px;border:1px solid var(--field-border);background:var(--chip);font-size:var(--text-sm);color:var(--sidebar-text-active);text-align:left;cursor:pointer}
.rl-chips button:hover{border-color:var(--color-primary)}
.rl-msg-u{align-self:flex-end;max-width:85%;padding:8px 12px;border-radius:12px 12px 4px 12px;background:var(--sidebar-item-active);color:var(--sidebar-text-active);white-space:pre-wrap;overflow-wrap:anywhere}
.rl-msg-a{align-self:flex-start;max-width:95%;padding:10px 12px;border-radius:12px 12px 12px 4px;background:var(--chip);color:var(--field-text);line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}
.rl-msg-f{margin-top:6px;font-size:var(--text-xs);color:var(--sidebar-text)}
.rl-pensando{display:flex;align-items:center;gap:8px;font-size:var(--text-sm);color:var(--sidebar-text)}
.rl-chat-error{padding:8px 14px 0;font-size:var(--text-sm);color:var(--rep-excedido)}
.rl-chat-form{display:flex;align-items:flex-end;gap:8px;padding:12px 14px 6px;border-top:1px solid var(--field-border)}
.rl-chat-form textarea{flex:1;min-width:0;min-height:40px;max-height:150px;resize:none;padding:9px 12px;border-radius:10px;border:1px solid var(--field-border);background:var(--field-bg);color:var(--field-text);line-height:1.45}
.rl-chat-form textarea:focus{outline:2px solid var(--color-primary);outline-offset:-1px}
.rl-enviar{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:10px;background:#2563eb;color:#fff;cursor:pointer}
.rl-enviar:disabled{opacity:.5;cursor:default}
.rl-chat-nota{padding:0 14px 10px;font-size:var(--text-xs);color:var(--sidebar-text)}

@container rlmain (max-width:820px){.rl-grid,.rl-dos{grid-template-columns:minmax(0,1fr)}}
.rl-tabla-proy{min-width:860px}
/* En pantalla angosta cada proyecto es una tarjeta: nombre arriba y sus cuatro cifras en dos columnas. */
@container rlmain (max-width:560px){
.rl-tabla-proy{min-width:0}
.rl-tabla-proy thead{display:none}
.rl-tabla-proy tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 14px;padding:12px 4px;border-bottom:1px solid var(--field-border)}
.rl-tabla-proy td,.rl-tabla-proy tfoot td{display:block;padding:0;border:0}
.rl-tabla-proy td:first-child{grid-column:1/-1;font-weight:600}
.rl-tabla-proy .num{text-align:left;white-space:normal}
.rl-tabla-proy .rl-celda{display:flex;align-items:stretch;min-width:0}
.rl-tabla-proy td[data-label]::before{content:attr(data-label);display:block;margin-bottom:4px;font-size:var(--text-xs);font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--sidebar-text)}
.rl-tabla-proy tfoot tr{border-top:2px solid var(--field-border);border-bottom:0}
}
@media (max-width:640px){
.rl-chat[data-abierto]{inset:0;width:auto;height:auto;border:0;border-radius:0}
.rl-fab{right:12px;bottom:12px;padding:11px 16px}
.rl-hdr-in{padding:8px 12px;gap:8px}
.rl-tabs{padding:0 12px}
.rl-app{padding:12px 12px 76px}
.rl-sep,.rl-hdr-t p,.rl-txt{display:none}
.rl-kpis{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.rl-kpi{padding:12px}
.rl-kpi-v{font-size:22px}
.rl-kpi-pf{grid-template-columns:minmax(0,1fr) auto}
.rl-kpi-pb{display:none}
}
`;
