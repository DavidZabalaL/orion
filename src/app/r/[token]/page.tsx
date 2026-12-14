import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { History } from "lucide-react";
import { obtenerReportePorToken } from "@/lib/reportes/reporte-generado";
import { seccionesVisibles } from "@/lib/reportes/estatus-flota-secciones";
import { fmtFecha, fmtFechaHora } from "@/lib/formato";
import { OrionIcon } from "@/components/brand/orion-icon";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/table";
import { AgenteReporte } from "@/components/reportes/agente-reporte";
import { BloqueReporte } from "@/components/reportes/en-linea/bloque-reporte";
import { DescargarPdfReporte } from "@/components/reportes/en-linea/descargar-pdf";

/**
 * Liga pública del reporte de Estatus de flota (sin sesión; la protege el
 * token aleatorio, ver src/lib/reportes/reporte-generado.ts): muestra la foto
 * tal cual se generó, con sus históricos, el PDF y el agente de IA.
 */

// Cada token es privado: nada de prerender ni caché compartida (Next manda Cache-Control: private, no-store).
export const dynamic = "force-dynamic";

// generateMetadata y la página leen la misma foto: una sola consulta por request.
const obtenerReporte = cache(obtenerReportePorToken);

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const reporte = await obtenerReporte((await params).token);
  return {
    title: `${reporte?.config.nombre ?? "Reporte"} · Orión`,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

// Contraste AA también en tema claro: los tokens de estado, el azul de enlace y el gris secundario no llegan a 4.5:1 como texto chico sobre fondo claro.
const CSS_ESTADO = `.reporte-en-linea{--rep-ok:var(--color-status-cerrado);--rep-excedido:var(--color-status-escena);--rep-enlace:var(--color-primary)}:root[data-theme="light"] .reporte-en-linea{--rep-ok:#047857;--rep-excedido:#be123c;--rep-enlace:#2563eb;--sidebar-text:#475569}`;

const textoSuave: React.CSSProperties = { fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text)" };

export default async function ReporteEnLineaPage({ params }: Props) {
  const { token } = await params;
  const reporte = await obtenerReporte(token);
  if (!reporte) notFound();

  const { config, datos, historial } = reporte;
  const secciones = seccionesVisibles(config.ordenSecciones, config.seccionesOcultas);
  const anclas = new Map(datos.porProyecto.map((p, i) => [p.proyectoLabel, `proyecto-${i + 1}`]));
  const bloques = [
    ...(config.incluirGeneral ? [{ id: "general", etiqueta: "General", datos: datos.general }] : []),
    ...datos.porProyecto.map((p, i) => ({ id: `proyecto-${i + 1}`, etiqueta: p.proyectoLabel, datos: p })),
  ];

  return (
    <div className="reporte-en-linea flex min-h-screen flex-col" style={{ background: "var(--color-bg)" }}>
      <style>{CSS_ESTADO}</style>
      <header style={{ background: "var(--header-bg)", borderBottom: "1px solid var(--header-border)" }}>
        <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-4 py-3">
          <OrionIcon size={32} />
          <div className="leading-tight">
            <div style={{ fontFamily: "var(--font-ui)", fontWeight: 700, fontSize: "var(--text-md)", color: "var(--sidebar-text-active)" }}>Orión</div>
            <div className="hidden sm:block" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>
              Control Vehicular · Grupo Kabat
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <DescargarPdfReporte
              datos={datos}
              ordenSecciones={secciones}
              incluirGeneral={config.incluirGeneral}
              nombreArchivo={`estatus-flota-${reporte.hasta.toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" })}.pdf`}
            />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6">
        <div className="flex flex-col gap-2">
          <h1 style={{ fontFamily: "var(--font)", fontSize: "var(--text-2xl)", fontWeight: 700, color: "var(--sidebar-text-active)" }}>{config.nombre}</h1>
          <p style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-md)", color: "var(--field-text)" }}>
            Del {fmtFecha(reporte.desde)} al {fmtFecha(reporte.hasta)}
            <span style={textoSuave}> · Generado el {fmtFechaHora(reporte.creadoEn)}</span>
          </p>
          {reporte.recalculado && (
            <p className="flex flex-wrap items-center gap-2" style={textoSuave}>
              <Badge label="Recalculado" color="var(--sidebar-text-active)" bg="var(--status-asignado-bg)" />
              Reconstruido con las reglas vigentes; puede diferir del correo que se envió en su momento.
            </p>
          )}
          {historial.length > 1 && (
            <details className="group relative w-fit">
              <summary
                className="flex h-9 cursor-pointer list-none items-center gap-2 rounded-md px-3 [&::-webkit-details-marker]:hidden"
                style={{ background: "var(--panel-bg)", boxShadow: "var(--shadow-sm)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600, color: "var(--sidebar-text-active)" }}
              >
                <History size={14} aria-hidden /> Históricos ({historial.length})
              </summary>
              <nav aria-label="Históricos del reporte" className="absolute left-0 z-20 mt-1 max-h-80 w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl py-1" style={{ background: "var(--panel-bg)", boxShadow: "var(--shadow-panel)", border: "1px solid var(--field-border)" }}>
                <ul>
                  {historial.map((h) => {
                    const actual = h.token === token;
                    return (
                      <li key={h.token}>
                        {/* Navegación completa (no <Link>): cada foto es otra página, y así el agente y el PDF arrancan limpios. */}
                        <a
                          href={`/r/${h.token}`}
                          aria-current={actual ? "page" : undefined}
                          className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-(--row-hover)"
                          style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--field-text)", fontWeight: actual ? 700 : 400, background: actual ? "var(--sidebar-item-active)" : undefined }}
                        >
                          <span>
                            {fmtFecha(h.desde)} – {fmtFecha(h.hasta)}
                          </span>
                          {(actual || h.recalculado) && <span style={{ ...textoSuave, fontSize: "var(--text-xs)" }}>{actual ? "Actual" : "Recalculado"}</span>}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </nav>
            </details>
          )}
        </div>

        {bloques.length > 1 && (
          <nav aria-label="Bloques del reporte" className="sticky top-0 z-10 -mx-4 overflow-x-auto px-4 py-2" style={{ background: "var(--color-bg)", borderBottom: "1px solid var(--field-border)" }}>
            <ul className="flex gap-2 whitespace-nowrap">
              {bloques.map((b) => (
                <li key={b.id}>
                  <a href={`#${b.id}`} className="inline-block rounded-full px-3 py-1.5" style={{ background: "var(--chip)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}>
                    {b.etiqueta}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}

        {bloques.length === 0 ? (
          <EmptyState>Este reporte no incluye el resumen general ni proyectos.</EmptyState>
        ) : (
          bloques.map((b) => (
            <section key={b.id} id={b.id} aria-labelledby={`${b.id}-titulo`} className="flex scroll-mt-16 flex-col gap-3">
              <h2 id={`${b.id}-titulo`} style={{ fontFamily: "var(--font)", fontSize: "var(--text-xl)", fontWeight: 700, color: "var(--sidebar-text-active)" }}>
                {b.etiqueta}
                {b.id === "general" && <span style={{ ...textoSuave, fontWeight: 400 }}> · todos los proyectos del alcance</span>}
              </h2>
              <BloqueReporte datos={b.datos} secciones={secciones} anclas={anclas} />
            </section>
          ))
        )}

        <AgenteReporte token={token} />
      </main>

      <footer className="mx-auto w-full max-w-6xl px-4 py-6" style={textoSuave}>
        Orión · Control Vehicular — Grupo Kabat
      </footer>
    </div>
  );
}
