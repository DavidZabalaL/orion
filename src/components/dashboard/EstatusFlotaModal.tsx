"use client";

import { useState } from "react";
import Link from "next/link";
import { X, ExternalLink, Mail, Loader2, CheckCircle2, Plus, ChevronUp, ChevronDown, AlertTriangle, RefreshCw } from "lucide-react";
import {
  generarEstatusFlotaEnLinea,
  enviarEstatusFlotaAhora,
  guardarProgramacionEstatusFlota,
  generarEnlaceNuevoReporte,
  type ConfigEstatusFlotaProgramado,
} from "@/app/(app)/dashboards/actions";
import { BI_DATASETS } from "@/lib/bi/metadata";
import {
  VISUALIZACION_SUGERIDA,
  VISUALIZACION_SUGERIDA_LABEL,
  AGRUPACION_TEMPORAL_LABEL,
  type AgrupacionTemporal,
  type CampoExtraSeleccionado,
} from "@/lib/reportes/campos-extra-tipos";
import { SECCION_REPORTE_LABEL, ORDEN_SECCIONES_DEFAULT, type SeccionReporteId } from "@/lib/reportes/estatus-flota-secciones";
import { ReglasColorEditor } from "@/components/bi/reglas-color-editor";
import type { ReglaColorColumna } from "@/lib/bi/reglas-color";

type ProyectoDisponible = { id: string; nombre: string };

function hoyISO(offsetDias = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDias);
  return d.toISOString().slice(0, 10);
}

const DIAS_SEMANA = [
  { value: 0, label: "Domingo" },
  { value: 1, label: "Lunes" },
  { value: 2, label: "Martes" },
  { value: 3, label: "Miércoles" },
  { value: 4, label: "Jueves" },
  { value: 5, label: "Viernes" },
  { value: 6, label: "Sábado" },
];

const MAX_CAMPOS_EXTRA = 18;

const PERIODOS_DIAS = [
  { value: 1, label: "Día anterior" },
  { value: 7, label: "Últimos 7 días" },
  { value: 15, label: "Últimos 15 días" },
  { value: 30, label: "Últimos 30 días" },
  { value: 60, label: "Últimos 60 días" },
  { value: 90, label: "Últimos 90 días" },
];

const fieldStyle: React.CSSProperties = {
  border: "1px solid var(--field-border)",
  fontFamily: "var(--font-ui)",
  fontSize: "var(--text-sm)",
  color: "var(--field-text)",
  borderRadius: 8,
  padding: "8px 12px",
  width: "100%",
  outline: "none",
};

const labelStyle: React.CSSProperties = {
  fontFamily: "var(--font-ui)",
  fontSize: "var(--text-xs)",
  fontWeight: 600,
  color: "var(--sidebar-text)",
  textTransform: "uppercase",
  letterSpacing: "0.03em",
  display: "block",
  marginBottom: 6,
};

export function EstatusFlotaModal({
  onClose,
  proyectosDisponibles,
  configuracionesIniciales,
  programacionId,
  puedeEditar,
  vistasDashboard,
}: {
  onClose: () => void;
  proyectosDisponibles: ProyectoDisponible[];
  /** Vistas guardadas de "Mis dashboards" que se pueden incluir en el reporte. */
  vistasDashboard: { id: string; nombre: string }[];
  configuracionesIniciales: ConfigEstatusFlotaProgramado[];
  /** Id del programado a editar, o "nuevo" — abre directo en «Programar». */
  programacionId?: string;
  puedeEditar: boolean;
}) {
  // Cada programado guarda su configuración completa: al editar uno se carga tal cual; sin id, el formulario arranca limpio.
  const editando = configuracionesIniciales.find((c) => c.id === programacionId);
  const [seleccionados, setSeleccionados] = useState<string[]>(() =>
    (editando?.proyectoIds ?? []).filter((id) => proyectosDisponibles.some((p) => p.id === id))
  );
  const [desde, setDesde] = useState(hoyISO(-7));
  const [hasta, setHasta] = useState(hoyISO());
  const [destinatarios, setDestinatarios] = useState(editando?.destinatarios.join(", ") ?? "");
  const [camposExtra, setCamposExtra] = useState<CampoExtraSeleccionado[]>(editando?.camposExtra ?? []);
  const [mostrarSelectorCampos, setMostrarSelectorCampos] = useState(false);
  const [ordenSecciones, setOrdenSecciones] = useState<SeccionReporteId[]>(editando?.ordenSecciones ?? ORDEN_SECCIONES_DEFAULT);
  const [seccionesOcultas, setSeccionesOcultas] = useState<SeccionReporteId[]>(editando?.seccionesOcultas ?? []);
  const [incluirGeneral, setIncluirGeneral] = useState(editando?.incluirGeneral ?? true);
  const [vistaDashboardIds, setVistaDashboardIds] = useState<string[]>(() => {
    if (editando?.vistaDashboardIds && editando.vistaDashboardIds.length > 0) {
      return editando.vistaDashboardIds.filter((id) => vistasDashboard.some((v) => v.id === id));
    }
    if (editando?.vistaDashboardId && vistasDashboard.some((v) => v.id === editando.vistaDashboardId)) {
      return [editando.vistaDashboardId];
    }
    return [];
  });

  const [modo, setModo] = useState<"ahora" | "programar">(programacionId && puedeEditar ? "programar" : "ahora");
  const [programacion, setProgramacion] = useState({
    id: editando?.id ?? null,
    nombre: editando?.nombre ?? "",
    frecuencia: editando?.frecuencia ?? ("SEMANAL" as ConfigEstatusFlotaProgramado["frecuencia"]),
    diaSemana: editando?.diaSemana ?? 1,
    diaMes: editando?.diaMes ?? 1,
    hora: editando?.hora ?? "08",
    periodoDias: editando?.periodoDias ?? 7,
    activo: editando?.activo ?? true,
    incluirHoy: editando?.incluirHoy ?? false,
    soloCorreo: editando?.soloCorreo ?? false,
  });
  const [guardando, setGuardando] = useState(false);
  const [cambiandoEnlace, setCambiandoEnlace] = useState(false);

  const [generando, setGenerando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string; liga?: string } | null>(null);

  function alternarDashboard(id: string) {
    setVistaDashboardIds((prev) => (prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id]));
  }

  function moverDashboard(indice: number, direccion: -1 | 1) {
    setVistaDashboardIds((prev) => {
      const destino = indice + direccion;
      if (destino < 0 || destino >= prev.length) return prev;
      const copia = [...prev];
      [copia[indice], copia[destino]] = [copia[destino], copia[indice]];
      return copia;
    });
  }

  const todosDashboardsSeleccionados = vistasDashboard.length > 0 && vistaDashboardIds.length === vistasDashboard.length;

  function alternarProyecto(id: string) {
    setSeleccionados((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));
  }

  function alternarCampoExtra(datasetId: string, campoId: string) {
    setCamposExtra((prev) => {
      const yaEsta = prev.some((c) => c.datasetId === datasetId && c.campoId === campoId);
      if (yaEsta) return prev.filter((c) => !(c.datasetId === datasetId && c.campoId === campoId));
      if (prev.length >= MAX_CAMPOS_EXTRA) return prev;
      return [...prev, { datasetId, campoId }];
    });
  }

  function quitarCampoExtra(datasetId: string, campoId: string) {
    setCamposExtra((prev) => prev.filter((c) => !(c.datasetId === datasetId && c.campoId === campoId)));
  }

  function actualizarAgrupacionTemporal(datasetId: string, campoId: string, agrupacionTemporal: AgrupacionTemporal | undefined) {
    setCamposExtra((prev) => prev.map((c) => (c.datasetId === datasetId && c.campoId === campoId ? { ...c, agrupacionTemporal } : c)));
  }

  function actualizarReglasColorCampoExtra(datasetId: string, campoId: string, reglasColor: ReglaColorColumna[]) {
    setCamposExtra((prev) => prev.map((c) => (c.datasetId === datasetId && c.campoId === campoId ? { ...c, reglasColor } : c)));
  }

  function actualizarMostrarAcumuladoAnio(datasetId: string, campoId: string, mostrarAcumuladoAnio: boolean) {
    setCamposExtra((prev) => prev.map((c) => (c.datasetId === datasetId && c.campoId === campoId ? { ...c, mostrarAcumuladoAnio } : c)));
  }

  function moverSeccion(indice: number, direccion: -1 | 1) {
    setOrdenSecciones((prev) => {
      const destino = indice + direccion;
      if (destino < 0 || destino >= prev.length) return prev;
      const copia = [...prev];
      [copia[indice], copia[destino]] = [copia[destino], copia[indice]];
      return copia;
    });
  }

  const todosSeleccionados = proyectosDisponibles.length > 0 && seleccionados.length === proyectosDisponibles.length;

  /** Guarda la foto del reporte y la abre en /r/[token], donde también se descarga el PDF. */
  async function generar() {
    // Los dashboards elegidos solo van en el correo: la página no los muestra.
    if (!incluirGeneral && seleccionados.length === 0) {
      setMensaje({ tipo: "error", texto: "Incluye el resumen general o elige al menos un proyecto." });
      return;
    }
    // La pestaña se abre en el clic: abierta después del await, el navegador la bloquea como ventana emergente.
    const pestana = window.open("", "_blank");
    if (pestana?.document.body) pestana.document.body.textContent = "Generando el reporte…";
    setGenerando(true);
    setMensaje(null);
    try {
      const res = await generarEstatusFlotaEnLinea({
        proyectoIds: seleccionados,
        desde,
        hasta,
        camposExtra,
        ordenSecciones,
        seccionesOcultas,
        incluirGeneral,
        nombre: programacion.nombre,
      });
      if (!res.ok) {
        pestana?.close();
        setMensaje({ tipo: "error", texto: res.error });
        return;
      }
      const liga = `/r/${res.token}`;
      if (pestana) pestana.location.href = liga;
      setMensaje({ tipo: "ok", texto: "Reporte generado.", liga });
    } catch (err) {
      console.error(err);
      pestana?.close();
      setMensaje({ tipo: "error", texto: "No se pudo generar el reporte. Intenta de nuevo." });
    } finally {
      setGenerando(false);
    }
  }

  async function enviarAhora() {
    if (!incluirGeneral && seleccionados.length === 0 && vistaDashboardIds.length === 0) {
      setMensaje({ tipo: "error", texto: "Elige al menos un dashboard, un proyecto o incluye el resumen general." });
      return;
    }
    const listaDestinatarios = destinatarios.split(",").map((d) => d.trim()).filter(Boolean);
    if (listaDestinatarios.length === 0) {
      setMensaje({ tipo: "error", texto: "Indica al menos un destinatario para enviar por correo." });
      return;
    }
    setEnviando(true);
    setMensaje(null);
    const res = await enviarEstatusFlotaAhora({
      proyectoIds: seleccionados,
      desde,
      hasta,
      destinatarios: listaDestinatarios,
      camposExtra,
      ordenSecciones,
      seccionesOcultas,
      incluirGeneral,
      nombre: programacion.nombre,
      reporteProgramadoId: programacion.id,
      vistaDashboardIds,
      vistaDashboardId: vistaDashboardIds[0] ?? null,
      soloCorreo: programacion.soloCorreo,
    });
    setEnviando(false);
    setMensaje(res.ok ? { tipo: "ok", texto: res.aviso ?? "Correo enviado." } : { tipo: "error", texto: res.error });
  }

  /** Invalida las ligas ya enviadas de esta programación (todas sus fotos reciben token nuevo). */
  async function generarEnlaceNuevo() {
    if (!programacion.id) return;
    if (!confirm("¿Generar un enlace nuevo? Las ligas ya enviadas de este reporte dejarán de abrir; los históricos seguirán disponibles desde la liga del siguiente envío.")) return;
    setCambiandoEnlace(true);
    setMensaje(null);
    const res = await generarEnlaceNuevoReporte(programacion.id);
    setCambiandoEnlace(false);
    setMensaje(
      res.ok
        ? { tipo: "ok", texto: res.total === 0 ? "Este reporte todavía no tiene ligas enviadas." : `Listo: ${res.total} liga(s) reemplazada(s); las anteriores ya no abren el reporte.` }
        : { tipo: "error", texto: res.error }
    );
  }

  async function guardarProgramacion() {
    if (!incluirGeneral && seleccionados.length === 0 && vistaDashboardIds.length === 0) {
      setMensaje({ tipo: "error", texto: "Elige al menos un dashboard, un proyecto o incluye el resumen general." });
      return;
    }
    setGuardando(true);
    setMensaje(null);
    const res = await guardarProgramacionEstatusFlota({
      ...programacion,
      proyectoIds: seleccionados,
      destinatarios: destinatarios.split(","),
      camposExtra,
      ordenSecciones,
      seccionesOcultas,
      incluirGeneral,
      vistaDashboardId: vistaDashboardIds[0] ?? null,
      vistaDashboardIds,
    });
    setGuardando(false);
    if (!res.ok) {
      setMensaje({ tipo: "error", texto: res.error });
      return;
    }
    // Con el id real, un segundo guardado actualiza la misma fila en vez de crear otra.
    setProgramacion((p) => ({ ...p, id: res.id }));
    setMensaje({ tipo: "ok", texto: "Reporte programado guardado." });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="relative w-full max-w-lg max-h-[85vh] flex flex-col rounded-2xl shadow-xl" style={{ background: "var(--panel-bg)" }} aria-busy={generando || enviando}>
        {(generando || enviando) && (
          <div
            role="status"
            aria-live="polite"
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-2xl px-8 text-center"
            style={{ background: "color-mix(in srgb, var(--panel-bg) 88%, transparent)", backdropFilter: "blur(2px)" }}
          >
            <Loader2 className="w-9 h-9 animate-spin" style={{ color: "var(--color-primary)" }} />
            <p style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-base)", fontWeight: 600, color: "var(--sidebar-text-active)" }}>
              {generando ? "Generando el reporte…" : "Enviando el correo…"}
            </p>
            <p style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text)" }}>
              Calculando datos{enviando && vistaDashboardIds.length > 0 ? " y dibujando las gráficas de los dashboards" : ""}. Puede tardar unos segundos; no cierres esta ventana.
            </p>
          </div>
        )}
        <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: "var(--field-border)" }}>
          <h2 style={{ fontFamily: "var(--font)", fontSize: "var(--text-lg)", fontWeight: 600, color: "var(--sidebar-text-active)" }}>
            {programacion.id ? "Editar reporte programado" : "Generar reporte"}
          </h2>
          <button onClick={onClose} style={{ color: "var(--sidebar-text)" }}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4">
          <label className="flex items-center gap-2" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text-active)" }}>
            <input type="checkbox" checked={incluirGeneral} onChange={(e) => setIncluirGeneral(e.target.checked)} />
            Incluir resumen general (toda la plataforma, no solo lo seleccionado abajo)
          </label>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label style={{ ...labelStyle, marginBottom: 0 }}>
                Dashboards a incluir (opcional){vistaDashboardIds.length > 0 ? ` · ${vistaDashboardIds.length} seleccionado${vistaDashboardIds.length > 1 ? "s" : ""}` : ""}
              </label>
              {vistasDashboard.length > 0 && (
                <button
                  type="button"
                  onClick={() => setVistaDashboardIds(todosDashboardsSeleccionados ? [] : vistasDashboard.map((v) => v.id))}
                  style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--color-primary)", background: "none", border: "none", cursor: "pointer" }}
                >
                  {todosDashboardsSeleccionados ? "Quitar selección" : "Seleccionar todos"}
                </button>
              )}
            </div>
            {vistasDashboard.length === 0 ? (
              <p style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>
                No hay dashboards personalizados guardados en &ldquo;Mis dashboards&rdquo;.
              </p>
            ) : (
              <div className="flex flex-col gap-1 pl-1 max-h-36 overflow-y-auto rounded-lg p-2" style={{ background: "var(--field-bg)" }}>
                {vistasDashboard.map((v) => (
                  <label key={v.id} className="flex items-center gap-2 cursor-pointer" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text-active)" }}>
                    <input
                      type="checkbox"
                      checked={vistaDashboardIds.includes(v.id)}
                      onChange={() => alternarDashboard(v.id)}
                    />
                    {v.nombre}
                  </label>
                ))}
              </div>
            )}
            {vistaDashboardIds.length > 1 && (
              <div className="mt-2 flex flex-col gap-1 rounded-lg p-2" style={{ background: "var(--field-bg)" }}>
                <span style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", fontWeight: 600, color: "var(--sidebar-text)" }}>
                  Orden de los dashboards para el envío:
                </span>
                {vistaDashboardIds.map((id, i) => {
                  const dashboard = vistasDashboard.find((v) => v.id === id);
                  if (!dashboard) return null;
                  return (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1"
                      style={{ background: "var(--chip)" }}
                    >
                      <span style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text-active)" }}>
                        {i + 1}. {dashboard.nombre}
                      </span>
                      <div className="flex shrink-0 gap-1">
                        <button
                          type="button"
                          onClick={() => moverDashboard(i, -1)}
                          disabled={i === 0}
                          className="flex h-5 w-5 items-center justify-center rounded disabled:opacity-30"
                          style={{ background: "var(--panel-bg)", color: "var(--sidebar-text-active)" }}
                          title="Subir"
                        >
                          <ChevronUp size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => moverDashboard(i, 1)}
                          disabled={i === vistaDashboardIds.length - 1}
                          className="flex h-5 w-5 items-center justify-center rounded disabled:opacity-30"
                          style={{ background: "var(--panel-bg)", color: "var(--sidebar-text-active)" }}
                          title="Bajar"
                        >
                          <ChevronDown size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="mt-1.5" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>
              Solo van en el correo: las páginas completas con indicadores, tablas y gráficas de cada dashboard seleccionado.
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label style={{ ...labelStyle, marginBottom: 0 }}>Proyectos a desglosar (opcional)</label>
              <button
                type="button"
                onClick={() => setSeleccionados(todosSeleccionados ? [] : proyectosDisponibles.map((p) => p.id))}
                style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--color-primary)", background: "none", border: "none", cursor: "pointer" }}
              >
                {todosSeleccionados ? "Quitar selección" : "Seleccionar todos"}
              </button>
            </div>
            <div className="flex flex-col gap-1 pl-1 max-h-32 overflow-y-auto">
              {proyectosDisponibles.map((p) => (
                <label key={p.id} className="flex items-center gap-2" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text-active)" }}>
                  <input type="checkbox" checked={seleccionados.includes(p.id)} onChange={() => alternarProyecto(p.id)} />
                  {p.nombre}
                </label>
              ))}
            </div>
            <p className="mt-1.5" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>
              Si eliges proyectos aquí, el reporte incluye el desglose individual de cada uno.
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label style={{ ...labelStyle, marginBottom: 0 }}>Datos adicionales (opcional)</label>
              <button
                type="button"
                onClick={() => setMostrarSelectorCampos((v) => !v)}
                className="flex items-center gap-1"
                style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--color-primary)", background: "none", border: "none", cursor: "pointer" }}
              >
                <Plus size={12} /> {mostrarSelectorCampos ? "Cerrar catálogo" : "Agregar dato"}
              </button>
            </div>

            {camposExtra.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {camposExtra.map((c) => {
                  const dataset = BI_DATASETS.find((d) => d.id === c.datasetId);
                  const campo = dataset?.campos.find((cm) => cm.id === c.campoId);
                  if (!dataset || !campo) return null;
                  const puedeAgruparPorPeriodo = VISUALIZACION_SUGERIDA[campo.tipo] === "kpi" && dataset.fechaActividadExpr !== undefined;
                  return (
                    <span
                      key={`${c.datasetId}.${c.campoId}`}
                      className="flex items-center gap-1 rounded-full px-2.5 py-1"
                      style={{ background: "var(--chip)", fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text-active)" }}
                    >
                      {campo.label}
                      <span style={{ color: "var(--sidebar-text)" }}>· {VISUALIZACION_SUGERIDA_LABEL[VISUALIZACION_SUGERIDA[campo.tipo]]}</span>
                      {puedeAgruparPorPeriodo && (
                        <select
                          value={c.agrupacionTemporal ?? ""}
                          onChange={(e) => actualizarAgrupacionTemporal(c.datasetId, c.campoId, (e.target.value || undefined) as AgrupacionTemporal | undefined)}
                          className="rounded-full"
                          style={{ background: "var(--panel-bg)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", border: "none", padding: "1px 4px" }}
                          title="Desglosar este dato por periodo en vez de un solo total"
                        >
                          <option value="">Sin desglosar</option>
                          {(Object.entries(AGRUPACION_TEMPORAL_LABEL) as [AgrupacionTemporal, string][]).map(([valor, label]) => (
                            <option key={valor} value={valor}>{label}</option>
                          ))}
                        </select>
                      )}
                      {dataset.fechaActividadExpr !== undefined && (
                        <label className="flex items-center gap-1" style={{ cursor: "pointer" }} title="Además del dato del periodo del reporte, también muestra el acumulado desde el 1 de enero del año en curso">
                          <input
                            type="checkbox"
                            checked={c.mostrarAcumuladoAnio ?? false}
                            onChange={(e) => actualizarMostrarAcumuladoAnio(c.datasetId, c.campoId, e.target.checked)}
                          />
                          Acum. año
                        </label>
                      )}
                      <button type="button" onClick={() => quitarCampoExtra(c.datasetId, c.campoId)} style={{ color: "var(--sidebar-text)", cursor: "pointer" }}>
                        <X size={11} />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            {camposExtra.map((c) => {
              const dataset = BI_DATASETS.find((d) => d.id === c.datasetId);
              const campo = dataset?.campos.find((cm) => cm.id === c.campoId);
              if (!dataset || !campo) return null;
              return (
                <details key={`reglas-${c.datasetId}.${c.campoId}`} className="mb-2 rounded-md p-2" style={{ background: "var(--field-bg)" }}>
                  <summary className="cursor-pointer" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>
                    Reglas de color: <strong style={{ color: "var(--sidebar-text-active)" }}>{campo.label}</strong>
                    {c.reglasColor && c.reglasColor.length > 0 ? ` (${c.reglasColor.length})` : ""}
                  </summary>
                  <div className="mt-2">
                    <ReglasColorEditor
                      reglas={c.reglasColor ?? []}
                      onChange={(reglasColor) => actualizarReglasColorCampoExtra(c.datasetId, c.campoId, reglasColor)}
                      titulo="Reglas de color"
                      mostrarColumna={false}
                    />
                  </div>
                </details>
              );
            })}

            {mostrarSelectorCampos && (
              <div className="flex flex-col gap-2 rounded-lg p-3 max-h-56 overflow-y-auto" style={{ background: "var(--field-bg)" }}>
                <p style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>
                  Elige cualquier dato del catálogo — el sistema decide solo cómo mostrarlo según su tipo (número → dato KPI, categoría/fecha → gráfica de barras). Los datos numéricos con periodo (gastos, combustible, etc.) se pueden desglosar por mes, trimestre, semestre o año en vez de un solo total — usa el selector que aparece junto al dato ya agregado. Máximo {MAX_CAMPOS_EXTRA}.
                </p>
                {BI_DATASETS.map((dataset) => (
                  <details key={dataset.id}>
                    <summary className="cursor-pointer" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600, color: "var(--sidebar-text-active)" }}>
                      {dataset.label}
                    </summary>
                    <div className="flex flex-wrap gap-1.5 mt-1.5 mb-2 pl-2">
                      {dataset.campos.map((campo) => {
                        const activo = camposExtra.some((c) => c.datasetId === dataset.id && c.campoId === campo.id);
                        return (
                          <button
                            key={campo.id}
                            type="button"
                            onClick={() => alternarCampoExtra(dataset.id, campo.id)}
                            className="rounded-full px-2.5 py-1"
                            style={{
                              background: activo ? "var(--color-primary)" : "var(--panel-bg)",
                              color: activo ? "#fff" : "var(--sidebar-text-active)",
                              fontFamily: "var(--font-ui)",
                              fontSize: "var(--text-xs)",
                              cursor: "pointer",
                            }}
                            title={`Se mostrará como: ${VISUALIZACION_SUGERIDA_LABEL[VISUALIZACION_SUGERIDA[campo.tipo]]}`}
                          >
                            {campo.label}
                          </button>
                        );
                      })}
                    </div>
                  </details>
                ))}
              </div>
            )}
          </div>

          <div>
            <label style={labelStyle}>Secciones y orden (desmarca las que no quieras)</label>
            <div className="flex flex-col gap-1">
              {ordenSecciones.map((id, i) => (
                <div
                  key={id}
                  className="flex items-center justify-between gap-2 rounded-lg px-3 py-1.5"
                  style={{ background: "var(--chip)" }}
                >
                  <label className="flex items-center gap-2 cursor-pointer" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text-active)", opacity: seccionesOcultas.includes(id) ? 0.5 : 1 }}>
                    <input
                      type="checkbox"
                      checked={!seccionesOcultas.includes(id)}
                      onChange={() => setSeccionesOcultas((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))}
                    />
                    {i + 1}. {SECCION_REPORTE_LABEL[id]}
                  </label>
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      onClick={() => moverSeccion(i, -1)}
                      disabled={i === 0}
                      className="flex h-6 w-6 items-center justify-center rounded-md disabled:opacity-30"
                      style={{ background: "var(--panel-bg)", color: "var(--sidebar-text-active)" }}
                      title="Subir"
                    >
                      <ChevronUp size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => moverSeccion(i, 1)}
                      disabled={i === ordenSecciones.length - 1}
                      className="flex h-6 w-6 items-center justify-center rounded-md disabled:opacity-30"
                      style={{ background: "var(--panel-bg)", color: "var(--sidebar-text-active)" }}
                      title="Bajar"
                    >
                      <ChevronDown size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-1.5" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>
              Así se acomodan las secciones en el reporte en línea y su PDF. Las desmarcadas no aparecen; para checklists elige pendientes, realizados o ambos. El correo solo lleva el resumen breve y la tabla por proyecto (si están marcados) y la liga al reporte completo.
            </p>
          </div>

          {puedeEditar && (
            <div className="flex gap-1 rounded-lg p-1" style={{ background: "var(--chip)" }} role="tablist">
              {([["ahora", "Enviar una vez"], ["programar", "Programar envío"]] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={modo === id}
                  onClick={() => { setModo(id); setMensaje(null); }}
                  className="flex-1 rounded-md px-3 py-1.5"
                  style={{
                    background: modo === id ? "var(--panel-bg)" : "transparent",
                    color: "var(--sidebar-text-active)",
                    fontFamily: "var(--font-ui)",
                    fontSize: "var(--text-sm)",
                    fontWeight: modo === id ? 600 : 400,
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {modo === "ahora" ? (
            <>
              <div className="flex gap-3">
                <div className="flex-1">
                  <label style={labelStyle}>Desde</label>
                  <input type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} style={fieldStyle} />
                </div>
                <div className="flex-1">
                  <label style={labelStyle}>Hasta</label>
                  <input type="date" value={hasta} min={desde} max={hoyISO()} onChange={(e) => setHasta(e.target.value)} style={fieldStyle} />
                </div>
              </div>

              <button
                onClick={generar}
                disabled={generando}
                className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg disabled:opacity-50"
                style={{ background: "var(--chip)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}
              >
                {generando ? <Loader2 className="w-4 h-4 animate-spin" /> : <ExternalLink className="w-4 h-4" />}
                Generar reporte
              </button>

              <div>
                <label style={labelStyle}>Destinatarios (separados por coma)</label>
                <input value={destinatarios} onChange={(e) => setDestinatarios(e.target.value)} placeholder="nombre@grupokabat.com" style={fieldStyle} />
              </div>
              <DestinoEnvio soloCorreo={programacion.soloCorreo} onChange={(soloCorreo) => setProgramacion((p) => ({ ...p, soloCorreo }))} />

              <button
                onClick={enviarAhora}
                disabled={enviando}
                className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg disabled:opacity-50 w-fit"
                style={{ background: "var(--color-primary)", color: "#fff", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}
              >
                {enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                Enviar por correo ahora
              </button>
            </>
          ) : (
            <>
              <p style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>
                Se guarda todo lo de arriba (resumen general, dashboards, proyectos, datos adicionales y secciones) junto con esta programación. Cada envío cubre el periodo elegido, cerrado al día anterior{programacion.soloCorreo ? "; solo llega el correo, sin página en línea." : ", y trae la liga a su reporte en línea, con los envíos anteriores como históricos."}
              </p>
              <div>
                <label style={labelStyle}>Nombre</label>
                <input
                  value={programacion.nombre}
                  onChange={(e) => setProgramacion((p) => ({ ...p, nombre: e.target.value }))}
                  placeholder="Ej. Estatus semanal de flota"
                  style={{ ...fieldStyle, fontWeight: 600 }}
                />
              </div>
              <div>
                <label style={labelStyle}>Destinatarios (separados por coma)</label>
                <input value={destinatarios} onChange={(e) => setDestinatarios(e.target.value)} placeholder="nombre@grupokabat.com" style={fieldStyle} />
              </div>
              <DestinoEnvio soloCorreo={programacion.soloCorreo} onChange={(soloCorreo) => setProgramacion((p) => ({ ...p, soloCorreo }))} />
              <div className="flex flex-wrap gap-3">
                <div className="min-w-[140px] flex-1">
                  <label style={labelStyle}>Frecuencia</label>
                  <select
                    value={programacion.frecuencia}
                    onChange={(e) => setProgramacion((p) => ({ ...p, frecuencia: e.target.value as typeof p.frecuencia }))}
                    style={fieldStyle}
                  >
                    <option value="DIARIO">Diario</option>
                    <option value="SEMANAL">Semanal</option>
                    <option value="MENSUAL">Mensual</option>
                  </select>
                </div>
                {programacion.frecuencia === "SEMANAL" && (
                  <div className="min-w-[140px] flex-1">
                    <label style={labelStyle}>Día de la semana</label>
                    <select value={programacion.diaSemana} onChange={(e) => setProgramacion((p) => ({ ...p, diaSemana: Number(e.target.value) }))} style={fieldStyle}>
                      {DIAS_SEMANA.map((d) => (
                        <option key={d.value} value={d.value}>{d.label}</option>
                      ))}
                    </select>
                  </div>
                )}
                {programacion.frecuencia === "MENSUAL" && (
                  <div className="min-w-[140px] flex-1">
                    <label style={labelStyle}>Día del mes</label>
                    <select value={programacion.diaMes} onChange={(e) => setProgramacion((p) => ({ ...p, diaMes: Number(e.target.value) }))} style={fieldStyle}>
                      {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="min-w-[120px] flex-1">
                  <label style={labelStyle}>Hora (México)</label>
                  <input
                    type="time"
                    step={3600}
                    value={`${programacion.hora.padStart(2, "0")}:00`}
                    onChange={(e) => setProgramacion((p) => ({ ...p, hora: e.target.value.split(":")[0] || p.hora }))}
                    style={fieldStyle}
                  />
                </div>
                <div className="min-w-[160px] flex-1">
                  <label style={labelStyle}>Periodo de datos</label>
                  <select value={programacion.periodoDias} onChange={(e) => setProgramacion((p) => ({ ...p, periodoDias: Number(e.target.value) }))} style={fieldStyle}>
                    {PERIODOS_DIAS.map((p) => (
                      <option key={p.value} value={p.value}>{p.value === 1 && programacion.incluirHoy ? "Solo hoy" : p.label}</option>
                    ))}
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text-active)" }}>
                <input type="checkbox" checked={programacion.incluirHoy} onChange={(e) => setProgramacion((p) => ({ ...p, incluirHoy: e.target.checked }))} />
                Incluir el día del envío (hasta la hora en que sale)
              </label>
              {programacion.incluirHoy && (
                <div
                  role="note"
                  className="flex gap-2 rounded-lg p-3"
                  style={{ background: "var(--status-escena-bg)", border: "1px solid var(--color-status-escena)", fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text-active)" }}
                >
                  <AlertTriangle size={16} className="shrink-0" style={{ color: "var(--color-status-escena)" }} />
                  <div className="flex flex-col gap-1">
                    <strong>Los datos de hoy van incompletos.</strong>
                    <span>
                      Solo entra lo capturado antes de las {programacion.hora.padStart(2, "0")}:00. Por ejemplo, una unidad que se movió hoy y aún no tiene su checklist diario aparecerá como pendiente aunque lo llene más tarde. Conviene programarlo tarde (18:00–19:00). El asunto del correo dirá «corte al día y hora» para que no se confunda con un día cerrado.
                    </span>
                  </div>
                </div>
              )}
              <label className="flex items-center gap-2" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text-active)" }}>
                <input type="checkbox" checked={programacion.activo} onChange={(e) => setProgramacion((p) => ({ ...p, activo: e.target.checked }))} />
                Activo
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={guardarProgramacion}
                  disabled={guardando}
                  className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg disabled:opacity-50 w-fit"
                  style={{ background: "var(--color-primary)", color: "#fff", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}
                >
                  {guardando ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  {programacion.id ? "Guardar cambios" : "Programar reporte"}
                </button>
                {programacion.id && (
                  <button
                    type="button"
                    onClick={generarEnlaceNuevo}
                    disabled={cambiandoEnlace}
                    title="Las ligas ya enviadas de este reporte dejan de abrir (por si alguna se reenvió fuera de la organización)"
                    className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg disabled:opacity-50 w-fit"
                    style={{ background: "var(--chip)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}
                  >
                    {cambiandoEnlace ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                    Generar enlace nuevo
                  </button>
                )}
                <Link href="/reportes/programados" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--color-primary)" }}>
                  Ver reportes programados →
                </Link>
              </div>
            </>
          )}

          {mensaje && (
            <p
              role="status"
              style={{
                fontFamily: "var(--font-ui)",
                fontSize: "var(--text-sm)",
                color: mensaje.tipo === "ok" ? "var(--color-status-cerrado)" : "var(--color-error)",
              }}
            >
              {mensaje.texto}
              {mensaje.liga && (
                <>
                  {" "}
                  <a href={mensaje.liga} target="_blank" rel="noopener" style={{ color: "var(--color-primary)", fontWeight: 600 }}>
                    Abrir reporte
                  </a>
                </>
              )}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Destino del envío: correo con liga a la página de reportes (foto e históricos), o solo el correo. */
function DestinoEnvio({ soloCorreo, onChange }: { soloCorreo: boolean; onChange: (soloCorreo: boolean) => void }) {
  return (
    <div>
      <span style={labelStyle}>Qué se envía</span>
      <div className="flex gap-1 rounded-lg p-1" style={{ background: "var(--chip)" }} role="radiogroup" aria-label="Qué se envía">
        {([[false, "Correo y página de reportes"], [true, "Solo correo"]] as const).map(([valor, label]) => (
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={soloCorreo === valor}
            onClick={() => onChange(valor)}
            className="flex-1 rounded-md px-3 py-1.5"
            style={{
              background: soloCorreo === valor ? "var(--panel-bg)" : "transparent",
              color: "var(--sidebar-text-active)",
              fontFamily: "var(--font-ui)",
              fontSize: "var(--text-sm)",
              fontWeight: soloCorreo === valor ? 600 : 400,
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="mt-1" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>
        {soloCorreo ? "Llega el resumen con lo seleccionado; no se guarda en la página de reportes ni lleva liga." : "El correo trae la liga al reporte completo en línea, con sus históricos."}
      </p>
    </div>
  );
}
