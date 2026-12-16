"use client";

import { useId, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Search, Sparkles } from "lucide-react";
import { CATEGORIA_GASTO_LABEL } from "@/lib/categorias-gasto";
import { TIPO_VEHICULO_LABEL } from "@/lib/estatus";
import { fmtFecha } from "@/lib/formato";
import { formatearValorBI } from "@/lib/bi/formato-valor";
import { colorParaValor, promedioDe } from "@/lib/bi/reglas-color";
import { AGRUPACION_TEMPORAL_LABEL, type CampoExtraResultado } from "@/lib/reportes/campos-extra-tipos";
import { LABEL_MOTIVO, TIPO_SINIESTRO_LABEL, ESTATUS_SINIESTRO_LABEL, ESTATUS_GASTO_LABEL } from "@/lib/reportes/estatus-flota-labels";
import type { SeccionReporteId } from "@/lib/reportes/estatus-flota-secciones";
import type { ApoyoReporteItem, CuadreUnidades, EstatusFlota, FilaProyectoReporte, IndisponibilidadUnidad, OcSinPagarReporte, UnidadReporteItem } from "@/lib/reportes/estatus-flota";
import type { PuntoTendencia } from "@/lib/reportes/reporte-generado";
import { armarInformeDireccion } from "@/lib/reportes/informe-direccion";
import { BarraSegmentada, Delta, GraficaTendencia, LeyendaPartes, Medidor, Pill, useTablero, type Parte, type Tono } from "./graficas";
import { cambioMes, columnasGasto, estadoPresupuesto, fmtMxn, fmtMxnCompacto, fmtNum, fmtPct, fmtValorMes, grupoGasto, totalFilasProyecto, type ColumnasGasto } from "./reglas-reporte";

/**
 * Un bloque (General o un proyecto) de la página pública del reporte, como
 * tablero: KPIs con su cambio contra el reporte anterior, la tendencia de los
 * últimos envíos y un panel visual por sección, en el orden configurado. Las
 * listas (no disponibles, OC, GPS, checklists) se abren al tocar su número.
 * Mismas reglas que el PDF (EstatusFlotaDocument): un solo % de disponibilidad
 * (el SLA), rojo solo si se excede el presupuesto y gris para las no disponibles.
 */

const TZ = "America/Mexico_City";
const FMT_DIA = new Intl.DateTimeFormat("es-MX", { timeZone: TZ, day: "numeric" });
const FMT_MES = new Intl.DateTimeFormat("es-MX", { timeZone: TZ, month: "short" });

/** «7–13 dic» o «30 nov–6 dic»: corto, para el eje de la tendencia y el «vs» de los KPIs. */
const rangoCorto = (p: { desde: Date; hasta: Date }) => {
  const [mesDesde, mesHasta] = [FMT_MES.format(p.desde), FMT_MES.format(p.hasta)];
  return `${FMT_DIA.format(p.desde)}${mesDesde === mesHasta ? "" : ` ${mesDesde}`}–${FMT_DIA.format(p.hasta)} ${mesHasta}`;
};
const plural = (n: number, uno: string, varios: string) => `${fmtNum(n)} ${n === 1 ? uno : varios}`;
/** Pesos completos hasta 999,999; de un millón para arriba, abreviados para que quepan en la tarjeta. */
const mxnCorto = (v: number) => (Math.abs(v) >= 1e6 ? fmtMxnCompacto(v) : fmtMxn(v));
const etiquetaMotivo = (m: keyof typeof LABEL_MOTIVO | "SIN_MOTIVO") => (m === "SIN_MOTIVO" ? "Sin motivo" : LABEL_MOTIVO[m]);
const etiquetaPartida = (c: string) => CATEGORIA_GASTO_LABEL[c] ?? c;
const etiquetaEstatusGasto = (e: string) => ESTATUS_GASTO_LABEL[e as keyof typeof ESTATUS_GASTO_LABEL] ?? e;

// Color por entidad, nunca por rango: cada partida, estatus o tipo conserva su color en todas las vistas.
const COLOR_GRUPO: Record<keyof ColumnasGasto, string> = { gasolina: "var(--s1)", casetas: "var(--s2)", mantenimiento: "var(--s3)", otros: "var(--rl-gris)" };
const ETIQUETA_GRUPO: Record<keyof ColumnasGasto, string> = { gasolina: "Gasolina", casetas: "Casetas", mantenimiento: "Mantenimiento", otros: "Otros" };
const COLOR_ESTATUS_GASTO: Record<string, string> = { PROGRAMADO: "var(--s1)", EN_PROCESO: "var(--s2)", REALIZADO: "var(--s3)", PENDIENTE_DE_PAGO: "var(--s4)", PAGADO: "var(--s5)", CANCELADO: "var(--rl-gris)" };
const TIPOS = ["CAMIONETA", "GRUA", "AUTO", "MOTO", "OTRO"] as const;
type Tipo = (typeof TIPOS)[number];
const COLOR_TIPO: Record<Tipo, string> = { CAMIONETA: "var(--s1)", GRUA: "var(--s2)", AUTO: "var(--s3)", MOTO: "var(--s4)", OTRO: "var(--s5)" };
const TONO_SINIESTRO: Record<string, "alerta" | "info" | "ok" | "neutro"> = { ABIERTO: "alerta", EN_PROCESO: "info", CERRADO: "ok", CERRADO_SIN_INDEMNIZACION: "neutro" };

const partesGasto = (g: ColumnasGasto): Parte[] => (Object.keys(COLOR_GRUPO) as (keyof ColumnasGasto)[]).map((k) => ({ clave: k, etiqueta: ETIQUETA_GRUPO[k], valor: g[k], color: COLOR_GRUPO[k] }));
const partesUnidades = (c: CuadreUnidades): Parte[] => [
  { clave: "disponibles", etiqueta: "Disponibles", valor: c.disponiblesAlCorte, color: "var(--s1)" },
  { clave: "no-disponibles", etiqueta: "No disponibles", valor: c.noDisponiblesAlCorte, color: "var(--rl-gris)" },
];
const partesGps = (c: CuadreUnidades): Parte[] => [
  { clave: "movieron", etiqueta: "Se movieron", valor: c.gpsMovieron, color: "var(--s1)" },
  { clave: "sin-movimiento", etiqueta: "Sin movimiento (menos de 1 km)", valor: c.gpsSinMovimiento, color: "var(--s2)" },
  { clave: "sin-reporte", etiqueta: "Sin reporte GPS", valor: c.gpsSinReporte, color: "var(--rl-gris)" },
];
const partesOc = (o: OcSinPagarReporte): Parte[] => o.porEstatus.map((g) => ({ clave: g.estatus, etiqueta: etiquetaEstatusGasto(g.estatus), valor: g.monto, color: COLOR_ESTATUS_GASTO[g.estatus] ?? "var(--rl-gris)" }));

const tonoPresupuesto = (pct: number | null): Tono => {
  const e = estadoPresupuesto(pct);
  return e === "excedido" ? "excedido" : e === "dentro" ? "ok" : "gris";
};

const normalizar = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
function coincide(q: string, campos: (string | null | undefined)[]) {
  const t = normalizar(q.trim());
  return t === "" || campos.some((c) => c && normalizar(c).includes(t));
}

/** Cambia de pestaña (bloque) desde una tabla: manda el hash, como las pestañas del encabezado. */
function irABloque(id: string) {
  window.location.hash = id;
  window.scrollTo({ top: 0 });
}

// ── Piezas comunes ───────────────────────────────────────────────────────────

function Panel({ titulo, sub, accion, ancho, children }: { titulo: ReactNode; sub?: ReactNode; accion?: ReactNode; ancho?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section className={ancho ? "rl-panel rl-ancho" : "rl-panel"} aria-labelledby={id}>
      <header className="rl-panel-hd">
        <div>
          <h2 id={id}>{titulo}</h2>
          {sub && <p className="rl-sub">{sub}</p>}
        </div>
        {accion}
      </header>
      {children}
    </section>
  );
}

function Vacio({ children }: { children: ReactNode }) {
  return <p className="rl-vacio">{children}</p>;
}

function Segmentos<T extends string>({ opciones, valor, onChange, etiqueta }: { opciones: { id: T; etiqueta: string }[]; valor: T; onChange: (v: T) => void; etiqueta: string }) {
  return (
    <div className="rl-segctl" role="group" aria-label={etiqueta}>
      {opciones.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === valor} onClick={() => onChange(o.id)}>
          {o.etiqueta}
        </button>
      ))}
    </div>
  );
}

function Buscar({ valor, onChange, etiqueta }: { valor: string; onChange: (v: string) => void; etiqueta: string }) {
  return (
    <label className="rl-buscar">
      <Search size={14} aria-hidden />
      <span className="sr-only">{etiqueta}</span>
      <input type="search" name="buscar" value={valor} onChange={(e) => onChange(e.target.value)} placeholder="Buscar…" autoComplete="off" />
    </label>
  );
}

type Paginado = { pagina: number; paginas: number; total: number; porPagina: number; setPagina: (n: number) => void };

function usePagina<T>(items: T[], porPagina: number): Paginado & { visibles: T[] } {
  const [pagina, setPagina] = useState(0);
  const paginas = Math.max(1, Math.ceil(items.length / porPagina));
  // Si un filtro acorta la lista, la página se ajusta sola.
  const actual = Math.min(pagina, paginas - 1);
  return { visibles: items.slice(actual * porPagina, (actual + 1) * porPagina), pagina: actual, paginas, total: items.length, porPagina, setPagina };
}

function Paginacion({ p }: { p: Paginado }) {
  if (p.paginas <= 1) return null;
  const desde = p.pagina * p.porPagina + 1;
  return (
    <nav className="rl-pag" aria-label="Páginas de la tabla">
      <span>
        {fmtNum(desde)}–{fmtNum(Math.min(p.total, desde + p.porPagina - 1))} de {fmtNum(p.total)}
      </span>
      <span className="rl-pag-b">
        <button type="button" className="rl-ico" onClick={() => p.setPagina(p.pagina - 1)} disabled={p.pagina === 0} aria-label="Página anterior">
          <ChevronLeft size={16} aria-hidden />
        </button>
        <span aria-live="polite">
          {p.pagina + 1} / {p.paginas}
        </span>
        <button type="button" className="rl-ico" onClick={() => p.setPagina(p.pagina + 1)} disabled={p.pagina >= p.paginas - 1} aria-label="Página siguiente">
          <ChevronRight size={16} aria-hidden />
        </button>
      </span>
    </nav>
  );
}

type Encabezado = string | { label: string; num: true };
const num = (label: string): Encabezado => ({ label, num: true });

/** Tabla con desplazamiento horizontal en el celular. */
function Tabla({ etiqueta, encabezados, minWidth = 560, children }: { etiqueta: string; encabezados: Encabezado[]; minWidth?: number; children: ReactNode }) {
  return (
    <div className="rl-tabla-wrap" role="region" aria-label={etiqueta} tabIndex={0}>
      <table className="rl-tabla" style={{ minWidth }}>
        <thead>
          <tr>
            {encabezados.map((e) => {
              const { label, num: esNum } = typeof e === "string" ? { label: e, num: false } : e;
              return (
                <th key={label} scope="col" className={esNum ? "num" : undefined}>
                  {label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Unidad({ eco, vehiculo }: { eco: string; vehiculo?: string | null }) {
  return (
    <>
      <span className="rl-eco">{eco}</span>
      {vehiculo && <span className="rl-tenue"> · {vehiculo}</span>}
    </>
  );
}

function TablaUnidades({ filas, columnaDetalle, conProyecto, porPagina = 10 }: { filas: UnidadReporteItem[]; columnaDetalle: string; conProyecto: boolean; porPagina?: number }) {
  const p = usePagina(filas, porPagina);
  return (
    <div className="rl-tabla-blk">
      <Tabla etiqueta={columnaDetalle} minWidth={conProyecto ? 560 : 420} encabezados={["Unidad", ...(conProyecto ? ["Proyecto"] : []), columnaDetalle]}>
        {p.visibles.map((u) => (
          <tr key={u.numeroEconomico}>
            <td>
              <Unidad eco={u.numeroEconomico} vehiculo={u.vehiculo} />
            </td>
            {conProyecto && <td>{u.proyecto ?? "—"}</td>}
            <td>{u.detalle}</td>
          </tr>
        ))}
      </Tabla>
      <Paginacion p={p} />
    </div>
  );
}

/** Las primeras unidades a la vista; la lista completa se abre en la ventana de detalle. */
function VistaPrevia({ filas, titulo, columnaDetalle, vacio, conProyecto, n = 5 }: { filas: UnidadReporteItem[]; titulo: string; columnaDetalle: string; vacio: string; conProyecto: boolean; n?: number }) {
  const { abrir } = useTablero();
  if (filas.length === 0) return <Vacio>{vacio}</Vacio>;
  return (
    <>
      <ul className="rl-lista">
        {filas.slice(0, n).map((u) => (
          <li key={u.numeroEconomico}>
            <span className="rl-eco">{u.numeroEconomico}</span>
            <span>
              {u.detalle}
              {conProyecto && u.proyecto && <span className="rl-tenue"> · {u.proyecto}</span>}
            </span>
          </li>
        ))}
      </ul>
      <button type="button" className="rl-link" onClick={() => abrir(`${titulo} (${fmtNum(filas.length)})`, <TablaUnidades filas={filas} columnaDetalle={columnaDetalle} conProyecto={conProyecto} porPagina={15} />)}>
        {filas.length > n ? `Ver las ${fmtNum(filas.length)}` : "Ver en tabla"}
        <ChevronRight size={14} aria-hidden />
      </button>
    </>
  );
}

/** «a + b = total»: los conteos se leen cuadrados sin conocer la plataforma. */
function Ecuacion({ partes, total }: { partes: { n: number; etiqueta: string; color: string }[]; total: { n: number; etiqueta: string } }) {
  return (
    <p className="rl-ecuacion">
      {partes.map((p, i) => (
        <span key={p.etiqueta}>
          {i > 0 && <span className="rl-tenue">+</span>}
          <i style={{ background: p.color }} aria-hidden />
          <b>{fmtNum(p.n)}</b> {p.etiqueta}
        </span>
      ))}
      <span>
        <span className="rl-tenue">=</span> <b>{fmtNum(total.n)}</b> {total.etiqueta}
      </span>
    </p>
  );
}

/** % del presupuesto: verde hasta 100 %, rojo solo si se excede; sin presupuesto, gris. */
function EstadoPresupuesto({ pct }: { pct: number | null }) {
  const e = estadoPresupuesto(pct);
  if (e === null) return <Pill tono="neutro">Sin presupuesto</Pill>;
  return (
    <Pill tono={e === "excedido" ? "excedido" : "ok"}>
      {e === "excedido" && <AlertTriangle size={11} aria-hidden />}
      {fmtPct(pct)}
      {e === "excedido" && <span className="sr-only"> (excedido)</span>}
    </Pill>
  );
}

function EstatusGasto({ estatus }: { estatus: string }) {
  return (
    <span className="rl-pill rl-pill-neutro">
      <i className="rl-dot" style={{ background: COLOR_ESTATUS_GASTO[estatus] ?? "var(--rl-gris)" }} aria-hidden />
      {etiquetaEstatusGasto(estatus)}
    </span>
  );
}

function LeyendaCompacta({ partes }: { partes: Parte[] }) {
  return (
    <ul className="rl-ley-c">
      {partes.map((p) => (
        <li key={p.clave}>
          <i style={{ background: p.color }} aria-hidden />
          {p.etiqueta}
        </li>
      ))}
    </ul>
  );
}

// ── KPIs ─────────────────────────────────────────────────────────────────────

/** `corto`: la cifra que cabe en la tarjeta; `valor`: la completa de la ventana. */
type FilaMetrica = { proyecto: string; valor: string; corto: string; barra: ReactNode; orden: number };
type PorProyecto = { cab: string; nota: string; filas: FilaMetrica[] };
const ordenarFilas = (filas: FilaMetrica[]) => [...filas].sort((a, b) => b.orden - a.orden);

/** Una cifra por proyecto, de mayor a menor `orden`; el proyecto con datos propios se expande ahí mismo con su detalle. */
function PorProyectoMetrica({ filas, nota, bloquePorProyecto, detalle }: PorProyecto & { bloquePorProyecto: Record<string, string>; detalle: (proyecto: string) => ReactNode }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  return (
    <Panel titulo="Por proyecto" sub={nota}>
      <div className="rl-hbars">
        {ordenarFilas(filas).map((f) => {
            const id = bloquePorProyecto[f.proyecto];
            const expandido = abierto === f.proyecto;
            const cuerpo = (
              <>
                <span className="rl-hbar-n">
                  {id && <ChevronRight size={14} aria-hidden className="rl-hbar-flecha" />}
                  {f.proyecto}
                </span>
                <span>{f.barra}</span>
                <span className="rl-hbar-v">{f.valor}</span>
              </>
            );
            return id ? (
              <div key={f.proyecto}>
                <button type="button" className="rl-hbar" aria-expanded={expandido} onClick={() => setAbierto(expandido ? null : f.proyecto)}>
                  {cuerpo}
                </button>
                {expandido && (
                  <div className="rl-hbar-det">
                    {detalle(f.proyecto)}
                    <button type="button" className="rl-btn" onClick={() => irABloque(id)}>
                      Ver todo {f.proyecto}
                      <ChevronRight size={14} aria-hidden />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div key={f.proyecto} className="rl-hbar">
                {cuerpo}
              </div>
            );
          })}
      </div>
    </Panel>
  );
}

/** Contenido de la ventana de una tarjeta: una pestaña por vista, sin desplazarse entre secciones. */
function DetalleKpi({ pestanas, etiqueta = "Vista del detalle" }: { pestanas: { id: string; etiqueta: string; contenido: ReactNode }[]; etiqueta?: string }) {
  const [sel, setSel] = useState(pestanas[0]?.id ?? "");
  const actual = pestanas.find((p) => p.id === sel) ?? pestanas[0];
  if (!actual) return <Vacio>Sin detalle en este reporte.</Vacio>;
  return (
    <div className="rl-pila">
      {pestanas.length > 1 && <Segmentos etiqueta={etiqueta} opciones={pestanas.map(({ id, etiqueta }) => ({ id, etiqueta }))} valor={actual.id} onChange={setSel} />}
      <div key={actual.id}>{actual.contenido}</div>
    </div>
  );
}

/** Agrupa una lista por proyecto: cantidad y suma de `monto`. */
function contarPorProyecto<T extends { proyecto: string | null }>(items: T[], monto: (x: T) => number = () => 0) {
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

function Kpi({ clave, etiqueta, valor, accion, proyectos, children }: { clave: string; etiqueta: string; valor: string; accion?: { texto: string; alAbrir: () => void }; proyectos?: PorProyecto | null; children: ReactNode }) {
  const cuerpo = (
    <>
      <span className="rl-kpi-l">
        {etiqueta}
        {accion && <ChevronRight size={14} aria-hidden />}
      </span>
      <span className="rl-kpi-v">{valor}</span>
      {children}
      {proyectos && proyectos.filas.length > 0 && (
        <span className="rl-kpi-p">
          <span className="rl-kpi-pc">{proyectos.cab}</span>
          {ordenarFilas(proyectos.filas).map((f) => (
            <span key={f.proyecto} className="rl-kpi-pf">
              <span className="rl-hbar-n" title={f.proyecto}>
                {f.proyecto}
              </span>
              <span className="rl-kpi-pb">{f.barra}</span>
              <b>{f.corto}</b>
            </span>
          ))}
        </span>
      )}
      {accion && <span className="sr-only">. {accion.texto}</span>}
    </>
  );
  return accion ? (
    <button type="button" className="rl-kpi" data-kpi={clave} onClick={accion.alAbrir}>
      {cuerpo}
    </button>
  ) : (
    <div className="rl-kpi">{cuerpo}</div>
  );
}

function Kpis({ d, visibles, previo, conProyecto, bloquePorProyecto, datosProyecto }: { d: EstatusFlota; visibles: Set<SeccionReporteId>; previo: PuntoTendencia | null; conProyecto: boolean; bloquePorProyecto: Record<string, string>; datosProyecto: Record<string, EstatusFlota> }) {
  const { abrir } = useTablero();
  // Cada tarjeta abre una ventana con pestañas: primero su cifra por proyecto, luego sus paneles completos
  // (partida, estatus, motivo…), solo los de secciones visibles.
  const ver = (titulo: string, porProyecto: PorProyecto | null, paneles: [SeccionReporteId, string, (p: PP) => ReactNode][]) => ({
    texto: `Ver detalle: ${titulo}`,
    alAbrir: () =>
      abrir(
        titulo,
        <DetalleKpi
          pestanas={[
            ...(conProyecto && porProyecto && porProyecto.filas.length > 0 ? [{ id: "proyecto", etiqueta: "Por proyecto", contenido: <PorProyectoMetrica {...porProyecto} bloquePorProyecto={bloquePorProyecto} detalle={(proyecto) => detalleProyecto(proyecto, paneles)} /> }] : []),
            ...paneles.filter(([id]) => visibles.has(id)).map(([id, etiqueta, P], i) => ({ id: `${id}-${i}`, etiqueta, contenido: <P d={d} conProyecto={conProyecto} bloquePorProyecto={bloquePorProyecto} datosProyecto={datosProyecto} /> })),
          ]}
        />,
      ),
  });
  // Al expandir un proyecto: las mismas vistas de la tarjeta, con los datos de ese proyecto.
  const detalleProyecto = (proyecto: string, paneles: [SeccionReporteId, string, (p: PP) => ReactNode][]) => {
    const dp = datosProyecto[proyecto];
    if (!dp) return null;
    const ps = paneles.filter(([id, , P]) => visibles.has(id) && P !== PanelPorProyecto);
    return <DetalleKpi etiqueta={`Vista de ${proyecto}`} pestanas={ps.map(([id, etiqueta, P], i) => ({ id: `${id}-${i}`, etiqueta, contenido: <P d={dp} conProyecto={false} bloquePorProyecto={bloquePorProyecto} /> }))} />;
  };
  const fp = d.filasProyecto;
  // Gasto del mes en curso (lo que sigue dirección), por proyecto desde su propio bloque.
  const gastoMesDe = (proyecto: string) => datosProyecto[proyecto] ?? null;
  const maxGasto = Math.max(1, ...fp.map((f) => gastoMesDe(f.proyecto)?.gastoTotalMes ?? 0));
  const unidadesDe = new Map(fp.map((f) => [f.proyecto, f.totalUnidades]));
  const pctDe = (n: number, total: number) => (total > 0 ? (n / total) * 100 : null);
  const c = d.cuadre;
  const contra = previo ? rangoCorto(previo) : undefined;
  const ant = (k: "sla" | "gasto" | "ocMonto" | "diarioPct" | "semanalPct" | "disponibles") => (previo ? previo[k] : undefined);
  const pctAnual = d.presupuestoAnual > 0 ? (d.gastoAcumuladoAnio / d.presupuestoAnual) * 100 : null;
  const tarjetas: ReactNode[] = [];
  const verChecklists = (() => {
    const pend = new Map<string, { di: number; se: number }>();
    for (const [lista, k] of [[d.checklistsPendientes.diarios, "di"], [d.checklistsPendientes.semanales, "se"]] as const)
      for (const x of contarPorProyecto(lista)) pend.set(x.proyecto, { di: 0, se: 0, ...pend.get(x.proyecto), [k]: x.n });
    const filas = [...pend.entries()].map(([proyecto, v]) => ({ proyecto, valor: `${fmtNum(v.di)} diarios · ${fmtNum(v.se)} semanales`, corto: fmtNum(v.di + v.se), barra: <Medidor pct={pctDe(v.di + v.se, unidadesDe.get(proyecto) ?? 0)} tono="gris" />, orden: v.di + v.se }));
    // En la tarjeta, cada checklist con sus propios pendientes; la barra es la proporción de unidades del proyecto.
    const deTipo = (k: "di" | "se", cab: string): PorProyecto => ({ cab, nota: "", filas: [...pend.entries()].filter(([, v]) => v[k] > 0).map(([proyecto, v]) => ({ proyecto, valor: fmtNum(v[k]), corto: fmtNum(v[k]), barra: <Medidor pct={pctDe(v[k], unidadesDe.get(proyecto) ?? 0)} tono="gris" />, orden: v[k] })) });
    return {
      accion: ver("Checklists", { cab: "", nota: "Checklists pendientes por proyecto; la barra es la proporción de sus unidades con algún pendiente.", filas }, [["checklistsPendientes", "Pendientes", PanelChecklists], ["checklistsRealizados", "Realizados", PanelRealizados]]),
      diario: deTipo("di", "Pendientes por proyecto"),
      semanal: deTipo("se", "Pendientes por proyecto"),
    };
  })();
  const enTarjeta = (x: PorProyecto) => (conProyecto ? x : null);

  if (visibles.has("disponibilidad")) {
    const ppDisp: PorProyecto = { cab: "Disponibles por proyecto", nota: "Disponibles al corte entre las unidades activas de cada proyecto; primero los de menor disponibilidad.", filas: fp.map((f) => { const pct = pctDe(f.disponiblesAlCorte, f.totalUnidades); const v = `${fmtNum(f.disponiblesAlCorte)} / ${fmtNum(f.totalUnidades)}`; return { proyecto: f.proyecto, valor: v, corto: v, barra: <Medidor pct={pct} />, orden: -(pct ?? 101) }; }) };
    const ppSla: PorProyecto = { cab: "SLA por proyecto", nota: "Disponibilidad promedio del periodo por proyecto; primero los de SLA más bajo.", filas: fp.map((f) => ({ proyecto: f.proyecto, valor: fmtPct(f.slaPromedio), corto: fmtPct(f.slaPromedio), barra: <Medidor pct={f.slaPromedio} />, orden: -(f.slaPromedio ?? 101) })) };
    tarjetas.push(
      <Kpi
        key="disponibles" clave="disponibles"
        etiqueta="Unidades disponibles"
        valor={`${fmtNum(c.disponiblesAlCorte)} / ${fmtNum(c.activas)}`}
        proyectos={enTarjeta(ppDisp)}
        accion={ver(
          "Unidades disponibles",
          ppDisp,
          [["disponibilidad", "Por motivo", PanelDisponibilidad], ["disponibilidad", "No disponibles", PanelNoDisponibles], ["disponibilidad", "Flota", PanelFlota]],
        )}
      >
        <BarraSegmentada titulo="Unidades al corte" partes={partesUnidades(c)} formato={fmtNum} conPct={false} />
        <span className="rl-kpi-s">
          {c.activas > 0 && `${fmtPct((c.disponiblesAlCorte / c.activas) * 100)} de disponibilidad · `}
          {plural(c.noDisponiblesAlCorte, "fuera de servicio", "fuera de servicio")} al corte
        </span>
        <Delta actual={c.disponiblesAlCorte} anterior={ant("disponibles")} mejorSiSube formato="num" contra={contra} />
      </Kpi>,
      <Kpi key="sla" clave="sla" etiqueta="SLA del periodo" valor={fmtPct(d.slaPromedio)} proyectos={enTarjeta(ppSla)} accion={ver(
          "SLA del periodo",
          ppSla,
          [["disponibilidad", "Disponibilidad", PanelDisponibilidad], ["mesVsMes", "Mes contra mes", PanelMesVsMes]],
        )}>
        <Medidor pct={d.slaPromedio} />
        <span className="rl-kpi-s">Disponibilidad promedio del periodo</span>
        <Delta actual={d.slaPromedio} anterior={ant("sla")} mejorSiSube formato="pct" contra={contra} />
      </Kpi>,
    );
  }
  if (visibles.has("tablaProyectos")) {
    const ppGasto: PorProyecto = {
      cab: "Gasto del mes por proyecto",
      nota: "Gasto del mes en curso por proyecto, con su reparto por partida; el largo de la barra compara proyectos.",
      filas: fp.flatMap((f) => {
        const m = gastoMesDe(f.proyecto);
        if (!m) return [];
        return [{ proyecto: f.proyecto, valor: fmtMxn(m.gastoTotalMes), corto: fmtMxnCompacto(m.gastoTotalMes), barra: <span style={{ display: "block", width: `${Math.max(2, (m.gastoTotalMes / maxGasto) * 100)}%` }}><BarraSegmentada titulo={`Gasto del mes de ${f.proyecto} por partida`} partes={partesGasto(columnasGasto(m.gastoPorCategoriaMes))} formato={fmtMxn} /></span>, orden: m.gastoTotalMes }];
      }),
    };
    tarjetas.push(
      <Kpi key="gasto" clave="gasto" etiqueta="Gasto del mes" valor={mxnCorto(d.gastoTotalMes)} proyectos={enTarjeta(ppGasto)} accion={ver(
          "Gasto del mes",
          ppGasto,
          [["tablaProyectos", "Por partida", PanelGastoMes], ...(conProyecto ? [["tablaProyectos", "Tabla de proyectos", PanelPorProyecto] as [SeccionReporteId, string, (p: PP) => ReactNode]] : []), ["mesVsMes", "Mes contra mes", PanelMesVsMes]],
        )}>
        <BarraSegmentada titulo="Gasto del mes por partida" partes={partesGasto(columnasGasto(d.gastoPorCategoriaMes))} formato={fmtMxn} />
        <span className="rl-kpi-s">{d.presupuestoMes.asignado > 0 ? `${fmtPct((d.gastoTotalMes / d.presupuestoMes.asignado) * 100)} del presupuesto mensual de ${fmtMxnCompacto(d.presupuestoMes.asignado)}` : "Sin presupuesto mensual capturado"}</span>
      </Kpi>,
    );
  }
  if (visibles.has("presupuestoPartidas")) {
    const ppPres: PorProyecto = {
      cab: "Ejercido por proyecto",
      nota: "Ejercido del 1 de enero al corte contra el presupuesto anual de cada proyecto. Verde mientras no se pase; rojo solo al excederlo.",
      filas: fp.map((f) => ({ proyecto: f.proyecto, corto: f.presupuestoAnual > 0 ? fmtPct(f.pctPresupuestoAnual) : "Sin ppto.", valor: f.presupuestoAnual > 0 ? `${fmtPct(f.pctPresupuestoAnual)} · ${fmtMxnCompacto(f.gastoAcumuladoAnio)} de ${fmtMxnCompacto(f.presupuestoAnual)}` : `${fmtMxnCompacto(f.gastoAcumuladoAnio)} · sin presupuesto`, barra: <Medidor pct={f.pctPresupuestoAnual} tono={tonoPresupuesto(f.pctPresupuestoAnual)} />, orden: f.pctPresupuestoAnual ?? -1 })),
    };
    tarjetas.push(
      <Kpi key="presupuesto" clave="presupuesto" etiqueta="Presupuesto anual ejercido" valor={pctAnual === null ? "Sin presupuesto" : fmtPct(pctAnual)} proyectos={enTarjeta(ppPres)} accion={ver(
          "Presupuesto anual vs. ejercido",
          ppPres,
          [["presupuestoPartidas", "Por partida", PanelPresupuesto]],
        )}>
        <Medidor pct={pctAnual} tono={tonoPresupuesto(pctAnual)} />
        <span className="rl-kpi-s">
          {fmtMxnCompacto(d.gastoAcumuladoAnio)} de {fmtMxnCompacto(d.presupuestoAnual)}
          {estadoPresupuesto(pctAnual) === "excedido" && <Pill tono="excedido">Excedido</Pill>}
        </span>
      </Kpi>,
    );
  }
  if (visibles.has("ocSinPagar")) {
    const o = d.ocSinPagar;
    const g = contarPorProyecto(o.items, (x) => x.costo);
    const maxOc = Math.max(1, ...g.map((x) => x.monto));
    const ppOc: PorProyecto = { cab: "Monto por proyecto", nota: "Monto y número de OC sin pagar por proyecto.", filas: g.map((x) => ({ proyecto: x.proyecto, valor: `${mxnCorto(x.monto)} · ${plural(x.n, "OC", "OC")}`, corto: fmtMxnCompacto(x.monto), barra: <Medidor pct={(x.monto / maxOc) * 100} />, orden: x.monto })) };
    tarjetas.push(
      <Kpi key="oc" clave="oc" etiqueta="OC sin pagar" valor={fmtNum(o.total)} proyectos={enTarjeta(ppOc)} accion={ver(
          `OC sin pagar (${fmtNum(o.total)})`,
          ppOc,
          [["ocSinPagar", "Por estatus", PanelOc], ["apoyosComprasFinanzas", "Apoyos", PanelApoyos]],
        )}>
        <BarraSegmentada titulo="OC sin pagar por estatus" partes={partesOc(o)} formato={fmtMxn} />
        <span className="rl-kpi-s">
          {mxnCorto(o.monto)}
          {o.scSinOdc > 0 && ` · ${fmtNum(o.scSinOdc)} SC sin ODC`}
        </span>
        <Delta actual={o.monto} anterior={ant("ocMonto")} mejorSiSube={false} formato="mxn" contra={contra} />
      </Kpi>,
    );
  }
  if (visibles.has("checklistsPendientes")) {
    const di = d.checklistDiario;
    const se = d.checklistSemanal;
    tarjetas.push(
      <Kpi
        key="diario" clave="diario"
        etiqueta="Checklist diario"
        valor={fmtPct(di.pct)}
        accion={verChecklists.accion}
        proyectos={enTarjeta(verChecklists.diario)}
      >
        <Medidor pct={di.pct} />
        <span className="rl-kpi-s">{di.diasConCambio === 0 ? "Sin cambios de operador en el periodo" : `${fmtNum(di.diasConDiario)} de ${plural(di.diasConCambio, "día", "días")} con cambio de operador`}</span>
        <Delta actual={di.pct} anterior={ant("diarioPct")} mejorSiSube formato="pct" contra={contra} />
      </Kpi>,
      <Kpi
        key="semanal" clave="semanal"
        etiqueta="Checklist semanal"
        valor={fmtPct(se.pct)}
        accion={verChecklists.accion}
        proyectos={enTarjeta(verChecklists.semanal)}
      >
        <Medidor pct={se.pct} />
        <span className="rl-kpi-s">
          {fmtNum(se.conSemanal)} de {plural(se.disponibles, "unidad disponible", "unidades disponibles")}
        </span>
        <Delta actual={se.pct} anterior={ant("semanalPct")} mejorSiSube formato="pct" contra={contra} />
      </Kpi>,
    );
  }
  if (visibles.has("gpsSinMovimiento")) {
    const ppGps: PorProyecto = { cab: "Sin GPS por proyecto", nota: "Unidades sin movimiento o sin reporte GPS por proyecto, contra sus unidades activas.", filas: contarPorProyecto(d.gpsSinMovimiento).map((x) => { const v = `${fmtNum(x.n)} de ${fmtNum(unidadesDe.get(x.proyecto) ?? 0)}`; return { proyecto: x.proyecto, valor: v, corto: v, barra: <Medidor pct={pctDe(x.n, unidadesDe.get(x.proyecto) ?? 0)} tono="gris" />, orden: x.n }; }) };
    tarjetas.push(
      <Kpi
        key="gps" clave="gps"
        etiqueta="Sin movimiento GPS"
        valor={fmtNum(c.gpsSinMovimiento + c.gpsSinReporte)}
        proyectos={enTarjeta(ppGps)}
        accion={ver(
          "GPS del periodo",
          ppGps,
          [["gpsSinMovimiento", "GPS", PanelGps], ["movimientoSinTurno", "Sin turno", PanelSinTurno]],
        )}
      >
        <BarraSegmentada titulo="GPS de las unidades activas" partes={partesGps(c)} formato={fmtNum} />
        <span className="rl-kpi-s">
          {fmtNum(c.gpsSinMovimiento)} sin movimiento · {fmtNum(c.gpsSinReporte)} sin reporte
        </span>
      </Kpi>,
    );
  }
  if (visibles.has("siniestros")) {
    const ppSin: PorProyecto = { cab: "En el periodo por proyecto", nota: "Siniestros del periodo por proyecto.", filas: contarPorProyecto(d.siniestrosDetalle).map((x) => ({ proyecto: x.proyecto, valor: plural(x.n, "siniestro", "siniestros"), corto: fmtNum(x.n), barra: <Medidor pct={pctDe(x.n, Math.max(1, d.siniestrosPeriodo))} tono="gris" />, orden: x.n })) };
    tarjetas.push(
      <Kpi key="siniestros" clave="siniestros" etiqueta="Siniestros en el año" valor={fmtNum(d.siniestrosAcumuladoAnio)} proyectos={enTarjeta(ppSin)} accion={ver("Siniestros", ppSin, [["siniestros", "Siniestros", PanelSiniestros]])}>
        <span className="rl-kpi-s">{plural(d.siniestrosPeriodo, "en el periodo", "en el periodo")}</span>
      </Kpi>,
    );
  }
  return tarjetas.length > 0 ? <div className="rl-kpis">{tarjetas}</div> : null;
}

// ── Tendencia ────────────────────────────────────────────────────────────────

const pctEje = (v: number) => `${fmtNum(v)}%`;
type Metrica = { id: string; etiqueta: string; formato: (v: number) => string; eje: (v: number) => string; valor: (p: PuntoTendencia) => number | null };
const METRICAS: Metrica[] = [
  { id: "sla", etiqueta: "SLA", formato: fmtPct, eje: pctEje, valor: (p) => p.sla },
  { id: "gasto", etiqueta: "Gasto del periodo", formato: fmtMxn, eje: fmtMxnCompacto, valor: (p) => p.gasto },
  { id: "oc", etiqueta: "OC sin pagar", formato: fmtMxn, eje: fmtMxnCompacto, valor: (p) => p.ocMonto },
  { id: "diario", etiqueta: "Checklist diario", formato: fmtPct, eje: pctEje, valor: (p) => p.diarioPct },
  { id: "semanal", etiqueta: "Checklist semanal", formato: fmtPct, eje: pctEje, valor: (p) => p.semanalPct },
];

function PanelTendencia({ puntos, token }: { puntos: PuntoTendencia[]; token: string }) {
  const [id, setId] = useState(METRICAS[0].id);
  const m = METRICAS.find((x) => x.id === id) ?? METRICAS[0];
  const filas = puntos.map((p) => ({ p, etiqueta: rangoCorto(p), v: m.valor(p) }));
  return (
    <Panel
      ancho
      titulo="Tendencia"
      sub={`Últimos ${fmtNum(puntos.length)} envíos de este reporte, incluido este.`}
      accion={<Segmentos opciones={METRICAS.map((x) => ({ id: x.id, etiqueta: x.etiqueta }))} valor={id} onChange={setId} etiqueta="Indicador de la tendencia" />}
    >
      <GraficaTendencia titulo={m.etiqueta} formato={m.formato} formatoEje={m.eje} puntos={filas.map(({ p, etiqueta, v }) => ({ clave: p.token, etiqueta, valor: v, actual: p.token === token }))} />
      <details className="rl-detalles">
        <summary>Ver como tabla</summary>
        <Tabla etiqueta={`Tendencia: ${m.etiqueta}`} minWidth={320} encabezados={["Periodo", num(m.etiqueta)]}>
          {filas.map(({ p, etiqueta, v }) => (
            <tr key={p.token}>
              <td>
                {p.token === token ? (
                  <b>{etiqueta} (este reporte)</b>
                ) : (
                  // Navegación completa: cada foto es otra página, con su propio agente y PDF.
                  <a href={`/r/${p.token}`} className="rl-enlace">
                    {etiqueta}
                  </a>
                )}
              </td>
              <td className="num">{v === null ? "—" : m.formato(v)}</td>
            </tr>
          ))}
        </Tabla>
      </details>
    </Panel>
  );
}

// ── Paneles por sección ─────────────────────────────────────────────────────

type PP = { d: EstatusFlota; conProyecto: boolean; bloquePorProyecto: Record<string, string>; tendencia?: PuntoTendencia[]; datosProyecto?: Record<string, EstatusFlota> };

function PanelResumen({ d, tendencia }: PP) {
  const id = useId();
  const inf = armarInformeDireccion(d, tendencia);
  const grupos = [
    ["Indicadores principales", inf.indicadores],
    ["Principales hallazgos", inf.hallazgos],
    ["Acciones prioritarias", inf.acciones],
  ] as const;
  return (
    <section className="rl-panel rl-ancho rl-insight" aria-labelledby={id}>
      <header className="rl-panel-hd">
        <div className="rl-insight-t">
          <span className="rl-insight-ico" aria-hidden>
            <Sparkles size={16} />
          </span>
          <div>
            <h2 id={id}>Resumen para dirección</h2>
            <p className="rl-sub">Lo más importante del reporte, armado con reglas fijas a partir de sus datos (sin metas definidas todavía).</p>
          </div>
        </div>
      </header>
      <div className="rl-informe">
        {grupos.map(([titulo, lineas]) =>
          lineas.length === 0 ? null : (
            <div key={titulo}>
              <h3>{titulo}</h3>
              <ul className="rl-insight-l">
                {lineas.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </div>
          ),
        )}
      </div>
    </section>
  );
}

type Col = "proyecto" | "sla" | "gasto" | "presupuesto";
type Orden = { col: Col; desc: boolean };
const COLS_NUM: { id: Col; label: string }[] = [
  { id: "sla", label: "SLA" },
  { id: "gasto", label: "Gasto del mes" },
  { id: "presupuesto", label: "Presupuesto anual" },
];
const valorCol = (f: FilaProyectoReporte, col: Col): number | string =>
  col === "proyecto" ? f.proyecto : col === "sla" ? (f.slaPromedio ?? -1) : col === "gasto" ? f.gastoTotal : (f.pctPresupuestoAnual ?? -1);

function OrdenBtn({ col, label, orden, setOrden }: { col: Col; label: string; orden: Orden; setOrden: (f: (o: Orden) => Orden) => void }) {
  return (
    <button type="button" className="rl-th-btn" onClick={() => setOrden((o) => ({ col, desc: o.col === col ? !o.desc : col !== "proyecto" }))}>
      {label}
      <span aria-hidden>{orden.col === col ? (orden.desc ? " ↓" : " ↑") : ""}</span>
    </button>
  );
}

function CeldasProyecto({ disponibles, total, sla, gasto, gastoTotal, ejercido, presupuesto, pct }: { disponibles: number; total: number; sla: number | null; gasto: ColumnasGasto; gastoTotal: number; ejercido: number; presupuesto: number; pct: number | null }) {
  return (
    <>
      <td className="num" data-label="Disp. / total">
        {fmtNum(disponibles)}/{fmtNum(total)}
      </td>
      <td className="num" data-label="SLA">
        <span className="rl-celda">
          {fmtPct(sla)}
          <Medidor pct={sla} grosor={4} />
        </span>
      </td>
      <td className="num" data-label="Gasto del mes">
        <span className="rl-celda">
          {fmtMxn(gastoTotal)}
          <BarraSegmentada titulo="Gasto del mes por partida" partes={partesGasto(gasto)} formato={fmtMxn} grosor={6} />
        </span>
      </td>
      <td className="num" data-label="Presupuesto anual">
        <span className="rl-celda">
          <span>
            {fmtMxnCompacto(ejercido)}
            {presupuesto > 0 && <span className="rl-tenue"> / {fmtMxnCompacto(presupuesto)}</span>} <EstadoPresupuesto pct={pct} />
          </span>
          <Medidor pct={pct} tono={tonoPresupuesto(pct)} grosor={6} />
        </span>
      </td>
    </>
  );
}

/**
 * Filas por proyecto con el gasto del MES en curso (lo que sigue dirección) en lugar del del periodo:
 * cada proyecto lo toma de su propio bloque, y «Sin proyecto» es lo que resta del total del mes.
 */
function filasConGastoMes(d: EstatusFlota, datosProyecto: Record<string, EstatusFlota> = {}): FilaProyectoReporte[] {
  const conBloque = d.filasProyecto.filter((f) => datosProyecto[f.proyecto]);
  const asignado = conBloque.reduce((s, f) => s + datosProyecto[f.proyecto].gastoTotalMes, 0);
  return d.filasProyecto.map((f) => {
    const m = datosProyecto[f.proyecto];
    if (m) return { ...f, gastoTotal: m.gastoTotalMes, gastoPorCategoria: m.gastoPorCategoriaMes };
    const resto = d.filasProyecto.length - conBloque.length === 1 ? Math.max(0, d.gastoTotalMes - asignado) : 0;
    return { ...f, gastoTotal: resto, gastoPorCategoria: [] };
  });
}

function PanelPorProyecto({ d, bloquePorProyecto, datosProyecto }: PP) {
  const [orden, setOrden] = useState<Orden>({ col: "gasto", desc: true });
  if (d.filasProyecto.length <= 1) return null;
  const filasMes = filasConGastoMes(d, datosProyecto);
  const filas = [...filasMes].sort((a, b) => {
    const va = valorCol(a, orden.col);
    const vb = valorCol(b, orden.col);
    const c = typeof va === "string" && typeof vb === "string" ? va.localeCompare(vb, "es") : Number(va) - Number(vb);
    return orden.desc ? -c : c;
  });
  const t = totalFilasProyecto(filasMes);
  const sort = (col: Col) => (orden.col === col ? (orden.desc ? "descending" : "ascending") : undefined);
  return (
    <Panel ancho titulo="Por proyecto" sub="Toca un proyecto para ver su detalle. Presupuesto: lo ejercido del 1 de enero al corte contra el anual." accion={<LeyendaCompacta partes={partesGasto(columnasGasto([]))} />}>
      <div className="rl-tabla-wrap" role="region" aria-label="Por proyecto" tabIndex={0}>
        <table className="rl-tabla rl-tabla-proy">
          <thead>
            <tr>
              <th scope="col" aria-sort={sort("proyecto")}>
                <OrdenBtn col="proyecto" label="Proyecto" orden={orden} setOrden={setOrden} />
              </th>
              <th scope="col" className="num">
                Disp. / total
              </th>
              {COLS_NUM.map((c) => (
                <th key={c.id} scope="col" className="num" aria-sort={sort(c.id)}>
                  <OrdenBtn col={c.id} label={c.label} orden={orden} setOrden={setOrden} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => {
              const id = bloquePorProyecto[f.proyecto];
              return (
                <tr key={f.proyecto} className={id ? "rl-fila-enlace" : undefined} onClick={id ? (e) => !(e.target as HTMLElement).closest("a") && irABloque(id) : undefined}>
                  <td>
                    {id ? (
                      <a href={`#${id}`} className="rl-enlace" onClick={() => window.scrollTo({ top: 0 })}>
                        {f.proyecto}
                      </a>
                    ) : (
                      f.proyecto
                    )}
                  </td>
                  <CeldasProyecto disponibles={f.disponiblesAlCorte} total={f.totalUnidades} sla={f.slaPromedio} gasto={columnasGasto(f.gastoPorCategoria)} gastoTotal={f.gastoTotal} ejercido={f.gastoAcumuladoAnio} presupuesto={f.presupuestoAnual} pct={f.pctPresupuestoAnual} />
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td>
              <CeldasProyecto disponibles={t.disponiblesAlCorte} total={t.totalUnidades} sla={d.slaPromedio} gasto={t.gasto} gastoTotal={t.gastoTotal} ejercido={t.gastoAcumuladoAnio} presupuesto={t.presupuestoAnual} pct={t.pctPresupuestoAnual} />
            </tr>
          </tfoot>
        </table>
      </div>
    </Panel>
  );
}

function PanelGastoMes({ d }: PP) {
  const partes = partesGasto(columnasGasto(d.gastoPorCategoriaMes));
  const otros = d.gastoPorCategoriaMes.filter((x) => grupoGasto(x.categoria) === "otros" && x.monto > 0).sort((a, b) => b.monto - a.monto);
  return (
    <Panel titulo="Gasto del mes por partida" sub={`Mes en curso al ${fmtFecha(d.hasta)}, sin cancelados.`}>
      <BarraSegmentada titulo="Gasto del mes por partida" partes={partes} formato={fmtMxn} grosor={12} />
      <LeyendaPartes partes={partes} formato={fmtMxn} />
      <p className="rl-total">
        <span>Total del mes</span>
        <b>{fmtMxn(d.gastoTotalMes)}</b>
      </p>
      {otros.length > 0 && <p className="rl-nota">En «Otros»: {otros.map((o) => `${etiquetaPartida(o.categoria)} ${fmtMxnCompacto(o.monto)}`).join(" · ")}</p>}
    </Panel>
  );
}

function PanelesProyectos(p: PP) {
  return (
    <>
      <PanelPorProyecto {...p} />
      <PanelGastoMes {...p} />
    </>
  );
}

function PanelDisponibilidad({ d, conProyecto }: PP) {
  const { abrir } = useTablero();
  const c = d.cuadre;
  const motivos = [...d.porMotivo].sort((a, b) => b.cantidad - a.cantidad);
  const max = Math.max(1, ...motivos.map((m) => m.cantidad));
  return (
    <Panel titulo="Disponibilidad" sub={`Unidades al corte del ${fmtFecha(d.hasta)}. El SLA del periodo va arriba, en su tarjeta.`}>
      <BarraSegmentada titulo="Unidades al corte" partes={partesUnidades(c)} formato={fmtNum} grosor={12} conPct={false} />
      <Ecuacion
        partes={[
          { n: c.disponiblesAlCorte, etiqueta: "disponibles", color: "var(--s1)" },
          { n: c.noDisponiblesAlCorte, etiqueta: "no disponibles", color: "var(--rl-gris)" },
        ]}
        total={{ n: c.activas, etiqueta: "activas" }}
      />
      {motivos.length > 0 && (
        <div>
          <h3 className="rl-h3">No disponibles por motivo</h3>
          <div className="rl-hbars">
            {motivos.map((m) => (
              <button
                key={m.motivo}
                type="button"
                className="rl-hbar"
                onClick={() => abrir(`No disponibles: ${etiquetaMotivo(m.motivo)} (${fmtNum(m.cantidad)})`, <TablaNoDisponibles items={d.indisponibilidadDetalle.filter((u) => u.motivo === m.motivo)} conProyecto={conProyecto} />)}
              >
                <span className="rl-hbar-n">{etiquetaMotivo(m.motivo)}</span>
                <span className="rl-hbar-t">
                  <span className="rl-hbar-f" style={{ width: `${(m.cantidad / max) * 100}%` }} />
                </span>
                <span className="rl-hbar-v">{fmtNum(m.cantidad)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {c.bajas > 0 && (
        <p className="rl-nota">
          De {plural(c.registradas, "unidad registrada", "unidades registradas")}, {plural(c.bajas, "está dada de baja y no cuenta", "están dadas de baja y no cuentan")}.
        </p>
      )}
      {c.notas.length > 0 && (
        <details className="rl-detalles">
          <summary>Cómo se calcula cada cifra</summary>
          <ul className="rl-notas">
            {c.notas.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </details>
      )}
    </Panel>
  );
}

function PanelPresupuesto({ d }: PP) {
  const pctTotal = d.presupuestoAnual > 0 ? (d.gastoAcumuladoAnio / d.presupuestoAnual) * 100 : null;
  // Las más ejercidas arriba; las partidas sin presupuesto, al final.
  const partidas = [...d.presupuestoPorPartida].sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1));
  const excedidas = partidas.filter((p) => estadoPresupuesto(p.pct) === "excedido").length;
  const renglones = [
    ...partidas.map((p) => ({ ...p, etiqueta: etiquetaPartida(p.categoria), total: false })),
    { categoria: "total", etiqueta: "Total del año", presupuestoAnual: d.presupuestoAnual, ejercido: d.gastoAcumuladoAnio, pct: pctTotal, total: true },
  ];
  return (
    <Panel
      titulo="Presupuesto anual vs. ejercido"
      sub={`Del 1 de enero al ${fmtFecha(d.hasta)}. Verde mientras no se pase; rojo solo si se excede.`}
      accion={
        excedidas > 0 ? (
          <Pill tono="excedido">
            <AlertTriangle size={11} aria-hidden />
            {plural(excedidas, "partida excedida", "partidas excedidas")}
          </Pill>
        ) : undefined
      }
    >
      {partidas.length === 0 ? (
        <Vacio>Sin presupuesto ni gasto por partida en el año.</Vacio>
      ) : (
        <ul className="rl-metros">
          {renglones.map((p) => (
            <li key={p.categoria} className={p.total ? "rl-metro rl-metro-total" : "rl-metro"}>
              <span className="rl-metro-hd">
                <span>{p.etiqueta}</span>
                <span className="rl-metro-v">
                  {fmtMxnCompacto(p.ejercido)}
                  {p.presupuestoAnual > 0 && <span className="rl-tenue"> de {fmtMxnCompacto(p.presupuestoAnual)}</span>}
                  <EstadoPresupuesto pct={p.pct} />
                </span>
              </span>
              <Medidor pct={p.pct} tono={tonoPresupuesto(p.pct)} grosor={p.total ? 10 : 8} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function PanelMesVsMes({ d }: PP) {
  const m = d.mesVsMes;
  if (!m) {
    return (
      <Panel titulo="Mes contra mes">
        <Vacio>Sin un mes completo anterior para comparar.</Vacio>
      </Panel>
    );
  }
  const cambios = m.filas.map(cambioMes);
  return (
    <Panel
      titulo="Mes contra mes"
      sub={`${m.mesActual.etiqueta.charAt(0).toUpperCase()}${m.mesActual.etiqueta.slice(1)} contra ${m.mesAnterior.etiqueta}, meses completos: ${cambios.filter((c) => c?.mejora === true).length} mejoran · ${cambios.filter((c) => c?.mejora === false).length} empeoran. Verde si mejora; gris si empeora.`}
    >
      <div className="rl-mes">
        {m.filas.map((f) => (
          <div key={f.indicador} className="rl-mes-c">
            <span className="rl-mes-l">{f.indicador}</span>
            <span className="rl-mes-v">{fmtValorMes(f.actual, f.formato)}</span>
            <span className="rl-tenue">
              {m.mesAnterior.etiqueta}: {fmtValorMes(f.anterior, f.formato)}
            </span>
            <Delta actual={f.actual} anterior={f.anterior} mejorSiSube={f.mejorSiSube} formato={f.formato} />
          </div>
        ))}
      </div>
    </Panel>
  );
}

function PanelFlota({ d }: PP) {
  const tipos = TIPOS.filter((t) => d.flotaPorProyecto.some((p) => (p.porTipo[t] ?? 0) > 0));
  const partesDe = (porTipo: Partial<Record<Tipo, number>>): Parte[] => tipos.map((t) => ({ clave: t, etiqueta: TIPO_VEHICULO_LABEL[t], valor: porTipo[t] ?? 0, color: COLOR_TIPO[t] }));
  const totalPorTipo: Partial<Record<Tipo, number>> = {};
  for (const p of d.flotaPorProyecto) for (const t of tipos) totalPorTipo[t] = (totalPorTipo[t] ?? 0) + (p.porTipo[t] ?? 0);
  const total = d.flotaPorProyecto.reduce((a, p) => a + p.total, 0);
  const max = Math.max(1, ...d.flotaPorProyecto.map((p) => p.total));
  return (
    <Panel titulo="Flota por proyecto" sub={`${plural(total, "unidad activa", "unidades activas")}, por tipo de vehículo`}>
      {d.flotaPorProyecto.length === 0 ? (
        <Vacio>Sin unidades activas.</Vacio>
      ) : (
        <>
          <BarraSegmentada titulo="Flota por tipo" partes={partesDe(totalPorTipo)} formato={fmtNum} grosor={12} />
          <LeyendaPartes partes={partesDe(totalPorTipo)} formato={fmtNum} />
          {d.flotaPorProyecto.length > 1 && (
            <ul className="rl-barras-proy">
              {[...d.flotaPorProyecto]
                .sort((a, b) => b.total - a.total)
                .map((p) => (
                  <li key={p.proyecto}>
                    <span className="rl-barras-proy-n">{p.proyecto}</span>
                    {/* Largo proporcional al total: los proyectos se comparan en un mismo eje. */}
                    <span className="rl-barras-proy-b" style={{ width: `${(p.total / max) * 100}%` }}>
                      <BarraSegmentada titulo={p.proyecto} partes={partesDe(p.porTipo)} formato={fmtNum} grosor={8} />
                    </span>
                    <b>{fmtNum(p.total)}</b>
                  </li>
                ))}
            </ul>
          )}
        </>
      )}
    </Panel>
  );
}

function PanelProximos({ d, conProyecto }: PP) {
  const { abrir } = useTablero();
  const lista = (items: EstatusFlota["proximosServicios"]) => (
    <ul className="rl-agenda">
      {items.map((s, i) => (
        <li key={`${s.numeroEconomico}-${i}`}>
          <span className="rl-fecha-chip" aria-hidden>
            <b>{FMT_DIA.format(s.fecha)}</b>
            <span>{FMT_MES.format(s.fecha)}</span>
          </span>
          <span>
            <span className="sr-only">{fmtFecha(s.fecha)}: </span>
            <span className="rl-eco">{s.numeroEconomico}</span> · {etiquetaPartida(s.categoria)}
            {conProyecto && s.proyecto && <span className="rl-tenue"> · {s.proyecto}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
  const n = d.proximosServicios.length;
  return (
    <Panel titulo="Próximos servicios" sub="Mantenimiento programado en los próximos 7 días">
      {n === 0 ? (
        <Vacio>Sin mantenimiento programado en los próximos 7 días.</Vacio>
      ) : (
        <>
          {lista(d.proximosServicios.slice(0, 6))}
          {n > 6 && (
            <button type="button" className="rl-link" onClick={() => abrir(`Próximos servicios (${fmtNum(n)})`, lista(d.proximosServicios))}>
              Ver los {fmtNum(n)}
              <ChevronRight size={14} aria-hidden />
            </button>
          )}
        </>
      )}
    </Panel>
  );
}

function TablaNoDisponibles({ items, conProyecto }: { items: IndisponibilidadUnidad[]; conProyecto: boolean }) {
  const [motivo, setMotivo] = useState("todos");
  const [q, setQ] = useState("");
  const conteo = new Map<IndisponibilidadUnidad["motivo"], number>();
  for (const u of items) conteo.set(u.motivo, (conteo.get(u.motivo) ?? 0) + 1);
  const filtrados = items
    .filter((u) => (motivo === "todos" || u.motivo === motivo) && coincide(q, [u.numeroEconomico, u.vehiculo, u.proyecto, u.motivoDetalle]))
    .sort((a, b) => etiquetaMotivo(a.motivo).localeCompare(etiquetaMotivo(b.motivo)) || a.numeroEconomico.localeCompare(b.numeroEconomico, "es", { numeric: true }));
  const p = usePagina(filtrados, 10);
  return (
    <div className="rl-tabla-blk">
      {(conteo.size > 1 || items.length > 8) && (
        <div className="rl-filtros">
          {conteo.size > 1 && (
            <Segmentos
              etiqueta="Motivo"
              valor={motivo}
              onChange={(v) => {
                setMotivo(v);
                p.setPagina(0);
              }}
              opciones={[{ id: "todos", etiqueta: `Todas (${fmtNum(items.length)})` }, ...[...conteo].sort((a, b) => b[1] - a[1]).map(([m, n]) => ({ id: m as string, etiqueta: `${etiquetaMotivo(m)} (${fmtNum(n)})` }))]}
            />
          )}
          {items.length > 8 && (
            <Buscar
              etiqueta="Buscar unidad"
              valor={q}
              onChange={(v) => {
                setQ(v);
                p.setPagina(0);
              }}
            />
          )}
        </div>
      )}
      <Tabla etiqueta="Unidades no disponibles" minWidth={conProyecto ? 900 : 780} encabezados={["Unidad", "Tipo", ...(conProyecto ? ["Proyecto"] : []), "Motivo", "Descripción", "Ingreso", "Salida est.", num("Gasto")]}>
        {p.visibles.map((u) => (
          <tr key={u.numeroEconomico}>
            <td>
              <Unidad eco={u.numeroEconomico} vehiculo={u.vehiculo} />
            </td>
            <td>{u.tipoVehiculo ? TIPO_VEHICULO_LABEL[u.tipoVehiculo] : "—"}</td>
            {conProyecto && <td>{u.proyecto ?? "—"}</td>}
            <td>
              <Pill tono="neutro">{etiquetaMotivo(u.motivo)}</Pill>
            </td>
            <td>{u.motivoDetalle ?? "—"}</td>
            <td className="rl-nowrap">{u.fechaIngresoTaller ? fmtFecha(u.fechaIngresoTaller) : "—"}</td>
            <td className="rl-nowrap">{u.fechaEstimadaSalida ? fmtFecha(u.fechaEstimadaSalida) : "—"}</td>
            <td className="num">{u.costoMantenimiento !== null ? fmtMxn(u.costoMantenimiento) : "—"}</td>
          </tr>
        ))}
      </Tabla>
      {filtrados.length === 0 && <Vacio>Sin unidades con ese filtro.</Vacio>}
      <Paginacion p={p} />
    </div>
  );
}

function PanelNoDisponibles({ d, conProyecto }: PP) {
  const n = d.indisponibilidadDetalle.length;
  return (
    <Panel ancho={n > 0} titulo="Unidades no disponibles" sub={`Al corte del ${fmtFecha(d.hasta)}, con su motivo y, si están en taller, su ingreso, salida estimada y gasto.`}>
      {n === 0 ? <Vacio>Todas las unidades activas estaban disponibles al corte.</Vacio> : <TablaNoDisponibles items={d.indisponibilidadDetalle} conProyecto={conProyecto} />}
    </Panel>
  );
}

function PanelSiniestros({ d, conProyecto }: PP) {
  const lista = d.siniestrosDetalle;
  const conCosto = lista.filter((s) => s.costo !== null);
  const p = usePagina(lista, 10);
  return (
    <Panel ancho={lista.length > 0} titulo="Siniestros">
      <div className="rl-mini">
        <div>
          <span className="rl-kpi-l">En el periodo</span>
          <span className="rl-mini-v">{fmtNum(d.siniestrosPeriodo)}</span>
        </div>
        <div>
          <span className="rl-kpi-l">Acumulado del año</span>
          <span className="rl-mini-v">{fmtNum(d.siniestrosAcumuladoAnio)}</span>
        </div>
        {conCosto.length > 0 && (
          <div>
            <span className="rl-kpi-l">Costo o estimado</span>
            <span className="rl-mini-v">{mxnCorto(conCosto.reduce((a, s) => a + (s.costo ?? 0), 0))}</span>
          </div>
        )}
      </div>
      {lista.length === 0 ? (
        <Vacio>Sin siniestros en el periodo.</Vacio>
      ) : (
        <div className="rl-tabla-blk">
          <Tabla etiqueta="Siniestros del periodo" minWidth={900} encabezados={["Folio", "Fecha", "Unidad", ...(conProyecto ? ["Proyecto"] : []), "Tipo", "Estatus", num("Costo / est."), "Descripción"]}>
            {p.visibles.map((s) => (
              <tr key={s.id}>
                <td className="rl-nowrap">
                  <b>{s.folio}</b>
                </td>
                <td className="rl-nowrap">{fmtFecha(s.fecha)}</td>
                <td>
                  <Unidad eco={s.numeroEconomico} vehiculo={s.vehiculo} />
                </td>
                {conProyecto && <td>{s.proyecto ?? "—"}</td>}
                <td>
                  <Pill tono="neutro">{TIPO_SINIESTRO_LABEL[s.tipo] ?? s.tipo}</Pill>
                </td>
                <td>
                  <Pill tono={TONO_SINIESTRO[s.estatus] ?? "neutro"}>{ESTATUS_SINIESTRO_LABEL[s.estatus] ?? s.estatus}</Pill>
                </td>
                <td className="num">{s.costo !== null ? fmtMxn(s.costo) : "—"}</td>
                <td>{s.descripcion}</td>
              </tr>
            ))}
          </Tabla>
          <Paginacion p={p} />
        </div>
      )}
    </Panel>
  );
}

function TablaOc({ o, conProyecto }: { o: OcSinPagarReporte; conProyecto: boolean }) {
  const [estatus, setEstatus] = useState("todos");
  const [q, setQ] = useState("");
  const filtrados = o.items.filter((it) => (estatus === "todos" || it.estatus === estatus) && coincide(q, [it.numeroEconomico, it.proveedor, it.sc, it.odc, it.proyecto, etiquetaPartida(it.categoria)]));
  const p = usePagina(filtrados, 10);
  return (
    <div className="rl-tabla-blk">
      <div className="rl-filtros">
        <Segmentos
          etiqueta="Estatus"
          valor={estatus}
          onChange={(v) => {
            setEstatus(v);
            p.setPagina(0);
          }}
          opciones={[{ id: "todos", etiqueta: `Todas (${fmtNum(o.total)})` }, ...o.porEstatus.map((g) => ({ id: g.estatus as string, etiqueta: `${etiquetaEstatusGasto(g.estatus)} (${fmtNum(g.cantidad)})` }))]}
        />
        <Buscar
          etiqueta="Buscar por unidad, proveedor, SC u ODC"
          valor={q}
          onChange={(v) => {
            setQ(v);
            p.setPagina(0);
          }}
        />
      </div>
      {o.items.length < o.total && (
        <p className="rl-nota">
          Se muestran {fmtNum(o.items.length)} de {fmtNum(o.total)} OC.
        </p>
      )}
      <Tabla etiqueta="OC sin pagar" minWidth={conProyecto ? 940 : 840} encabezados={["Fecha", ...(conProyecto ? ["Proyecto"] : []), "Unidad", "Partida", "Proveedor", "SC / ODC", "Estatus", num("Monto")]}>
        {p.visibles.map((it) => (
          <tr key={it.id}>
            <td className="rl-nowrap">{fmtFecha(it.fecha)}</td>
            {conProyecto && <td>{it.proyecto ?? "—"}</td>}
            <td>{it.numeroEconomico ? <span className="rl-eco">{it.numeroEconomico}</span> : "—"}</td>
            <td>{etiquetaPartida(it.categoria)}</td>
            <td>{it.proveedor ?? "—"}</td>
            <td className="rl-nowrap">{[it.sc && `SC ${it.sc}`, it.odc && `ODC ${it.odc}`].filter(Boolean).join(" · ") || "—"}</td>
            <td>
              <EstatusGasto estatus={it.estatus} />
            </td>
            <td className="num">{fmtMxn(it.costo)}</td>
          </tr>
        ))}
      </Tabla>
      {filtrados.length === 0 && <Vacio>Sin OC con ese filtro.</Vacio>}
      <Paginacion p={p} />
    </div>
  );
}

function PanelOc({ d, conProyecto }: PP) {
  const o = d.ocSinPagar;
  return (
    <Panel
      ancho={o.total > 0}
      titulo="OC sin pagar"
      sub={`Gastos con SC u ODC que no están pagados ni cancelados (incluye los realizados), de cualquier fecha hasta el corte.${o.scSinOdc > 0 ? " «SC sin ODC»: solicitudes de compra que todavía no tienen orden de compra." : ""}`}
      accion={o.scSinOdc > 0 ? <Pill tono="alerta">{fmtNum(o.scSinOdc)} SC sin ODC</Pill> : undefined}
    >
      {o.total === 0 ? (
        <Vacio>Sin órdenes de compra pendientes de pago al corte.</Vacio>
      ) : (
        <>
          <div className="rl-oc">
            <div className="rl-oc-g rl-oc-total">
              <span className="rl-kpi-l">Total</span>
              <span className="rl-oc-v">{fmtMxn(o.monto)}</span>
              <span className="rl-tenue">{fmtNum(o.total)} OC</span>
            </div>
            {o.porEstatus.map((g) => (
              <div key={g.estatus} className="rl-oc-g">
                <span className="rl-kpi-l">
                  <span>
                    <i className="rl-dot" style={{ background: COLOR_ESTATUS_GASTO[g.estatus] ?? "var(--rl-gris)" }} aria-hidden /> {etiquetaEstatusGasto(g.estatus)}
                  </span>
                </span>
                <span className="rl-oc-v">{fmtMxn(g.monto)}</span>
                <span className="rl-tenue">
                  {fmtNum(g.cantidad)} OC · {fmtPct(o.monto > 0 ? (g.monto / o.monto) * 100 : 0)}
                </span>
              </div>
            ))}
          </div>
          <BarraSegmentada titulo="OC sin pagar por estatus" partes={partesOc(o)} formato={fmtMxn} grosor={10} />
          <TablaOc o={o} conProyecto={conProyecto} />
        </>
      )}
    </Panel>
  );
}

function TablaApoyos({ items, conProyecto }: { items: ApoyoReporteItem[]; conProyecto: boolean }) {
  const p = usePagina(items, 10);
  if (items.length === 0) return <Vacio>Sin solicitudes registradas.</Vacio>;
  return (
    <div className="rl-tabla-blk">
      <Tabla etiqueta="Solicitudes de apoyo" minWidth={conProyecto ? 940 : 840} encabezados={["Fecha", "Unidad", ...(conProyecto ? ["Proyecto"] : []), "Concepto", "Proveedor", "Estatus", "ODC / SC", num("Importe")]}>
        {p.visibles.map((a) => (
          <tr key={a.id}>
            <td className="rl-nowrap">{fmtFecha(a.fecha)}</td>
            <td>{a.numeroEconomico ? <span className="rl-eco">{a.numeroEconomico}</span> : "—"}</td>
            {conProyecto && <td>{a.proyecto ?? "—"}</td>}
            <td>{a.descripcion ?? a.servicio ?? etiquetaPartida(a.categoria)}</td>
            <td>{a.proveedor ?? "—"}</td>
            <td>
              <EstatusGasto estatus={a.estatus} />
            </td>
            <td className="rl-nowrap">{[a.odc && `ODC ${a.odc}`, a.sc && `SC ${a.sc}`].filter(Boolean).join(" · ") || "—"}</td>
            <td className="num">{fmtMxn(a.costo)}</td>
          </tr>
        ))}
      </Tabla>
      <Paginacion p={p} />
    </div>
  );
}

function PanelApoyos({ d, conProyecto }: PP) {
  const grupos = [
    { id: "compras", etiqueta: "Compras", items: d.apoyosCompras, monto: d.totalApoyosCompras },
    { id: "finanzas", etiqueta: "Finanzas", items: d.apoyosFinanzas, monto: d.totalApoyosFinanzas },
    ...(d.apoyosOtros.length > 0 ? [{ id: "otros", etiqueta: "Sin departamento", items: d.apoyosOtros, monto: d.apoyosOtros.reduce((a, x) => a + x.costo, 0) }] : []),
  ];
  // Abre en el primer departamento con solicitudes, no en uno vacío.
  const [sel, setSel] = useState((grupos.find((g) => g.items.length > 0) ?? grupos[0]).id);
  const actual = grupos.find((g) => g.id === sel) ?? grupos[0];
  const n = grupos.reduce((a, g) => a + g.items.length, 0);
  return (
    <Panel ancho={n > 0} titulo="Apoyos de compras y finanzas" sub={n === 0 ? "Sin solicitudes de apoyo." : `${plural(n, "solicitud", "solicitudes")} · ${fmtMxn(grupos.reduce((a, g) => a + g.monto, 0))}`}>
      <div className="rl-oc" role="group" aria-label="Departamento">
        {grupos.map((g) => (
          <button key={g.id} type="button" className="rl-oc-g rl-oc-sel" aria-pressed={g.id === actual.id} onClick={() => setSel(g.id)}>
            <span className="rl-kpi-l">{g.etiqueta}</span>
            <span className="rl-oc-v">{fmtMxn(g.monto)}</span>
            <span className="rl-tenue">{plural(g.items.length, "solicitud", "solicitudes")}</span>
          </button>
        ))}
      </div>
      <TablaApoyos key={actual.id} items={actual.items} conProyecto={conProyecto} />
    </Panel>
  );
}

function PanelChecklists({ d, conProyecto }: PP) {
  const di = d.checklistDiario;
  const se = d.checklistSemanal;
  const { diarios, semanales } = d.checklistsPendientes;
  const [vista, setVista] = useState<"diarios" | "semanales">(diarios.length === 0 && semanales.length > 0 ? "semanales" : "diarios");
  return (
    <Panel ancho titulo="Checklists pendientes" sub="Diario: solo los días en que la unidad cambió de operador en Mi Turno. Semanal: sobre las unidades disponibles al corte.">
      <div className="rl-dos">
        <div className="rl-medida">
          <span className="rl-kpi-l">Checklist diario</span>
          <span className="rl-mini-v">{fmtPct(di.pct)}</span>
          <Medidor pct={di.pct} grosor={10} />
          <span className="rl-tenue">{di.diasConCambio === 0 ? "Sin cambios de operador en Mi Turno en el periodo." : `${fmtNum(di.diasConDiario)} de ${plural(di.diasConCambio, "día", "días")} con cambio de operador tuvieron diario.`}</span>
        </div>
        <div className="rl-medida">
          <span className="rl-kpi-l">Checklist semanal</span>
          <span className="rl-mini-v">{fmtPct(se.pct)}</span>
          <Medidor pct={se.pct} grosor={10} />
          <span className="rl-tenue">
            {fmtNum(se.conSemanal)} de {plural(se.disponibles, "unidad disponible", "unidades disponibles")} con semanal en el periodo.
          </span>
        </div>
      </div>
      <Segmentos
        etiqueta="Lista de pendientes"
        valor={vista}
        onChange={setVista}
        opciones={[
          { id: "diarios", etiqueta: `Diarios pendientes (${fmtNum(diarios.length)})` },
          { id: "semanales", etiqueta: `Semanales pendientes (${fmtNum(semanales.length)})` },
        ]}
      />
      {vista === "diarios" ? (
        diarios.length === 0 ? (
          <Vacio>Todos los días con cambio de operador tuvieron diario.</Vacio>
        ) : (
          <TablaUnidades key="diarios" filas={diarios} columnaDetalle="Días con cambio de operador sin diario" conProyecto={conProyecto} />
        )
      ) : semanales.length === 0 ? (
        <Vacio>Todas las unidades disponibles tienen checklist semanal.</Vacio>
      ) : (
        <TablaUnidades key="semanales" filas={semanales} columnaDetalle="Disponibilidad al corte" conProyecto={conProyecto} />
      )}
    </Panel>
  );
}

function PanelRealizados({ d, conProyecto }: PP) {
  const { abrir } = useTablero();
  const r = d.checklistsRealizados;
  const fila = (clave: string, texto: string, tituloLista: string, filas: UnidadReporteItem[]) => (
    <li key={clave}>
      <span>
        <b>{fmtNum(filas.length)}</b> {texto}
      </span>
      {filas.length > 0 ? (
        <button type="button" className="rl-link" onClick={() => abrir(`${tituloLista} (${fmtNum(filas.length)})`, <TablaUnidades filas={filas} columnaDetalle="Checklists" conProyecto={conProyecto} porPagina={15} />)}>
          Ver lista
          <ChevronRight size={14} aria-hidden />
        </button>
      ) : (
        <span className="rl-tenue">Ninguna en el periodo</span>
      )}
    </li>
  );
  return (
    <Panel titulo="Checklists realizados" sub={`${plural(d.totalChecklists, "checklist", "checklists")} en el periodo · ${fmtNum(d.checklistsPromedioDiario)} por día en promedio`}>
      <ul className="rl-conteos">
        {fila("diarios", "unidades con checklist diario", "Diarios realizados", r.diarios)}
        {fila("semanales", "unidades con checklist semanal", "Semanales realizados", r.semanales)}
      </ul>
    </Panel>
  );
}

function PanelSinTurno({ d, conProyecto }: PP) {
  const n = d.movimientoSinTurno.length;
  return (
    <Panel
      titulo="Movimiento sin turno"
      sub="Días en que la unidad recorrió 1 km o más según el GPS sin que nadie la tuviera tomada en Mi Turno."
      accion={
        n > 0 ? (
          <Pill tono="alerta">
            <AlertTriangle size={11} aria-hidden />
            {plural(n, "unidad", "unidades")}
          </Pill>
        ) : (
          <Pill tono="ok">
            <CheckCircle2 size={11} aria-hidden />
            Sin alertas
          </Pill>
        )
      }
    >
      <VistaPrevia filas={d.movimientoSinTurno} titulo="Movimiento sin turno" columnaDetalle="Días con movimiento sin turno" vacio="Toda la operación del periodo tuvo turno registrado." conProyecto={conProyecto} />
    </Panel>
  );
}

function PanelGps({ d, conProyecto }: PP) {
  const c = d.cuadre;
  const partes = partesGps(c);
  return (
    <Panel ancho titulo="GPS del periodo" sub={`De las ${fmtNum(c.activas)} unidades activas`}>
      <div className="rl-dos" style={{ columnGap: 32 }}>
        <div className="rl-pila">
          <BarraSegmentada titulo="GPS de las unidades activas" partes={partes} formato={fmtNum} grosor={12} />
          <LeyendaPartes partes={partes} formato={fmtNum} />
        </div>
        <div className="rl-pila">
          <h3 className="rl-h3">Sin movimiento (menos de 1 km) o sin reporte GPS</h3>
          <VistaPrevia filas={d.gpsSinMovimiento} titulo="Sin movimiento o sin reporte GPS" columnaDetalle="Recorrido o último reporte" vacio="Todas las unidades activas se movieron en el periodo." conProyecto={conProyecto} />
        </div>
      </div>
    </Panel>
  );
}

function CampoExtra({ c, titulo, detalle, valorKpi, filas }: { c: CampoExtraResultado; titulo: string; detalle: string; valorKpi?: number; filas?: { label: string; valor: number }[] }) {
  if (c.tipoVisualizacion === "kpi") {
    const color = colorParaValor(valorKpi ?? 0, c.campoLabel, c.reglasColor);
    return (
      <div className="rl-dato">
        <span className="rl-kpi-l">{titulo}</span>
        <span className="rl-mini-v" style={color ? { color } : undefined}>
          {formatearValorBI(valorKpi ?? 0, c.sufijo)}
        </span>
        <span className="rl-tenue">{detalle}</span>
      </div>
    );
  }
  const lista = filas ?? [];
  const max = Math.max(0, ...lista.map((f) => f.valor));
  const promedio = promedioDe(lista.map((f) => f.valor));
  return (
    <div className="rl-dato">
      <span className="rl-kpi-l">{titulo}</span>
      {lista.length === 0 ? (
        <Vacio>Sin datos.</Vacio>
      ) : (
        <div className="rl-hbars">
          {lista.map((f) => (
            <div key={f.label} className="rl-hbar">
              <span className="rl-hbar-n">{f.label}</span>
              <span className="rl-hbar-t">
                <span className="rl-hbar-f" style={{ width: `${max > 0 ? Math.max(2, (f.valor / max) * 100) : 0}%`, background: colorParaValor(f.valor, f.label, c.reglasColor, promedio) ?? "var(--s1)" }} />
              </span>
              <span className="rl-hbar-v">{formatearValorBI(f.valor, c.sufijo)}</span>
            </div>
          ))}
        </div>
      )}
      <span className="rl-tenue">{detalle}</span>
    </div>
  );
}

function PanelDatos({ d }: PP) {
  if (d.camposExtra.length === 0) return null;
  const periodo = `${fmtFecha(d.desde)} – ${fmtFecha(d.hasta)}`;
  return (
    <Panel ancho titulo="Datos adicionales" sub="Elegidos por quien configuró el reporte">
      <div className="rl-datos">
        {d.camposExtra.map((c) => (
          <CampoExtra
            key={`${c.datasetId}.${c.campoId}`}
            c={c}
            titulo={`${c.datasetLabel} · ${c.campoLabel}${c.agrupacionTemporal ? ` (${AGRUPACION_TEMPORAL_LABEL[c.agrupacionTemporal]})` : ""}`}
            detalle={c.periodoAcotado ? `Periodo: ${periodo}` : "Histórico, sin acotar"}
            valorKpi={c.valorKpi}
            filas={c.filas}
          />
        ))}
        {d.camposExtra
          .filter((c) => c.acumuladoAnio)
          .map((c) => (
            <CampoExtra
              key={`${c.datasetId}.${c.campoId}.anio`}
              c={c}
              titulo={`${c.datasetLabel} · ${c.campoLabel} — acumulado anual`}
              detalle={`Acumulado ${c.acumuladoAnio!.anio}: 1 ene – ${fmtFecha(d.hasta)}`}
              valorKpi={c.acumuladoAnio!.valorKpi}
              filas={c.acumuladoAnio!.filas}
            />
          ))}
      </div>
    </Panel>
  );
}

/** Un panel por sección (mismo id que el configurador); null = no se pinta. */
const PANELES: Record<SeccionReporteId, (p: PP) => ReactNode> = {
  resumenBreve: PanelResumen,
  tablaProyectos: PanelesProyectos,
  disponibilidad: PanelDisponibilidad,
  presupuestoPartidas: PanelPresupuesto,
  mesVsMes: PanelMesVsMes,
  flotaPorProyecto: PanelFlota,
  proximosServicios: PanelProximos,
  unidadesNoDisponibles: PanelNoDisponibles,
  siniestros: PanelSiniestros,
  ocSinPagar: PanelOc,
  apoyosComprasFinanzas: PanelApoyos,
  checklistsPendientes: PanelChecklists,
  checklistsRealizados: PanelRealizados,
  movimientoSinTurno: PanelSinTurno,
  gpsSinMovimiento: PanelGps,
  datosAdicionales: PanelDatos,
};

export function BloqueReporte({ datos, secciones, tendencia, token, bloquePorProyecto, datosProyecto }: { datos: EstatusFlota; secciones: SeccionReporteId[]; tendencia: PuntoTendencia[]; token: string; bloquePorProyecto: Record<string, string>; datosProyecto: Record<string, EstatusFlota> }) {
  const conProyecto = datos.filasProyecto.length > 1;
  const i = tendencia.findIndex((p) => p.token === token);
  return (
    <>
      <Kpis d={datos} visibles={new Set(secciones)} previo={i > 0 ? tendencia[i - 1] : null} conProyecto={conProyecto} bloquePorProyecto={bloquePorProyecto} datosProyecto={datosProyecto} />
      {tendencia.length >= 2 && <PanelTendencia puntos={tendencia} token={token} />}
      <div className="rl-grid">
        {secciones.map((id) => {
          const Seccion = PANELES[id];
          return <Seccion key={id} d={datos} conProyecto={conProyecto} bloquePorProyecto={bloquePorProyecto} tendencia={tendencia} datosProyecto={datosProyecto} />;
        })}
      </div>
    </>
  );
}
