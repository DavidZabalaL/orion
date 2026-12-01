"use client";

// Pestaña "Asistente" de Dashboards: arma un cruce del Comparador en 3 pasos
// (¿de quién?, ¿contra qué?, ¿qué periodo?) sin hablar de datasets ni
// agregaciones. La lógica pura vive en src/lib/bi/asistente-nl.ts.
import { useState, useTransition } from "react";
import { Play, Plus, Save, X } from "lucide-react";
import { PreguntaNatural } from "@/components/bi/pregunta-natural";
import { fieldStyle, labelStyle, type ProyectoDisponible } from "@/components/bi/selectores-combinacion";
import { ResultadoAsistente, textoSecundario, tarjeta, chip, type Calculado } from "@/components/bi/asistente-resultado";
import { ZONA_HORARIA_MX } from "@/lib/timezone";
import { ATAJO_LABEL, MAX_ECONOMICOS, MAX_METRICAS, etiquetaRango, nombreMetrica, type AtajoPeriodo, type ConfigComparador } from "@/lib/bi/comparador-tipos";
import { METRICAS_ASISTENTE, PREGUNTAS_ARMADAS, obtenerMetricaAsistente, type FilasAsistente, type GrupoMetricaAsistente, type PreguntaArmada } from "@/lib/bi/asistente-catalogo";
import { PASOS_INICIALES, COMPARAR_LABEL, armarConfig, interpretarPregunta, normalizar, pasosDesdeConfig, periodosDe, rangoValido, type CompararContra, type PasosAsistente } from "@/lib/bi/asistente-nl";
import { compararPeriodos } from "@/app/(app)/dashboards/comparador-actions";
import { guardarVistaAsistente, eliminarVistaAsistente, type VistaAsistente } from "@/app/(app)/dashboards/asistente-actions";

export type UnidadSeleccionable = { numeroEconomico: string; proyectoId: string | null; marca: string; unidadModelo: string };

const ATAJOS_BASE: AtajoPeriodo[] = ["mes_actual", "mes_anterior", "trimestre_actual", "trimestre_anterior", "anio_actual", "anio_anterior"];
const GRUPOS: GrupoMetricaAsistente[] = ["Costos", "Operación", "Cruces"];
const textoNormal: React.CSSProperties = { fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text-active)" };

/** "YYYY-MM-DD" de hoy en México, sin importar la zona del navegador. */
function hoyMx(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: ZONA_HORARIA_MX });
}

const botonOpcion = (activo: boolean): React.CSSProperties => ({
  height: "var(--h-md)",
  background: activo ? "var(--color-primary)" : "var(--field-bg)",
  color: activo ? "#fff" : "var(--sidebar-text)",
  fontFamily: "var(--font-ui)",
  fontSize: "var(--text-sm)",
});

export function AsistenteCruce({
  proyectosDisponibles,
  unidadesDisponibles,
  vistasGuardadas,
}: {
  proyectosDisponibles: ProyectoDisponible[];
  unidadesDisponibles: UnidadSeleccionable[];
  vistasGuardadas: VistaAsistente[];
}) {
  const [hoy] = useState(hoyMx);
  const [pasos, setPasos] = useState<PasosAsistente>(PASOS_INICIALES);
  const [entendi, setEntendi] = useState<{ ok: boolean; texto: string } | null>(null);
  const [avisoUnidades, setAvisoUnidades] = useState<string | null>(null);
  const [calculado, setCalculado] = useState<(Calculado & { n: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, startTransition] = useTransition();
  const [vistas, setVistas] = useState(vistasGuardadas);
  const [vistaId, setVistaId] = useState("");
  const [nombre, setNombre] = useState("");
  const [avisoGuardado, setAvisoGuardado] = useState<{ ok: boolean; texto: string } | null>(null);
  const [guardando, startGuardado] = useTransition();

  const actualizar = (cambios: Partial<PasosAsistente>) => setPasos((p) => ({ ...p, ...cambios }));
  const periodos = periodosDe(pasos, hoy);
  const periodoInvalido = !rangoValido(periodos[0]);
  const totalMetricas = pasos.metricaIds.length + pasos.adHoc.length;
  const unidadesVisibles = unidadesDisponibles.filter(
    (u) => pasos.proyectoIds.length === 0 || (u.proyectoId !== null && pasos.proyectoIds.includes(u.proyectoId)) || pasos.economicos.includes(u.numeroEconomico)
  );

  function ejecutar(config: ConfigComparador) {
    setError(null);
    startTransition(async () => {
      const r = await compararPeriodos(config);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      // `n` cambia en cada cálculo para reiniciar orden, vista y tendencias del resultado anterior.
      setCalculado((prev) => ({ resultados: r.resultados, config, n: (prev?.n ?? 0) + 1 }));
    });
  }

  function cambiarFilas(filas: FilasAsistente) {
    actualizar({ filas, metricaIds: filas === "unidad" ? pasos.metricaIds.filter((id) => !obtenerMetricaAsistente(id)?.soloProyecto) : pasos.metricaIds });
  }

  function agregarUnidadesDeProyectos() {
    const nuevas = unidadesDisponibles.filter((u) => u.proyectoId !== null && pasos.proyectoIds.includes(u.proyectoId) && !pasos.economicos.includes(u.numeroEconomico)).map((u) => u.numeroEconomico);
    const caben = nuevas.slice(0, Math.max(0, MAX_ECONOMICOS - pasos.economicos.length));
    actualizar({ economicos: [...pasos.economicos, ...caben] });
    setAvisoUnidades(caben.length < nuevas.length ? `Se agregaron ${caben.length} de ${nuevas.length}: el tope es ${MAX_ECONOMICOS} unidades.` : null);
  }

  function aplicarPregunta(q: PreguntaArmada) {
    const contra = q.compararContra === "periodo_anterior" || q.compararContra === "mismo_periodo_anio_anterior" ? q.compararContra : "";
    const siguiente: PasosAsistente = { ...pasos, filas: q.filas, metricaIds: q.metricas, adHoc: [], periodo: { desde: "", hasta: "", atajo: q.periodo }, compararContra: contra };
    setPasos(siguiente);
    setEntendi(null);
    setVistaId("");
    ejecutar(armarConfig(siguiente, hoy));
  }

  function abrirVista(v: VistaAsistente) {
    const p = pasosDesdeConfig(v.config);
    setPasos(p);
    setVistaId(v.id);
    setNombre(v.nombre);
    setEntendi(null);
    setAvisoGuardado(null);
    ejecutar(armarConfig(p, hoy));
  }

  function guardar() {
    if (!calculado) return;
    // Con el mismo nombre se actualiza la vista abierta; con otro se guarda como nueva.
    const abierta = vistas.find((v) => v.id === vistaId);
    const id = abierta && abierta.nombre === nombre.trim() ? abierta.id : undefined;
    startGuardado(async () => {
      const r = await guardarVistaAsistente({ id, nombre, config: calculado.config });
      if (!r.ok) {
        setAvisoGuardado({ ok: false, texto: r.error });
        return;
      }
      setVistas((prev) => [...prev.filter((v) => v.id !== r.vista.id), r.vista].sort((a, b) => a.nombre.localeCompare(b.nombre)));
      setVistaId(r.vista.id);
      setNombre(r.vista.nombre);
      setAvisoGuardado({ ok: true, texto: id ? "Cambios guardados." : "Vista guardada en «Mis vistas»." });
    });
  }

  function eliminar(v: VistaAsistente) {
    if (!confirm(`¿Eliminar la vista "${v.nombre}"? No se puede deshacer.`)) return;
    startGuardado(async () => {
      const r = await eliminarVistaAsistente(v.id);
      if (!r.ok) {
        setAvisoGuardado({ ok: false, texto: r.error });
        return;
      }
      setVistas((prev) => prev.filter((x) => x.id !== v.id));
      if (vistaId === v.id) setVistaId("");
      setAvisoGuardado({ ok: true, texto: "Vista eliminada." });
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 rounded-xl p-4" style={tarjeta}>
        <PreguntaNatural
          onInterpretado={(nl) => {
            const r = interpretarPregunta(nl, pasos, proyectosDisponibles);
            if (r.ok) setPasos(r.pasos);
            setEntendi(r.ok ? { ok: true, texto: `${r.entendi} Revisa los pasos y pulsa «Ver resultado».` } : { ok: false, texto: r.mensaje });
          }}
        />
        {entendi && (
          <p role="status" className="rounded-md px-3 py-2" style={{ ...textoNormal, background: "var(--chip)", color: entendi.ok ? "var(--sidebar-text-active)" : "var(--color-error)" }}>
            {entendi.texto}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <span style={textoSecundario}>Preguntas frecuentes:</span>
          {PREGUNTAS_ARMADAS.map((q) => (
            <button key={q.pregunta} type="button" disabled={pendiente} onClick={() => aplicarPregunta(q)} className="rounded-full px-3 py-1 disabled:opacity-50" style={{ ...chip, border: "1px solid var(--field-border)" }}>
              {q.pregunta}
            </button>
          ))}
        </div>
        {vistas.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span style={textoSecundario}>Mis vistas:</span>
            <ul className="flex flex-wrap gap-2">
              {vistas.map((v) => (
                <li key={v.id} className="flex items-center gap-1 rounded-full py-1 pl-3 pr-1" style={{ ...chip, border: `1px solid ${v.id === vistaId ? "var(--color-primary)" : "var(--field-border)"}` }}>
                  <button type="button" disabled={pendiente} onClick={() => abrirVista(v)} aria-current={v.id === vistaId || undefined} className="disabled:opacity-50">
                    {v.nombre}
                  </button>
                  <button type="button" disabled={guardando} onClick={() => eliminar(v)} aria-label={`Eliminar la vista ${v.nombre}`} className="rounded-full p-0.5 disabled:opacity-50">
                    <X size={12} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Paso numero={1} titulo="¿De quién?">
          <div>
            <span id="asistente-filas" style={labelStyle}>
              Ver filas por
            </span>
            <div className="flex gap-1.5" role="group" aria-labelledby="asistente-filas">
              {(["proyecto", "unidad"] as const).map((f) => (
                <button key={f} type="button" aria-pressed={pasos.filas === f} onClick={() => cambiarFilas(f)} className="rounded-md px-3" style={botonOpcion(pasos.filas === f)}>
                  {f === "proyecto" ? "Proyecto" : "Unidad"}
                </button>
              ))}
            </div>
          </div>
          <ListaSeleccion
            id="asistente-proyectos"
            etiqueta="Proyectos"
            opciones={proyectosDisponibles.map((p) => ({ id: p.id, label: p.nombre }))}
            seleccion={pasos.proyectoIds}
            onChange={(proyectoIds) => actualizar({ proyectoIds })}
            vacio="No tienes proyectos asignados."
          />
          {pasos.filas === "unidad" && (
            <>
              <ListaSeleccion
                id="asistente-unidades"
                etiqueta="Unidades"
                max={MAX_ECONOMICOS}
                opciones={unidadesVisibles.map((u) => ({ id: u.numeroEconomico, label: u.numeroEconomico, detalle: `${u.marca} ${u.unidadModelo}`.trim() }))}
                seleccion={pasos.economicos}
                onChange={(economicos) => {
                  actualizar({ economicos });
                  setAvisoUnidades(null);
                }}
                vacio="No hay unidades en esos proyectos."
              />
              <button
                type="button"
                onClick={agregarUnidadesDeProyectos}
                disabled={pasos.proyectoIds.length === 0 || pasos.economicos.length >= MAX_ECONOMICOS}
                className="flex w-fit items-center gap-1.5 rounded-md px-3 py-1.5 disabled:opacity-50"
                style={chip}
              >
                <Plus size={13} aria-hidden /> Agregar las unidades de los proyectos elegidos
              </button>
              {avisoUnidades && (
                <p role="status" style={textoSecundario}>
                  {avisoUnidades}
                </p>
              )}
              <p style={textoSecundario}>Sin unidades elegidas se muestran las de los proyectos elegidos (hasta {MAX_ECONOMICOS}, las de mayor valor en la primera métrica).</p>
            </>
          )}
        </Paso>

        <Paso numero={2} titulo="¿Contra qué?">
          <p style={textoSecundario}>
            Elige hasta {MAX_METRICAS} ({totalMetricas}/{MAX_METRICAS}).
          </p>
          {GRUPOS.map((g) => (
            <fieldset key={g} className="flex flex-col gap-1">
              <legend style={labelStyle}>{g}</legend>
              {METRICAS_ASISTENTE.filter((m) => m.grupo === g).map((m) => {
                const marcada = pasos.metricaIds.includes(m.id);
                const bloqueada = !!m.soloProyecto && pasos.filas === "unidad";
                return (
                  <label key={m.id} className="flex items-start gap-2 py-0.5" style={{ ...textoNormal, opacity: bloqueada ? 0.6 : 1 }}>
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={marcada}
                      disabled={bloqueada || (!marcada && totalMetricas >= MAX_METRICAS)}
                      aria-describedby={`asistente-desc-${m.id}`}
                      onChange={(e) => actualizar({ metricaIds: e.target.checked ? [...pasos.metricaIds, m.id] : pasos.metricaIds.filter((id) => id !== m.id) })}
                    />
                    <span>
                      {m.metrica.nombre}
                      <span id={`asistente-desc-${m.id}`} className="block" style={textoSecundario}>
                        {bloqueada ? "Solo con filas por proyecto: esta fuente no se lleva por unidad." : m.descripcion}
                      </span>
                    </span>
                  </label>
                );
              })}
            </fieldset>
          ))}
          {pasos.adHoc.length > 0 && (
            <div>
              <span style={labelStyle}>De tu pregunta</span>
              <ul className="flex flex-wrap gap-2">
                {pasos.adHoc.map((m, i) => (
                  <li key={i} className="flex items-center gap-1.5 rounded-full py-1 pl-3 pr-1.5" style={chip}>
                    {nombreMetrica(m)}
                    <button type="button" aria-label={`Quitar ${nombreMetrica(m)}`} onClick={() => actualizar({ adHoc: pasos.adHoc.filter((_, j) => j !== i) })} className="rounded-full p-0.5">
                      <X size={12} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Paso>

        <Paso numero={3} titulo="¿Qué periodo?">
          <div>
            <label htmlFor="asistente-periodo" style={labelStyle}>
              Periodo
            </label>
            <select
              id="asistente-periodo"
              value={pasos.periodo.atajo ?? ""}
              // A "Personalizado" se pasa con las fechas que ya se veían, para solo ajustarlas.
              onChange={(e) => actualizar({ periodo: e.target.value ? { desde: "", hasta: "", atajo: e.target.value as AtajoPeriodo } : { desde: periodos[0].desde, hasta: periodos[0].hasta } })}
              style={fieldStyle}
            >
              {ATAJOS_BASE.map((a) => (
                <option key={a} value={a}>
                  {ATAJO_LABEL[a]}
                </option>
              ))}
              <option value="">Personalizado</option>
            </select>
          </div>
          {!pasos.periodo.atajo && (
            <div className="grid grid-cols-2 gap-2">
              {(["desde", "hasta"] as const).map((campo) => (
                <div key={campo}>
                  <label htmlFor={`asistente-${campo}`} style={labelStyle}>
                    {campo === "desde" ? "Desde" : "Hasta"}
                  </label>
                  <input
                    id={`asistente-${campo}`}
                    type="date"
                    value={pasos.periodo[campo]}
                    onChange={(e) => actualizar({ periodo: { desde: pasos.periodo.desde, hasta: pasos.periodo.hasta, [campo]: e.target.value } })}
                    style={fieldStyle}
                  />
                </div>
              ))}
            </div>
          )}
          <p style={periodoInvalido ? { ...textoSecundario, color: "var(--color-error)" } : textoSecundario}>
            {periodoInvalido ? "Elige «desde» y «hasta» (desde anterior o igual a hasta)." : etiquetaRango(periodos[0])}
          </p>
          <div>
            <label htmlFor="asistente-comparar" style={labelStyle}>
              Comparar contra
            </label>
            <select id="asistente-comparar" value={pasos.compararContra} onChange={(e) => actualizar({ compararContra: e.target.value as CompararContra })} style={fieldStyle}>
              {(Object.keys(COMPARAR_LABEL) as CompararContra[]).map((c) => (
                <option key={c} value={c}>
                  {COMPARAR_LABEL[c]}
                </option>
              ))}
            </select>
          </div>
          {periodos[1] && <p style={textoSecundario}>{etiquetaRango(periodos[1])}</p>}
        </Paso>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => ejecutar(armarConfig(pasos, hoy))}
          disabled={pendiente || totalMetricas === 0 || periodoInvalido}
          className="flex items-center justify-center gap-2 rounded-md px-5 disabled:opacity-50"
          style={{ height: "var(--h-md)", background: "var(--color-primary)", color: "#fff", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600 }}
        >
          <Play size={14} aria-hidden /> {pendiente ? "Calculando…" : "Ver resultado"}
        </button>
        {totalMetricas === 0 && <span style={textoSecundario}>Elige al menos una métrica en el paso 2.</span>}
        {error && (
          <p role="alert" style={{ ...textoSecundario, color: "var(--color-error)" }}>
            {error}
          </p>
        )}
      </div>

      {calculado && (
        <>
          <ResultadoAsistente
            key={calculado.n}
            calculado={calculado}
            hoy={hoy}
            proyectosDisponibles={proyectosDisponibles}
            economicosConFicha={unidadesDisponibles.map((u) => u.numeroEconomico)}
          />
          <div className="flex flex-wrap items-end gap-2 rounded-xl p-4" style={tarjeta}>
            <div className="min-w-[200px] flex-1">
              <label htmlFor="asistente-nombre-vista" style={labelStyle}>
                Guardar esta vista
              </label>
              <input id="asistente-nombre-vista" value={nombre} maxLength={120} onChange={(e) => setNombre(e.target.value)} placeholder="Ej. Costo por km de Tamaulipas" style={fieldStyle} />
            </div>
            <button
              type="button"
              onClick={guardar}
              disabled={guardando || !nombre.trim()}
              className="flex items-center gap-1.5 rounded-md px-3 disabled:opacity-50"
              style={{ ...chip, height: "var(--h-md)", fontSize: "var(--text-sm)" }}
            >
              <Save size={14} aria-hidden /> {vistas.find((v) => v.id === vistaId)?.nombre === nombre.trim() ? "Guardar cambios" : "Guardar"}
            </button>
            <p className="w-full" style={textoSecundario}>
              Solo tú la ves. Los periodos como «Mes anterior» se recorren solos cada vez que la abres.
            </p>
            {avisoGuardado && (
              <p role="status" className="w-full" style={{ ...textoSecundario, color: avisoGuardado.ok ? "var(--sidebar-text)" : "var(--color-error)" }}>
                {avisoGuardado.texto}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Paso({ numero, titulo, children }: { numero: number; titulo: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`asistente-paso-${numero}`} className="flex flex-col gap-3 rounded-xl p-4" style={tarjeta}>
      <h3 id={`asistente-paso-${numero}`} className="flex items-center gap-2" style={{ fontFamily: "var(--font)", fontSize: "var(--text-base)", fontWeight: 600, color: "var(--sidebar-text-active)" }}>
        <span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full" style={{ background: "var(--color-primary)", color: "#fff", fontSize: "var(--text-xs)" }}>
          {numero}
        </span>
        {titulo}
      </h3>
      {children}
    </section>
  );
}

/** Multiselección con búsqueda (sin selección = todos). */
function ListaSeleccion({
  id,
  etiqueta,
  opciones,
  seleccion,
  onChange,
  max,
  vacio,
}: {
  id: string;
  etiqueta: string;
  opciones: { id: string; label: string; detalle?: string }[];
  seleccion: string[];
  onChange: (ids: string[]) => void;
  max?: number;
  vacio: string;
}) {
  const [busqueda, setBusqueda] = useState("");
  const q = normalizar(busqueda);
  const visibles = q ? opciones.filter((o) => normalizar(`${o.label} ${o.detalle ?? ""}`).includes(q)) : opciones;
  const lleno = max !== undefined && seleccion.length >= max;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`${id}-buscar`} style={{ ...labelStyle, marginBottom: 0 }}>
        {etiqueta} ({seleccion.length === 0 ? "todos" : `${seleccion.length}${max ? `/${max}` : ""} elegidos`})
      </label>
      <input id={`${id}-buscar`} type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar…" style={fieldStyle} />
      <div role="group" aria-label={etiqueta} className="flex max-h-44 flex-col gap-1 overflow-y-auto rounded-md p-2" style={{ background: "var(--field-bg)", border: "1px solid var(--field-border)" }}>
        {visibles.length === 0 && <span style={textoSecundario}>{opciones.length === 0 ? vacio : "Sin coincidencias."}</span>}
        {visibles.map((o) => {
          const marcado = seleccion.includes(o.id);
          return (
            <label key={o.id} className="flex items-center gap-2" style={textoNormal}>
              <input type="checkbox" checked={marcado} disabled={!marcado && lleno} onChange={(e) => onChange(e.target.checked ? [...seleccion, o.id] : seleccion.filter((s) => s !== o.id))} />
              <span>
                {o.label}
                {o.detalle && <span style={textoSecundario}> · {o.detalle}</span>}
              </span>
            </label>
          );
        })}
      </div>
      {seleccion.length > 0 && (
        <button type="button" onClick={() => onChange([])} className="w-fit" style={{ ...textoSecundario, textDecoration: "underline" }}>
          Quitar selección ({etiqueta.toLowerCase()}: todos)
        </button>
      )}
    </div>
  );
}
