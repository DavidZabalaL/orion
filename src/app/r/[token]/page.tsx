import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { obtenerReportePorToken, obtenerTendenciaReporte, type TendenciaReporte } from "@/lib/reportes/reporte-generado";
import { seccionesVisibles } from "@/lib/reportes/estatus-flota-secciones";
import { TableroReporte } from "@/components/reportes/en-linea/tablero-reporte";

/**
 * Liga pública del reporte de Estatus de flota (sin sesión; la protege el
 * token aleatorio, ver src/lib/reportes/reporte-generado.ts): muestra la foto
 * tal cual se generó, como tablero, con sus históricos, su tendencia, el PDF y
 * el agente de IA.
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

export default async function ReporteEnLineaPage({ params }: Props) {
  const { token } = await params;
  const reporte = await obtenerReporte(token);
  if (!reporte) notFound();

  const { config } = reporte;
  // La tendencia es un extra: si su consulta falla, el reporte se muestra sin ella.
  const tendencia = await obtenerTendenciaReporte(reporte).catch((e): TendenciaReporte => {
    console.error("reporte en línea: falló la tendencia", e);
    return {};
  });

  return (
    <TableroReporte
      token={token}
      nombre={config.nombre}
      desde={reporte.desde}
      hasta={reporte.hasta}
      creadoEn={reporte.creadoEn}
      recalculado={reporte.recalculado}
      historial={reporte.historial}
      datos={reporte.datos}
      secciones={seccionesVisibles(config.ordenSecciones, config.seccionesOcultas)}
      incluirGeneral={config.incluirGeneral}
      tendencia={tendencia}
      nombreArchivo={`estatus-flota-${reporte.hasta.toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" })}.pdf`}
    />
  );
}
