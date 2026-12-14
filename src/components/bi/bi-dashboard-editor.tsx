"use client";

import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Responsive, useContainerWidth, type Layout, type ResponsiveLayouts } from "react-grid-layout";
import { Pencil, Plus, Save, Trash2, X, TriangleAlert, CheckCircle2, Copy } from "lucide-react";
import { WIDGETS_BI_DEFAULT, type WidgetDashboardBI, type FiltroGuardable } from "@/lib/bi/metadata";
import { BiCard } from "@/components/bi/bi-card";
import { BiCardTablaFilas } from "@/components/bi/bi-card-tabla-filas";
import { BiAgregarWidget } from "@/components/bi/bi-agregar-widget";
import { Modal } from "@/components/ui/modal";
import type { ProyectoDisponible } from "@/components/bi/selectores-combinacion";
import { guardarVistaDashboard, eliminarVistaDashboard } from "@/app/(app)/dashboards/actions";
import { registrarAccesoBI } from "@/app/(app)/reportes/bi/actions";

export type VistaDashboard = {
  id: string;
  nombre: string;
  widgets: WidgetDashboardBI[];
  rolesPrioritarios?: string[];
  proyectosPrioritarios?: string[];
};

const TEMPORAL = "__temporal__";
// Solo dos niveles a propósito: un "md" intermedio sin layout propio hacía que
// react-grid-layout reacomodara los widgets (de 12 a 6 columnas) cada vez que
// el ancho del contenedor cruzaba su umbral — algo que el colapso de la barra
// lateral dispara constantemente. Con un único corte, muy por debajo de
// cualquier ancho de escritorio real, ese cruce accidental deja de ocurrir.
// Ver mismo ajuste y motivo en inventario-unidades.tsx: sin un escalón
// intermedio, un ancho de tablet/laptop chica hereda la densidad de
// escritorio completa y las gráficas/tarjetas quedan demasiado angostas.
const BREAKPOINTS = { lg: 900, md: 600, sm: 0 };
const COLS = { lg: 12, md: 6, sm: 1 };

const fieldStyle: React.CSSProperties = {
  background: "var(--field-bg)",
  border: "1px solid var(--field-border)",
  color: "var(--field-text)",
  fontFamily: "var(--font-ui)",
  fontSize: "var(--text-base)",
  height: "var(--h-md)",
  borderRadius: "var(--radius-md)",
  padding: "0 12px",
};

const panelStyle: React.CSSProperties = { background: "var(--panel-bg)", boxShadow: "var(--shadow-sm)" };

function nuevoIdWidget(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `w-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function BiDashboardEditor({
  vistas,
  puedeEditar,
  proyectosDisponibles,
  rolesDisponibles = [],
  personal = false,
}: {
  vistas: VistaDashboard[];
  puedeEditar: boolean;
  proyectosDisponibles: ProyectoDisponible[];
  rolesDisponibles?: { id: string; nombre: string }[];
  /** "Mis reportes": guarda vistas privadas y oculta la prioridad por rol/proyecto. */
  personal?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { width, containerRef, mounted } = useContainerWidth();

  const primeraVista = vistas[0] ?? null;
  const [vistaActivaId, setVistaActivaId] = useState<string>(primeraVista?.id ?? TEMPORAL);
  const [nombreVista, setNombreVista] = useState(primeraVista?.nombre ?? "Vista sugerida");
  const [widgets, setWidgets] = useState<WidgetDashboardBI[]>(primeraVista?.widgets ?? WIDGETS_BI_DEFAULT);
  const [rolesPrioritarios, setRolesPrioritarios] = useState<string[]>(primeraVista?.rolesPrioritarios ?? []);
  const [proyectosPrioritarios, setProyectosPrioritarios] = useState<string[]>(primeraVista?.proyectosPrioritarios ?? []);
  const [editMode, setEditMode] = useState(false);
  const [formulario, setFormulario] = useState<"agregar" | { editarId: string } | null>(null);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const [breakpoint, setBreakpoint] = useState<keyof typeof BREAKPOINTS>("lg");
  const [confirmarEliminar, setConfirmarEliminar] = useState(false);
  const [nombreDuplicado, setNombreDuplicado] = useState<string | null>(null);

  // Cross-filter (Fase 6): un único filtro de interacción global, activado al
  // hacer clic en una categoría de un widget marcado "emite" — se ofrece a
  // todos los widgets marcados "escucha" (fusión hecha dentro de BiCard, que
  // ignora en silencio el filtro si su dataset no tiene ese campo). Cascada
  // limitada a 1 nivel a propósito: los widgets filtrados no vuelven a emitir
  // automáticamente por este cambio, solo por un clic directo del usuario.
  const [filtroInteraccion, setFiltroInteraccion] = useState<FiltroGuardable | null>(null);

  function manejarDrillDown(campoId: string, valor: string) {
    setFiltroInteraccion((actual) => (actual?.campoId === campoId && actual.valores[0] === valor ? null : { campoId, valores: [valor] }));
  }

  // Gobernanza: registra "vio" la primera vez que se abre esta vista guardada
  // en la sesión del navegador (throttle en sessionStorage — no en cada
  // render/cambio de breakpoint, solo la primera vez por pestaña).
  useEffect(() => {
    if (vistaActivaId === TEMPORAL) return;
    const clave = `bi-vio:vista_dashboard:${vistaActivaId}`;
    if (sessionStorage.getItem(clave)) return;
    sessionStorage.setItem(clave, "1");
    void registrarAccesoBI({ tipoRecurso: "vista_dashboard", accion: "vio", recursoId: vistaActivaId });
  }, [vistaActivaId]);

  function cambiarVista(id: string) {
    setVistaActivaId(id);
    setEditMode(false);
    setFormulario(null);
    setMensaje(null);
    setFiltroInteraccion(null);
    if (id === TEMPORAL) {
      setNombreVista("Vista sugerida");
      setWidgets(WIDGETS_BI_DEFAULT);
      setRolesPrioritarios([]);
      setProyectosPrioritarios([]);
      return;
    }
    const v = vistas.find((v) => v.id === id);
    if (v) {
      setNombreVista(v.nombre);
      setWidgets(v.widgets);
      setRolesPrioritarios(v.rolesPrioritarios ?? []);
      setProyectosPrioritarios(v.proyectosPrioritarios ?? []);
    }
  }

  function handleGuardar() {
    setMensaje(null);
    startTransition(async () => {
      const res = await guardarVistaDashboard({
        id: vistaActivaId !== TEMPORAL ? vistaActivaId : undefined,
        nombre: nombreVista,
        widgets,
        rolesPrioritarios,
        proyectosPrioritarios,
        privada: personal,
      });
      if (res.ok) {
        setMensaje({ tipo: "ok", texto: "Vista guardada." });
        if (res.id) setVistaActivaId(res.id);
        router.refresh();
      } else {
        setMensaje({ tipo: "error", texto: res.error ?? "No se pudo guardar." });
      }
    });
  }

  function handleDuplicar() {
    const nombre = (nombreDuplicado ?? "").trim();
    if (!nombre) return;
    setMensaje(null);
    startTransition(async () => {
      const res = await guardarVistaDashboard({
        nombre,
        widgets,
        rolesPrioritarios,
        proyectosPrioritarios,
        privada: personal,
      });
      if (res.ok && res.id) {
        setNombreDuplicado(null);
        setVistaActivaId(res.id);
        setNombreVista(nombre);
        setRolesPrioritarios(rolesPrioritarios);
        setProyectosPrioritarios(proyectosPrioritarios);
        setMensaje({ tipo: "ok", texto: `Vista duplicada como "${nombre}".` });
        router.refresh();
      } else {
        setMensaje({ tipo: "error", texto: res.error ?? "No se pudo duplicar la vista." });
      }
    });
  }

  function salirDeEdicion() {
    setEditMode(false);
    setFormulario(null);
    cambiarVista(vistaActivaId);
  }

  function handleEliminar() {
    if (vistaActivaId === TEMPORAL) return;
    setMensaje(null);
    startTransition(async () => {
      const res = await eliminarVistaDashboard(vistaActivaId);
      setConfirmarEliminar(false);
      if (res.ok) {
        router.refresh();
        cambiarVista(TEMPORAL);
      } else {
        setMensaje({ tipo: "error", texto: res.error ?? "No se pudo eliminar." });
      }
    });
  }

  function eliminarWidget(id: string) {
    setWidgets((ws) => ws.filter((w) => w.id !== id));
  }

  function guardarWidgetDesdeFormulario(datos: Omit<WidgetDashboardBI, "id" | "layout">) {
    if (formulario && formulario !== "agregar") {
      const { editarId } = formulario;
      setWidgets((ws) => ws.map((w) => (w.id === editarId ? { ...w, ...datos } : w)));
    } else {
      setWidgets((ws) => [
        ...ws,
        { ...datos, id: nuevoIdWidget(), layout: { x: 0, y: Number.MAX_SAFE_INTEGER, w: 4, h: 9 } },
      ]);
    }
    setFormulario(null);
  }

  function handleLayoutChange(actual: Layout, todos: ResponsiveLayouts) {
    if (!editMode) return;
    const referencia = todos.lg ?? actual;
    setWidgets((ws) =>
      ws.map((w) => {
        const item = referencia.find((l) => l.i === w.id);
        return item ? { ...w, layout: { x: item.x, y: item.y, w: item.w, h: item.h } } : w;
      })
    );
  }

  const widgetEditando = formulario && formulario !== "agregar" ? widgets.find((w) => w.id === formulario.editarId) : undefined;
  const interactivo = editMode && breakpoint !== "sm";
  const layouts: ResponsiveLayouts = {
    lg: widgets.map((w) => ({ i: w.id, x: w.layout.x, y: w.layout.y, w: w.layout.w, h: w.layout.h, minW: 2, minH: 4 })),
  };

  const mensajeEl = mensaje && (
    <div
      className="flex items-center gap-2 rounded-md px-3 py-2.5"
      style={{ background: mensaje.tipo === "ok" ? "var(--status-cerrado-bg)" : "var(--status-escena-bg)" }}
      data-no-print
    >
      {mensaje.tipo === "ok" ? <CheckCircle2 size={15} color="var(--color-status-cerrado)" /> : <TriangleAlert size={15} color="var(--color-status-escena)" />}
      <span style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: mensaje.tipo === "ok" ? "var(--color-status-cerrado)" : "var(--color-status-escena)" }}>
        {mensaje.texto}
      </span>
    </div>
  );

  // Nota: el centro (con el div medido por useContainerWidth) se mantiene SIEMPRE en
  // la misma posición del árbol — nunca dentro de un return condicional distinto —
  // para que React no lo desmonte/remonte al entrar o salir de modo edición (eso
  // rompía la medición de ancho y colapsaba la cuadrícula).
  return (
    <div className={`flex flex-col gap-5 ${editMode ? "lg:flex-row lg:items-start" : ""}`}>
      <div className={editMode ? "order-2 min-w-0 flex-1 lg:order-1" : "min-w-0"}>
        {!editMode && (
          <div className="mb-5 flex flex-wrap items-center gap-2" data-no-print>
            <select value={vistaActivaId} onChange={(e) => cambiarVista(e.target.value)} style={{ ...fieldStyle, minWidth: 220 }}>
              {vistas.length === 0 && <option value={TEMPORAL}>Vista sugerida (sin guardar)</option>}
              {vistas.map((v) => (
                <option key={v.id} value={v.id}>{v.nombre}</option>
              ))}
              {vistas.length > 0 && <option value={TEMPORAL}>+ Vista sugerida (sin guardar)</option>}
            </select>
            <div className="flex flex-wrap items-center gap-2 ml-auto">
              {puedeEditar && (
                <button
                  onClick={() => setEditMode(true)}
                  className="flex items-center gap-1.5 rounded-md px-3 h-9"
                  style={{ background: "var(--panel-bg)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}
                >
                  <Pencil size={13} /> Editar dashboard
                </button>
              )}
            </div>
          </div>
        )}

        {!editMode && mensajeEl && <div className="mb-5">{mensajeEl}</div>}

        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 style={{ fontFamily: "var(--font)", fontSize: "var(--text-xl)", fontWeight: 700, color: "var(--sidebar-text-active)" }}>
              {nombreVista}
            </h2>
            {(rolesPrioritarios.length > 0 || proyectosPrioritarios.length > 0) && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5" data-no-print>
                <span style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>
                  Prioritario para:
                </span>
                {rolesPrioritarios.map((r) => (
                  <span
                    key={r}
                    className="rounded-full px-2 py-0.5"
                    style={{ background: "var(--chip)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)" }}
                  >
                    Rol: {r}
                  </span>
                ))}
                {proyectosPrioritarios.map((pid) => {
                  const pNombre = proyectosDisponibles.find((p) => p.id === pid)?.nombre ?? pid;
                  return (
                    <span
                      key={pid}
                      className="rounded-full px-2 py-0.5"
                      style={{ background: "var(--chip)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)" }}
                    >
                      Proyecto: {pNombre}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
          {editMode && (
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2" data-no-print>
              <span className="rounded-full px-2.5 py-1" style={{ background: "var(--status-revision-bg)", color: "var(--color-status-revision)", fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", fontWeight: 600 }}>
                Editando
              </span>
              <button
                onClick={() => setNombreDuplicado(`${nombreVista} (copia)`)}
                disabled={pending}
                className="flex items-center gap-1.5 rounded-md px-3 h-9 disabled:opacity-60"
                style={{ background: "var(--chip)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}
                title="Crear una copia de esta vista con otro nombre"
              >
                <Copy size={13} /> Duplicar vista
              </button>
              {vistaActivaId !== TEMPORAL && (
                <button
                  onClick={() => setConfirmarEliminar(true)}
                  disabled={pending}
                  className="flex items-center gap-1.5 rounded-md px-3 h-9 disabled:opacity-60"
                  style={{ background: "var(--status-escena-bg)", color: "var(--color-status-escena)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}
                >
                  <Trash2 size={13} /> Eliminar vista
                </button>
              )}
              <button
                onClick={salirDeEdicion}
                className="flex items-center gap-1.5 rounded-md px-3 h-9"
                style={{ background: "var(--panel-bg)", color: "var(--sidebar-text-active)", border: "1px solid var(--field-border)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}
                title="Salir de edición sin guardar los cambios pendientes"
              >
                <X size={13} /> Cerrar edición
              </button>
            </div>
          )}
        </div>

        {editMode && (
          <p className="mb-3" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text)" }} data-no-print>
            Arrastra un widget desde su título para moverlo, o desde la esquina inferior derecha para cambiar su tamaño. Los cambios se ven aquí al instante.
          </p>
        )}

        {filtroInteraccion && (
          <div className="mb-3 flex items-center gap-2" data-no-print>
            <span
              className="flex items-center gap-2 rounded-full px-3 py-1.5"
              style={{ background: "var(--color-primary)", color: "white", fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", fontWeight: 600 }}
            >
              Filtro activo: {filtroInteraccion.campoId} = {filtroInteraccion.valores[0]}
              <button type="button" onClick={() => setFiltroInteraccion(null)} className="flex items-center" aria-label="Quitar filtro">
                <X size={12} />
              </button>
            </span>
          </div>
        )}

        <div ref={containerRef}>
          {mounted && (
            <Responsive
              layouts={layouts}
              breakpoints={BREAKPOINTS}
              cols={COLS}
              width={width}
              rowHeight={32}
              margin={[16, 16]}
              containerPadding={[0, 0]}
              dragConfig={{ enabled: interactivo, handle: ".bi-drag-handle" }}
              resizeConfig={{ enabled: interactivo }}
              onBreakpointChange={(bp) => setBreakpoint(bp as keyof typeof BREAKPOINTS)}
              onLayoutChange={handleLayoutChange}
            >
              {widgets.map((w) => (
                <div key={w.id}>
                  {w.tipoWidget === "tabla_filas" ? (
                    <BiCardTablaFilas
                      label={w.label}
                      dataset={w.dataset}
                      columnas={w.columnas ?? []}
                      filtros={w.filtros}
                      proyectoIds={w.proyectoIds}
                      reglasColor={w.reglasColor}
                      editMode={editMode}
                      onEditar={() => setFormulario({ editarId: w.id })}
                      onEliminar={() => eliminarWidget(w.id)}
                    />
                  ) : (
                    <BiCard
                      label={w.label}
                      dataset={w.dataset}
                      ejeX={w.ejeX}
                      ejeY={w.ejeY}
                      agregacion={w.agregacion}
                      tipoGrafica={w.tipoGrafica}
                      ejeSplit={w.ejeSplit}
                      ejeMeta={w.ejeMeta}
                      filtros={w.filtros}
                      proyectoIds={w.proyectoIds}
                      orden={w.orden}
                      limite={w.limite}
                      orientacion={w.orientacion}
                      colorimetria={w.colorimetria}
                      reglasColor={w.reglasColor}
                      vistaPreferida={w.vistaPreferida}
                      editMode={editMode}
                      onEditar={() => setFormulario({ editarId: w.id })}
                      onEliminar={() => eliminarWidget(w.id)}
                      emiteFiltro={w.emiteFiltro}
                      escuchaFiltro={w.escuchaFiltro}
                      filtroInteraccion={filtroInteraccion}
                      onCategoriaClick={manejarDrillDown}
                    />
                  )}
                </div>
              ))}
            </Responsive>
          )}
        </div>
      </div>

      {editMode && (
        <aside className="order-1 w-full shrink-0 lg:order-2 lg:w-96 lg:sticky lg:top-4 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto" data-no-print>
          <div className="flex flex-col gap-4 rounded-xl p-5" style={panelStyle}>
            <div>
              <label style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", fontWeight: 600, color: "var(--sidebar-text)", textTransform: "uppercase", letterSpacing: "0.03em", display: "block", marginBottom: 6 }}>
                Nombre de la vista
              </label>
              <input value={nombreVista} onChange={(e) => setNombreVista(e.target.value)} placeholder="Nombre de la vista" style={{ ...fieldStyle, width: "100%" }} />
            </div>

            {!personal && <div className="flex flex-col gap-3 rounded-lg p-3" style={{ background: "var(--field-bg)", border: "1px solid var(--field-border)" }}>
              <div>
                <span style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", fontWeight: 700, color: "var(--sidebar-text-active)", display: "block" }}>
                  Prioridad de visualización
                </span>
                <p style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)", marginTop: 2 }}>
                  Aparecerá como primer dashboard para los perfiles o proyectos seleccionados (sin ocultar los demás).
                </p>
              </div>

              <div>
                <label style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", fontWeight: 600, color: "var(--sidebar-text)", textTransform: "uppercase", letterSpacing: "0.03em", display: "block", marginBottom: 4 }}>
                  Perfiles / Roles prioritarios
                </label>
                <div className="flex max-h-32 flex-col gap-1 overflow-y-auto rounded-md p-2" style={{ background: "var(--panel-bg)", border: "1px solid var(--field-border)" }}>
                  {rolesDisponibles.length === 0 && (
                    <span style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>No hay roles registrados.</span>
                  )}
                  {rolesDisponibles.map((r) => {
                    const checked = rolesPrioritarios.includes(r.nombre);
                    return (
                      <label key={r.id} className="flex items-center gap-2 cursor-pointer select-none" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text-active)" }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const m = e.target.checked;
                            setRolesPrioritarios((prev) => (m ? [...prev, r.nombre] : prev.filter((x) => x !== r.nombre)));
                          }}
                        />
                        {r.nombre}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", fontWeight: 600, color: "var(--sidebar-text)", textTransform: "uppercase", letterSpacing: "0.03em", display: "block", marginBottom: 4 }}>
                  Proyectos prioritarios
                </label>
                <div className="flex max-h-32 flex-col gap-1 overflow-y-auto rounded-md p-2" style={{ background: "var(--panel-bg)", border: "1px solid var(--field-border)" }}>
                  {proyectosDisponibles.length === 0 && (
                    <span style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>No hay proyectos disponibles.</span>
                  )}
                  {proyectosDisponibles.map((p) => {
                    const checked = proyectosPrioritarios.includes(p.id);
                    return (
                      <label key={p.id} className="flex items-center gap-2 cursor-pointer select-none" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text-active)" }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const m = e.target.checked;
                            setProyectosPrioritarios((prev) => (m ? [...prev, p.id] : prev.filter((x) => x !== p.id)));
                          }}
                        />
                        {p.nombre}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>}

            <div className="flex flex-col gap-2">
              <button
                onClick={handleGuardar}
                disabled={pending}
                className="flex items-center justify-center gap-1.5 rounded-md px-3 h-9 disabled:opacity-60"
                style={{ background: "var(--color-primary)", color: "#fff", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}
              >
                <Save size={13} /> {vistaActivaId === TEMPORAL ? "Guardar" : "Guardar cambios"}
              </button>
            </div>

            {mensajeEl}

            <hr style={{ border: "none", borderTop: "1px solid var(--field-border)" }} />

            {formulario ? (
              <BiAgregarWidget
                compacto
                valorInicial={
                  widgetEditando
                    ? {
                        label: widgetEditando.label,
                        combinacion: {
                          datasetId: widgetEditando.dataset,
                          ejeX: widgetEditando.ejeX,
                          ejeY: widgetEditando.ejeY,
                          agregacion: widgetEditando.agregacion,
                          tipoGrafica: widgetEditando.tipoGrafica,
                          ejeSplit: widgetEditando.ejeSplit,
                          ejeMeta: widgetEditando.ejeMeta,
                          orden: widgetEditando.orden,
                          limite: widgetEditando.limite,
                          orientacion: widgetEditando.orientacion,
                          colorimetria: widgetEditando.colorimetria,
                          reglasColor: widgetEditando.reglasColor,
                          vistaPreferida: widgetEditando.vistaPreferida,
                          filtros: widgetEditando.filtros,
                          proyectoIds: widgetEditando.proyectoIds,
                        },
                        tipoWidget: widgetEditando.tipoWidget,
                        columnas: widgetEditando.columnas,
                        emiteFiltro: widgetEditando.emiteFiltro,
                        escuchaFiltro: widgetEditando.escuchaFiltro,
                      }
                    : undefined
                }
                onGuardar={guardarWidgetDesdeFormulario}
                onCancelar={() => setFormulario(null)}
                proyectosDisponibles={proyectosDisponibles}
              />
            ) : (
              <button
                onClick={() => setFormulario("agregar")}
                className="flex items-center justify-center gap-1.5 rounded-md px-3 h-9"
                style={{ background: "var(--chip)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}
              >
                <Plus size={13} /> Agregar combinación
              </button>
            )}
          </div>
        </aside>
      )}

      {confirmarEliminar && (
        <Modal title="Eliminar vista" onClose={() => setConfirmarEliminar(false)} maxWidth={420}>
          <p style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text-active)" }}>
            ¿Seguro que quieres eliminar la vista <strong>{nombreVista}</strong>? Esta acción no se puede deshacer.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button
              onClick={() => setConfirmarEliminar(false)}
              className="rounded-md px-3 h-9"
              style={{ background: "var(--chip)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}
            >
              Cancelar
            </button>
            <button
              onClick={handleEliminar}
              disabled={pending}
              className="flex items-center gap-1.5 rounded-md px-3 h-9 disabled:opacity-60"
              style={{ background: "var(--color-status-escena)", color: "#fff", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}
            >
              <Trash2 size={13} /> {pending ? "Eliminando…" : "Sí, eliminar"}
            </button>
          </div>
        </Modal>
      )}

      {nombreDuplicado !== null && (
        <Modal title="Duplicar vista" onClose={() => setNombreDuplicado(null)} maxWidth={420}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleDuplicar();
            }}
          >
            <label style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", fontWeight: 600, color: "var(--sidebar-text)", textTransform: "uppercase", letterSpacing: "0.03em", display: "block", marginBottom: 6 }}>
              Nombre de la nueva vista
            </label>
            <input
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              value={nombreDuplicado}
              onChange={(e) => setNombreDuplicado(e.target.value)}
              maxLength={120}
              style={{ ...fieldStyle, width: "100%" }}
            />
            <p className="mt-2" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>
              Se copia la vista tal como la ves ahora, incluidos los cambios sin guardar. La original no se modifica.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNombreDuplicado(null)}
                className="rounded-md px-3 h-9"
                style={{ background: "var(--chip)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={pending || !nombreDuplicado.trim()}
                className="flex items-center gap-1.5 rounded-md px-3 h-9 disabled:opacity-60"
                style={{ background: "var(--color-primary)", color: "#fff", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}
              >
                <Copy size={13} /> {pending ? "Duplicando…" : "Duplicar"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
