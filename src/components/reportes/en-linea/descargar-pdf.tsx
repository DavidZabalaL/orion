"use client";

import { useState } from "react";
import { FileDown, Loader2 } from "lucide-react";
import type { EstatusFlotaReporte } from "@/lib/reportes/estatus-flota";
import type { SeccionReporteId } from "@/lib/reportes/estatus-flota-secciones";

/** «Descargar PDF» de la liga pública: arma el PDF en el navegador con los datos de la foto, igual que EstatusFlotaModal. */
export function DescargarPdfReporte({
  datos,
  ordenSecciones,
  incluirGeneral,
  nombreArchivo,
}: {
  datos: EstatusFlotaReporte;
  /** Ya sin las secciones ocultas (seccionesVisibles). */
  ordenSecciones: SeccionReporteId[];
  incluirGeneral: boolean;
  nombreArchivo: string;
}) {
  const [generando, setGenerando] = useState(false);
  const [error, setError] = useState(false);

  async function descargar() {
    setGenerando(true);
    setError(false);
    try {
      const [{ pdf }, { EstatusFlotaDocument }] = await Promise.all([import("@react-pdf/renderer"), import("@/components/dashboard/EstatusFlotaDocument")]);
      const blob = await pdf(<EstatusFlotaDocument datos={datos} ordenSecciones={ordenSecciones} incluirGeneral={incluirGeneral} />).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nombreArchivo;
      a.click();
      // Safari en iPhone pierde la descarga si la URL se revoca en el mismo instante.
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (err) {
      console.error(err);
      setError(true);
    } finally {
      setGenerando(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {error && (
        <span role="alert" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text-active)" }}>
          No se pudo generar el PDF.
        </span>
      )}
      <button
        type="button"
        onClick={descargar}
        disabled={generando}
        aria-label={generando ? "Generando PDF" : "Descargar PDF"}
        className="flex h-9 items-center gap-1.5 rounded-md px-3 font-semibold disabled:opacity-60"
        // Un tono más oscuro que --color-primary: el blanco sobre #2b7fff da 3.76:1 y sobre #2563eb, 5.17:1 (AA).
        style={{ background: "#2563eb", color: "#fff", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)" }}
      >
        {generando ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <FileDown size={14} aria-hidden />}
        {generando ? "Generando…" : <span><span className="hidden sm:inline">Descargar </span>PDF</span>}
      </button>
    </div>
  );
}
