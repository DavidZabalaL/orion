import type { CSSProperties, ReactNode } from "react";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { CATEGORIA_GASTO_LABEL } from "@/lib/categorias-gasto";
import { TIPO_VEHICULO_LABEL } from "@/lib/estatus";
import { fmtFecha } from "@/lib/formato";
import { formatearValorBI } from "@/lib/bi/formato-valor";
import { colorParaValor, promedioDe } from "@/lib/bi/reglas-color";
import { AGRUPACION_TEMPORAL_LABEL, type CampoExtraResultado } from "@/lib/reportes/campos-extra-tipos";
import { LABEL_MOTIVO, TIPO_SINIESTRO_LABEL, ESTATUS_SINIESTRO_LABEL, ESTATUS_GASTO_LABEL } from "@/lib/reportes/estatus-flota-labels";
import { SECCION_REPORTE_LABEL, type SeccionReporteId } from "@/lib/reportes/estatus-flota-secciones";
import type { ApoyoReporteItem, EstatusFlota, UnidadReporteItem } from "@/lib/reportes/estatus-flota";
import { labelStyle, panelStyle } from "@/components/ui/table";
import { FilaEnlace } from "./fila-enlace";
import {
  cambioMes,
  columnasGasto,
  estadoPresupuesto,
  fmtCambioMes,
  fmtMxn,
  fmtMxnCompacto,
  fmtNum,
  fmtPct,
  fmtValorMes,
  totalFilasProyecto,
  type ColumnasGasto,
} from "./reglas-reporte";

/**
 * Un bloque (General o un proyecto) de la página pública del reporte: las
 * secciones en el orden configurado, cada una plegable con su resumen de una
 * línea a la vista mientras está cerrada. Mismas reglas que el PDF
 * (EstatusFlotaDocument): un solo % de disponibilidad, rojo solo si se excede
 * el presupuesto y gris para las no disponibles.
 */

const texto: CSSProperties = { fontFamily: "var(--font-ui)", fontSize: "var(--text-md)", color: "var(--field-text)" };
const textoSuave: CSSProperties = { fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text)" };
const subtitulo: CSSProperties = { fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600, color: "var(--sidebar-text-active)" };
const NUM = "text-right tabular-nums whitespace-nowrap";
const fila: CSSProperties = { fontWeight: 700 };

const ABIERTAS: SeccionReporteId[] = ["resumenBreve", "tablaProyectos", "disponibilidad"];

/** Encabezado: la etiqueta del configurador sin su aclaración entre paréntesis. */
const tituloSeccion = (id: SeccionReporteId) => SECCION_REPORTE_LABEL[id].replace(/ \(.*\)$/, "");
const plural = (n: number, uno: string, varios: string) => `${fmtNum(n)} ${n === 1 ? uno : varios}`;
const etiquetaMotivo = (m: keyof typeof LABEL_MOTIVO | "SIN_MOTIVO") => (m === "SIN_MOTIVO" ? "Sin motivo" : LABEL_MOTIVO[m]);
const etiquetaPartida = (c: string) => CATEGORIA_GASTO_LABEL[c] ?? c;

function Seccion({ id, resumen, children }: { id: SeccionReporteId; resumen: ReactNode; children: ReactNode }) {
  return (
    <details open={ABIERTAS.includes(id)} className="group rounded-xl" style={panelStyle}>
      <summary className="grid cursor-pointer list-none grid-cols-[auto_1fr] items-start gap-x-2 rounded-xl px-4 py-3 [&::-webkit-details-marker]:hidden">
        <ChevronRight size={18} aria-hidden className="mt-px transition-transform group-open:rotate-90" style={{ color: "var(--sidebar-text)" }} />
        <h3 style={{ fontFamily: "var(--font)", fontSize: "var(--text-md)", fontWeight: 600, color: "var(--sidebar-text-active)" }}>{tituloSeccion(id)}</h3>
        <span className="col-start-2 line-clamp-1 group-open:hidden" style={textoSuave}>
          {resumen}
        </span>
      </summary>
      <div className="flex flex-col gap-4 px-4 pb-4">{children}</div>
    </details>
  );
}

function Vacio({ children }: { children: ReactNode }) {
  return <p style={{ ...textoSuave, fontStyle: "italic" }}>{children}</p>;
}

type Encabezado = string | { label: string; num: true };
const num = (label: string): Encabezado => ({ label, num: true });

/** Tabla con desplazamiento horizontal en el celular; los estilos van en la tabla y no en cada celda, para no inflar listas largas. */
function Tabla({ etiqueta, encabezados, minWidth = 480, children }: { etiqueta: string; encabezados: Encabezado[]; minWidth?: number; children: ReactNode }) {
  return (
    // relative: los sr-only (position: absolute) de las celdas se recortan aquí; si no, ensanchan la página y el celular la aleja.
    <div className="relative overflow-x-auto" role="region" aria-label={etiqueta} tabIndex={0}>
      <table
        className="w-full border-collapse [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_th]:px-3 [&_th]:py-2 [&_tr]:border-b [&_tr]:border-(--field-border)"
        style={{ minWidth, fontFamily: "var(--font-ui)", fontSize: "var(--text-base)", color: "var(--field-text)" }}
      >
        <thead>
          <tr>
            {encabezados.map((e) => {
              const { label, num: esNum } = typeof e === "string" ? { label: e, num: false } : e;
              return (
                <th key={label} scope="col" className={`whitespace-nowrap ${esNum ? "text-right" : "text-left"}`} style={labelStyle}>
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

function Dato({ etiqueta, valor, detalle }: { etiqueta: string; valor: ReactNode; detalle?: ReactNode }) {
  return (
    <div className="rounded-lg p-3" style={{ background: "var(--color-surface-3)" }}>
      <div style={labelStyle}>{etiqueta}</div>
      <div className="mt-1 tabular-nums" style={{ fontFamily: "var(--font-mono)", fontSize: "var(--text-2xl)", fontWeight: 700, color: "var(--sidebar-text-active)" }}>
        {valor}
      </div>
      {detalle && <div className="mt-1" style={textoSuave}>{detalle}</div>}
    </div>
  );
}

/** «a + b + c = total»: los conteos se leen cuadrados sin conocer la plataforma. */
function Ecuacion({ partes, total }: { partes: { n: number; etiqueta: string; gris?: boolean }[]; total: { n: number; etiqueta: string } }) {
  const termino = (n: number, etiqueta: string, gris?: boolean) => (
    <span style={gris ? { color: "var(--sidebar-text)" } : undefined}>
      <strong className="tabular-nums" style={{ fontFamily: "var(--font-mono)", fontSize: "var(--text-lg)" }}>{fmtNum(n)}</strong> {etiqueta}
    </span>
  );
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1" style={texto}>
      {partes.map((p, i) => (
        <span key={p.etiqueta} className="inline-flex items-baseline gap-x-2">
          {i > 0 && <span style={textoSuave}>+</span>}
          {termino(p.n, p.etiqueta, p.gris)}
        </span>
      ))}
      <span style={textoSuave}>=</span>
      {termino(total.n, total.etiqueta)}
    </p>
  );
}

/** % del presupuesto: verde hasta 100 %, rojo solo si se excede; sin presupuesto, gris. */
function PctPresupuesto({ pct }: { pct: number | null }) {
  const estado = estadoPresupuesto(pct);
  return (
    <span className="tabular-nums" style={{ fontWeight: 600, color: estado === "excedido" ? "var(--rep-excedido)" : estado === "dentro" ? "var(--rep-ok)" : "var(--sidebar-text)" }}>
      {pct === null ? "sin presupuesto" : fmtPct(pct)}
      {estado === "excedido" && <span className="sr-only"> (excedido)</span>}
    </span>
  );
}

/** Ancho topado a 100 %; el % que se muestra junto a la barra va sin tope. */
function BarraPresupuesto({ pct }: { pct: number | null }) {
  return (
    <div className="mt-1 h-1.5 rounded-full" style={{ background: "var(--chip)" }} aria-hidden>
      {pct !== null && (
        <div className="h-1.5 rounded-full" style={{ width: `${Math.min(100, pct)}%`, background: estadoPresupuesto(pct) === "excedido" ? "var(--color-status-escena)" : "var(--color-status-cerrado)" }} />
      )}
    </div>
  );
}

function CeldasProyecto(f: { disponibles: number; total: number; sla: number | null; gasto: ColumnasGasto; gastoTotal: number; ejercido: number; presupuesto: number; pct: number | null }) {
  return (
    <>
      <td className={NUM}>
        {fmtNum(f.disponibles)}/{fmtNum(f.total)}
      </td>
      <td className={NUM}>{fmtPct(f.sla)}</td>
      <td className={NUM}>{fmtMxn(f.gasto.gasolina)}</td>
      <td className={NUM}>{fmtMxn(f.gasto.casetas)}</td>
      <td className={NUM}>{fmtMxn(f.gasto.mantenimiento)}</td>
      <td className={NUM}>{fmtMxn(f.gasto.otros)}</td>
      <td className={NUM} style={fila}>
        {fmtMxn(f.gastoTotal)}
      </td>
      <td className={NUM}>
        {fmtMxnCompacto(f.ejercido)}
        {f.pct !== null && ` / ${fmtMxnCompacto(f.presupuesto)}`} · <PctPresupuesto pct={f.pct} />
        <BarraPresupuesto pct={f.pct} />
      </td>
    </>
  );
}

function TablaUnidades({ etiqueta, filas, columnaDetalle, vacio }: { etiqueta: string; filas: UnidadReporteItem[]; columnaDetalle: string; vacio: string }) {
  return (
    <div className="flex flex-col gap-2">
      <h4 style={subtitulo}>
        {etiqueta} ({fmtNum(filas.length)})
      </h4>
      {filas.length === 0 ? (
        <Vacio>{vacio}</Vacio>
      ) : (
        <Tabla etiqueta={etiqueta} encabezados={["Unidad", "Proyecto", columnaDetalle]}>
          {filas.map((u) => (
            <tr key={u.numeroEconomico}>
              <td>
                <strong>{u.numeroEconomico}</strong>
                {u.vehiculo && <span style={textoSuave}> · {u.vehiculo}</span>}
              </td>
              <td>{u.proyecto ?? "—"}</td>
              <td>{u.detalle}</td>
            </tr>
          ))}
        </Tabla>
      )}
    </div>
  );
}

function TablaApoyos({ etiqueta, items }: { etiqueta: string; items: ApoyoReporteItem[] }) {
  return (
    <div className="flex flex-col gap-2">
      <h4 style={subtitulo}>
        {etiqueta} ({plural(items.length, "solicitud", "solicitudes")} · {fmtMxn(items.reduce((a, x) => a + x.costo, 0))})
      </h4>
      {items.length === 0 ? (
        <Vacio>Sin solicitudes registradas.</Vacio>
      ) : (
        <Tabla etiqueta={etiqueta} minWidth={860} encabezados={["Fecha", "Unidad", "Proyecto", "Concepto", "Proveedor", "Estatus", "ODC / SC", num("Importe")]}>
          {items.map((a) => (
            <tr key={a.id}>
              <td className="whitespace-nowrap">{fmtFecha(a.fecha)}</td>
              <td>{a.numeroEconomico ?? "—"}</td>
              <td>{a.proyecto ?? "—"}</td>
              <td>{a.descripcion ?? a.servicio ?? etiquetaPartida(a.categoria)}</td>
              <td>{a.proveedor ?? "—"}</td>
              <td>{ESTATUS_GASTO_LABEL[a.estatus] ?? a.estatus}</td>
              <td>{[a.odc && `ODC: ${a.odc}`, a.sc && `SC: ${a.sc}`].filter(Boolean).join(" · ") || "—"}</td>
              <td className={NUM}>{fmtMxn(a.costo)}</td>
            </tr>
          ))}
        </Tabla>
      )}
    </div>
  );
}

function CampoExtra({ c, titulo, detalle, valorKpi, filas }: { c: CampoExtraResultado; titulo: string; detalle: string; valorKpi?: number; filas?: { label: string; valor: number }[] }) {
  if (c.tipoVisualizacion === "kpi") {
    const color = colorParaValor(valorKpi ?? 0, c.campoLabel, c.reglasColor);
    return <Dato etiqueta={titulo} valor={<span style={color ? { color } : undefined}>{formatearValorBI(valorKpi ?? 0, c.sufijo)}</span>} detalle={detalle} />;
  }
  const lista = filas ?? [];
  const max = Math.max(0, ...lista.map((f) => f.valor));
  const promedio = promedioDe(lista.map((f) => f.valor));
  return (
    <div className="flex flex-col gap-2 rounded-lg p-3" style={{ background: "var(--color-surface-3)" }}>
      <div style={labelStyle}>{titulo}</div>
      {lista.length === 0 ? (
        <Vacio>Sin datos.</Vacio>
      ) : (
        <ul className="flex flex-col gap-2">
          {lista.map((f) => (
            <li key={f.label}>
              <div className="flex justify-between gap-2" style={{ ...texto, fontSize: "var(--text-sm)" }}>
                <span>{f.label}</span>
                <span className="tabular-nums">{formatearValorBI(f.valor, c.sufijo)}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full" style={{ background: "var(--chip)" }} aria-hidden>
                <div className="h-1.5 rounded-full" style={{ width: `${max > 0 ? Math.max(2, (f.valor / max) * 100) : 0}%`, background: colorParaValor(f.valor, f.label, c.reglasColor, promedio) ?? "var(--color-primary)" }} />
              </div>
            </li>
          ))}
        </ul>
      )}
      <div style={textoSuave}>{detalle}</div>
    </div>
  );
}

type Contenido = { resumen: ReactNode; contenido: ReactNode } | null;

/** Un renderizador por sección (mismo id que el configurador). null = no se pinta (p. ej. sin datos adicionales elegidos). */
const SECCIONES: Record<SeccionReporteId, (d: EstatusFlota, anclas: Map<string, string>) => Contenido> = {
  // Las fotos no guardan los KPIs del dashboard abierto al generar el reporte.
  indicadoresDashboard: () => null,

  resumenBreve: (d) => ({
    resumen: d.resumenTexto[0] ?? "Sin resumen para este periodo.",
    contenido:
      d.resumenTexto.length === 0 ? (
        <Vacio>Sin resumen para este periodo.</Vacio>
      ) : (
        <ul className="flex list-disc flex-col gap-1.5 pl-5" style={texto}>
          {d.resumenTexto.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      ),
  }),

  tablaProyectos: (d, anclas) => {
    const t = totalFilasProyecto(d.filasProyecto);
    return {
      resumen: `${plural(d.filasProyecto.length, "proyecto", "proyectos")} · ${fmtMxnCompacto(t.gastoTotal)} de gasto en el periodo`,
      contenido:
        d.filasProyecto.length === 0 ? (
          <Vacio>Sin proyectos en este alcance.</Vacio>
        ) : (
          <Tabla
            etiqueta="Por proyecto"
            minWidth={940}
            encabezados={["Proyecto", num("Unidades disp./total"), num("SLA"), num("Gasolina"), num("Casetas"), num("Mantenimiento"), num("Otros"), num("Total del periodo"), num("Ejercido anual / presupuesto")]}
          >
            {d.filasProyecto.map((f, i) => {
              const ancla = anclas.get(f.proyecto);
              return (
                <FilaEnlace key={`${f.proyecto}-${i}`} destino={ancla}>
                  <td className="min-w-36">
                    {ancla ? (
                      <a href={`#${ancla}`} className="underline-offset-2 hover:underline" style={{ color: "var(--rep-enlace)", fontWeight: 600 }}>
                        {f.proyecto}
                      </a>
                    ) : (
                      f.proyecto
                    )}
                  </td>
                  <CeldasProyecto disponibles={f.disponiblesAlCorte} total={f.totalUnidades} sla={f.slaPromedio} gasto={columnasGasto(f.gastoPorCategoria)} gastoTotal={f.gastoTotal} ejercido={f.gastoAcumuladoAnio} presupuesto={f.presupuestoAnual} pct={f.pctPresupuestoAnual} />
                </FilaEnlace>
              );
            })}
            {d.filasProyecto.length > 1 && (
              <tr style={fila}>
                <td>Total</td>
                <CeldasProyecto disponibles={t.disponiblesAlCorte} total={t.totalUnidades} sla={d.slaPromedio} gasto={t.gasto} gastoTotal={t.gastoTotal} ejercido={t.gastoAcumuladoAnio} presupuesto={t.presupuestoAnual} pct={t.pctPresupuestoAnual} />
              </tr>
            )}
          </Tabla>
        ),
    };
  },

  disponibilidad: (d) => {
    const c = d.cuadre;
    return {
      resumen: `SLA ${fmtPct(d.slaPromedio)} · ${fmtNum(c.disponiblesAlCorte)} de ${plural(c.activas, "unidad disponible", "unidades disponibles")} al corte`,
      contenido: (
        <>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_1fr]">
            <Dato etiqueta="SLA del periodo" valor={fmtPct(d.slaPromedio)} detalle={`Disponibilidad promedio del ${fmtFecha(d.desde)} al ${fmtFecha(d.hasta)}`} />
            <div className="flex flex-col justify-center gap-2 rounded-lg p-3" style={{ background: "var(--color-surface-3)" }}>
              <div style={labelStyle}>Unidades al corte del {fmtFecha(d.hasta)}</div>
              <Ecuacion
                partes={[
                  { n: c.disponiblesAlCorte, etiqueta: "disponibles" },
                  { n: c.noDisponiblesAlCorte, etiqueta: "no disponibles", gris: true },
                ]}
                total={{ n: c.activas, etiqueta: "activas" }}
              />
              {d.porMotivo.length > 0 && <p style={textoSuave}>No disponibles por motivo: {d.porMotivo.map((m) => `${etiquetaMotivo(m.motivo)} ${fmtNum(m.cantidad)}`).join(" · ")}</p>}
              {c.bajas > 0 && <p style={textoSuave}>De {plural(c.registradas, "unidad registrada", "unidades registradas")}, {plural(c.bajas, "está dada de baja y no cuenta", "están dadas de baja y no cuentan")}.</p>}
            </div>
          </div>
          {c.notas.length > 0 && (
            <ul className="flex list-disc flex-col gap-1 pl-5" style={textoSuave}>
              {c.notas.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
        </>
      ),
    };
  },

  presupuestoPartidas: (d) => {
    const pctTotal = d.presupuestoAnual > 0 ? (d.gastoAcumuladoAnio / d.presupuestoAnual) * 100 : null;
    const excedidas = d.presupuestoPorPartida.filter((p) => estadoPresupuesto(p.pct) === "excedido").length;
    return {
      resumen: (
        <>
          Ejercido {fmtMxnCompacto(d.gastoAcumuladoAnio)} de {fmtMxnCompacto(d.presupuestoAnual)} ({fmtPct(pctTotal)})
          {excedidas > 0 && <span style={{ color: "var(--rep-excedido)", fontWeight: 600 }}> · {plural(excedidas, "partida excedida", "partidas excedidas")}</span>}
        </>
      ),
      contenido:
        d.presupuestoPorPartida.length === 0 ? (
          <Vacio>Sin presupuesto ni gasto por partida en el año.</Vacio>
        ) : (
          <ul className="flex flex-col gap-3" style={texto}>
            {[...d.presupuestoPorPartida.map((p) => ({ ...p, etiqueta: etiquetaPartida(p.categoria) })), { categoria: "total", etiqueta: "Total del año", presupuestoAnual: d.presupuestoAnual, ejercido: d.gastoAcumuladoAnio, pct: pctTotal }].map((p) => (
              <li key={p.categoria} style={p.categoria === "total" ? fila : undefined}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span>{p.etiqueta}</span>
                  <span className="tabular-nums" style={{ fontSize: "var(--text-sm)" }}>
                    {fmtMxn(p.ejercido)}
                    {p.presupuestoAnual > 0 && ` de ${fmtMxn(p.presupuestoAnual)}`} · <PctPresupuesto pct={p.pct} />
                  </span>
                </div>
                <BarraPresupuesto pct={p.pct} />
              </li>
            ))}
          </ul>
        ),
    };
  },

  mesVsMes: (d) => {
    const m = d.mesVsMes;
    if (!m) return { resumen: "Sin un mes completo anterior para comparar.", contenido: <Vacio>Sin un mes completo anterior para comparar.</Vacio> };
    const cambios = m.filas.map(cambioMes);
    return {
      resumen: `${m.mesActual.etiqueta} contra ${m.mesAnterior.etiqueta}: ${cambios.filter((c) => c?.mejora === true).length} mejoran · ${cambios.filter((c) => c?.mejora === false).length} empeoran`,
      contenido: (
        <Tabla etiqueta="Mes contra mes" encabezados={["Indicador", num(m.mesActual.etiqueta), num(m.mesAnterior.etiqueta), num("Cambio")]}>
          {m.filas.map((f, i) => {
            const c = cambios[i];
            return (
              <tr key={f.indicador}>
                <td>{f.indicador}</td>
                <td className={NUM}>{fmtValorMes(f.actual, f.formato)}</td>
                <td className={NUM}>{fmtValorMes(f.anterior, f.formato)}</td>
                {/* Verde si mejora; si empeora, gris (nunca rojo). La flecha solo dice si subió o bajó. */}
                <td className={NUM} style={{ fontWeight: 600, color: c?.mejora ? "var(--rep-ok)" : "var(--sidebar-text)" }}>
                  {c ? (
                    <>
                      <span aria-hidden>{c.diferencia > 0 ? "▲ " : c.diferencia < 0 ? "▼ " : ""}</span>
                      {fmtCambioMes(c.diferencia, f.formato)}
                      <span className="sr-only">{c.mejora === null ? " (sin cambio)" : c.mejora ? " (mejora)" : " (empeora)"}</span>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            );
          })}
        </Tabla>
      ),
    };
  },

  flotaPorProyecto: (d) => {
    const tipos = (["CAMIONETA", "GRUA", "AUTO", "MOTO", "OTRO"] as const).filter((t) => d.flotaPorProyecto.some((p) => (p.porTipo[t] ?? 0) > 0));
    const total = d.flotaPorProyecto.reduce((a, p) => a + p.total, 0);
    return {
      resumen: `${plural(total, "unidad activa", "unidades activas")} en ${plural(d.flotaPorProyecto.length, "proyecto", "proyectos")}`,
      contenido:
        d.flotaPorProyecto.length === 0 ? (
          <Vacio>Sin unidades activas.</Vacio>
        ) : (
          <Tabla etiqueta="Flota por proyecto" encabezados={["Proyecto", ...tipos.map((t) => num(TIPO_VEHICULO_LABEL[t])), num("Total")]}>
            {d.flotaPorProyecto.map((p) => (
              <tr key={p.proyecto}>
                <td>{p.proyecto}</td>
                {tipos.map((t) => (
                  <td key={t} className={NUM}>
                    {fmtNum(p.porTipo[t] ?? 0)}
                  </td>
                ))}
                <td className={NUM} style={fila}>
                  {fmtNum(p.total)}
                </td>
              </tr>
            ))}
          </Tabla>
        ),
    };
  },

  proximosServicios: (d) => ({
    resumen: d.proximosServicios.length === 0 ? "Sin servicios programados en los próximos 7 días" : `${plural(d.proximosServicios.length, "servicio", "servicios")} en los próximos 7 días`,
    contenido:
      d.proximosServicios.length === 0 ? (
        <Vacio>Sin mantenimiento programado en los próximos 7 días.</Vacio>
      ) : (
        <Tabla etiqueta="Próximos servicios" encabezados={["Unidad", "Proyecto", "Servicio", "Fecha"]}>
          {d.proximosServicios.map((s, i) => (
            <tr key={`${s.numeroEconomico}-${i}`}>
              <td>
                <strong>{s.numeroEconomico}</strong>
              </td>
              <td>{s.proyecto ?? "—"}</td>
              <td>{etiquetaPartida(s.categoria)}</td>
              <td className="whitespace-nowrap">{fmtFecha(s.fecha)}</td>
            </tr>
          ))}
        </Tabla>
      ),
  }),

  unidadesNoDisponibles: (d) => ({
    resumen: d.indisponibilidadDetalle.length === 0 ? "Todas las unidades activas estaban disponibles al corte" : `${plural(d.indisponibilidadDetalle.length, "unidad no disponible", "unidades no disponibles")} al corte`,
    contenido:
      d.indisponibilidadDetalle.length === 0 ? (
        <Vacio>Todas las unidades activas estaban disponibles al corte.</Vacio>
      ) : (
        <Tabla etiqueta="Unidades no disponibles" minWidth={900} encabezados={["Unidad", "Tipo", "Proyecto", "Motivo", "Descripción", "Ingreso", "Salida est.", num("Gasto")]}>
          {[...d.indisponibilidadDetalle]
            .sort((a, b) => etiquetaMotivo(a.motivo).localeCompare(etiquetaMotivo(b.motivo)) || a.numeroEconomico.localeCompare(b.numeroEconomico, "es", { numeric: true }))
            .map((u) => (
              <tr key={u.numeroEconomico}>
                <td>
                  <strong>{u.numeroEconomico}</strong>
                  {u.vehiculo && <span style={textoSuave}> · {u.vehiculo}</span>}
                </td>
                <td>{u.tipoVehiculo ? TIPO_VEHICULO_LABEL[u.tipoVehiculo] : "—"}</td>
                <td>{u.proyecto ?? "—"}</td>
                <td>{etiquetaMotivo(u.motivo)}</td>
                <td>{u.motivoDetalle ?? "—"}</td>
                <td className="whitespace-nowrap">{u.fechaIngresoTaller ? fmtFecha(u.fechaIngresoTaller) : "—"}</td>
                <td className="whitespace-nowrap">{u.fechaEstimadaSalida ? fmtFecha(u.fechaEstimadaSalida) : "—"}</td>
                <td className={NUM}>{u.costoMantenimiento !== null ? fmtMxn(u.costoMantenimiento) : "—"}</td>
              </tr>
            ))}
        </Tabla>
      ),
  }),

  siniestros: (d) => ({
    resumen: `${plural(d.siniestrosPeriodo, "siniestro", "siniestros")} en el periodo · ${fmtNum(d.siniestrosAcumuladoAnio)} en el año`,
    contenido:
      d.siniestrosDetalle.length === 0 ? (
        <Vacio>Sin siniestros en el periodo ({fmtNum(d.siniestrosAcumuladoAnio)} acumulados en el año).</Vacio>
      ) : (
        <Tabla etiqueta="Siniestros del periodo" minWidth={900} encabezados={["Folio", "Fecha", "Unidad", "Proyecto", "Tipo", "Estatus", num("Costo / est."), "Descripción"]}>
          {d.siniestrosDetalle.map((s) => (
            <tr key={s.id}>
              <td className="whitespace-nowrap">
                <strong>{s.folio}</strong>
              </td>
              <td className="whitespace-nowrap">{fmtFecha(s.fecha)}</td>
              <td>
                {s.numeroEconomico}
                {s.vehiculo && <span style={textoSuave}> · {s.vehiculo}</span>}
              </td>
              <td>{s.proyecto ?? "—"}</td>
              <td>{TIPO_SINIESTRO_LABEL[s.tipo] ?? s.tipo}</td>
              <td>{ESTATUS_SINIESTRO_LABEL[s.estatus] ?? s.estatus}</td>
              <td className={NUM}>{s.costo !== null ? fmtMxn(s.costo) : "—"}</td>
              <td>{s.descripcion}</td>
            </tr>
          ))}
        </Tabla>
      ),
  }),

  ocSinPagar: (d) => {
    const o = d.ocSinPagar;
    return {
      resumen: o.total === 0 ? "Sin OC pendientes de pago al corte" : `${fmtNum(o.total)} OC sin pagar · ${fmtMxnCompacto(o.monto)}${o.scSinOdc > 0 ? ` · ${fmtNum(o.scSinOdc)} SC sin ODC` : ""}`,
      contenido:
        o.total === 0 ? (
          <Vacio>Sin órdenes de compra pendientes de pago al corte.</Vacio>
        ) : (
          <>
            <Tabla etiqueta="OC sin pagar por estatus" minWidth={360} encabezados={["Estatus", num("Cantidad"), num("Monto")]}>
              {o.porEstatus.map((g) => (
                <tr key={g.estatus}>
                  <td>{ESTATUS_GASTO_LABEL[g.estatus] ?? g.estatus}</td>
                  <td className={NUM}>{fmtNum(g.cantidad)}</td>
                  <td className={NUM}>{fmtMxn(g.monto)}</td>
                </tr>
              ))}
              <tr style={fila}>
                <td>Total</td>
                <td className={NUM}>{fmtNum(o.total)}</td>
                <td className={NUM}>{fmtMxn(o.monto)}</td>
              </tr>
            </Tabla>
            <p style={textoSuave}>{plural(o.scSinOdc, "solicitud de compra (SC) todavía sin orden de compra (ODC)", "solicitudes de compra (SC) todavía sin orden de compra (ODC)")}.</p>
            {o.porEstatus.map((g) => {
              const items = o.items.filter((it) => it.estatus === g.estatus);
              if (items.length === 0) return null;
              return (
                <details key={g.estatus} className="group/oc">
                  <summary className="flex cursor-pointer list-none items-center gap-2 py-1 [&::-webkit-details-marker]:hidden" style={subtitulo}>
                    <ChevronRight size={16} aria-hidden className="transition-transform group-open/oc:rotate-90" style={{ color: "var(--sidebar-text)" }} />
                    {ESTATUS_GASTO_LABEL[g.estatus] ?? g.estatus} · {fmtNum(g.cantidad)} OC · {fmtMxn(g.monto)}
                  </summary>
                  {items.length < g.cantidad && <p style={textoSuave}>Se muestran {fmtNum(items.length)} de {fmtNum(g.cantidad)}.</p>}
                  <Tabla etiqueta={`OC ${ESTATUS_GASTO_LABEL[g.estatus] ?? g.estatus}`} minWidth={820} encabezados={["Fecha", "Proyecto", "Unidad", "Partida", "Proveedor", "SC / ODC", num("Monto")]}>
                    {items.map((it) => (
                      <tr key={it.id}>
                        <td className="whitespace-nowrap">{fmtFecha(it.fecha)}</td>
                        <td>{it.proyecto ?? "—"}</td>
                        <td>{it.numeroEconomico ?? "—"}</td>
                        <td>{etiquetaPartida(it.categoria)}</td>
                        <td>{it.proveedor ?? "—"}</td>
                        <td>{[it.sc && `SC: ${it.sc}`, it.odc && `ODC: ${it.odc}`].filter(Boolean).join(" · ") || "—"}</td>
                        <td className={NUM}>{fmtMxn(it.costo)}</td>
                      </tr>
                    ))}
                  </Tabla>
                </details>
              );
            })}
          </>
        ),
    };
  },

  apoyosComprasFinanzas: (d) => {
    const todos = [...d.apoyosCompras, ...d.apoyosFinanzas, ...d.apoyosOtros];
    return {
      resumen: todos.length === 0 ? "Sin solicitudes de apoyo" : `${plural(todos.length, "solicitud", "solicitudes")} · ${fmtMxnCompacto(todos.reduce((a, x) => a + x.costo, 0))}`,
      contenido: (
        <>
          <TablaApoyos etiqueta="Apoyos de compras" items={d.apoyosCompras} />
          <TablaApoyos etiqueta="Apoyos de finanzas" items={d.apoyosFinanzas} />
          {d.apoyosOtros.length > 0 && <TablaApoyos etiqueta="Otros apoyos" items={d.apoyosOtros} />}
        </>
      ),
    };
  },

  checklistsPendientes: (d) => {
    const diario = d.checklistDiario;
    const semanal = d.checklistSemanal;
    return {
      resumen: `Diario ${fmtPct(diario.pct)} · Semanal ${fmtPct(semanal.pct)}`,
      contenido: (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Dato
              etiqueta="Checklist diario"
              valor={fmtPct(diario.pct)}
              detalle={diario.diasConCambio === 0 ? "Sin cambios de operador en Mi Turno en el periodo." : `${fmtNum(diario.diasConDiario)} de ${plural(diario.diasConCambio, "día", "días")} con cambio de operador en Mi Turno tuvieron diario.`}
            />
            <Dato
              etiqueta="Checklist semanal"
              valor={fmtPct(semanal.pct)}
              detalle={`${fmtNum(semanal.conSemanal)} de ${plural(semanal.disponibles, "unidad disponible", "unidades disponibles")} con semanal en el periodo.`}
            />
          </div>
          <TablaUnidades etiqueta="Diarios: días con cambio de operador sin diario" filas={d.checklistsPendientes.diarios} columnaDetalle="Días sin diario" vacio="Todos los días con cambio de operador tuvieron diario." />
          <TablaUnidades etiqueta="Semanales: disponibles sin semanal" filas={d.checklistsPendientes.semanales} columnaDetalle="Disponibilidad al corte" vacio="Todas las unidades disponibles tienen checklist semanal." />
        </>
      ),
    };
  },

  checklistsRealizados: (d) => ({
    resumen: `${plural(d.checklistsRealizados.diarios.length, "unidad", "unidades")} con diario · ${fmtNum(d.checklistsRealizados.semanales.length)} con semanal`,
    contenido: (
      <>
        <TablaUnidades etiqueta="Diarios realizados" filas={d.checklistsRealizados.diarios} columnaDetalle="Checklists" vacio="Ninguna unidad registró checklist diario en el periodo." />
        <TablaUnidades etiqueta="Semanales realizados" filas={d.checklistsRealizados.semanales} columnaDetalle="Checklists" vacio="Ninguna unidad registró checklist semanal en el periodo." />
      </>
    ),
  }),

  movimientoSinTurno: (d) => ({
    resumen:
      d.movimientoSinTurno.length === 0 ? (
        "Sin alertas: toda la operación del periodo tuvo turno"
      ) : (
        <span className="inline-flex items-center gap-1.5">
          <AlertTriangle size={14} aria-hidden style={{ color: "var(--color-status-revision)" }} />
          {plural(d.movimientoSinTurno.length, "unidad se movió", "unidades se movieron")} sin nadie en turno
        </span>
      ),
    contenido: (
      <>
        {/* Alerta, no falla: estilo de advertencia (ámbar), nunca rojo. */}
        <p className="flex items-start gap-2 rounded-lg p-3" style={{ ...texto, background: "var(--status-revision-bg)", borderLeft: "3px solid var(--color-status-revision)" }}>
          <AlertTriangle size={16} aria-hidden className="mt-0.5 shrink-0" style={{ color: "var(--color-status-revision)" }} />
          Días en que la unidad recorrió 1 km o más según el GPS sin que nadie la tuviera tomada en Mi Turno.
        </p>
        <TablaUnidades etiqueta="Unidades con movimiento sin turno" filas={d.movimientoSinTurno} columnaDetalle="Días con movimiento sin turno" vacio="Toda la operación del periodo tuvo turno registrado." />
      </>
    ),
  }),

  gpsSinMovimiento: (d) => {
    const c = d.cuadre;
    return {
      resumen: `${fmtNum(c.gpsSinMovimiento)} sin movimiento · ${fmtNum(c.gpsSinReporte)} sin reporte GPS`,
      contenido: (
        <>
          <Ecuacion
            partes={[
              { n: c.gpsMovieron, etiqueta: "se movieron" },
              { n: c.gpsSinMovimiento, etiqueta: "sin movimiento" },
              { n: c.gpsSinReporte, etiqueta: "sin reporte" },
            ]}
            total={{ n: c.activas, etiqueta: "activas" }}
          />
          <TablaUnidades etiqueta="Sin movimiento (menos de 1 km)" filas={d.gpsSinMovimiento} columnaDetalle="Recorrido" vacio="Todas las unidades que reportaron GPS se movieron." />
          <TablaUnidades etiqueta="Sin reporte GPS en el periodo" filas={d.gpsSinReporte} columnaDetalle="Último reporte" vacio="Todas las unidades reportaron GPS en el periodo." />
        </>
      ),
    };
  },

  datosAdicionales: (d) => {
    if (d.camposExtra.length === 0) return null;
    const periodo = `${fmtFecha(d.desde)} – ${fmtFecha(d.hasta)}`;
    return {
      resumen: plural(d.camposExtra.length, "dato elegido", "datos elegidos"),
      contenido: (
        <div className="grid gap-3 sm:grid-cols-2">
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
      ),
    };
  },
};

export function BloqueReporte({ datos, secciones, anclas }: { datos: EstatusFlota; secciones: SeccionReporteId[]; anclas: Map<string, string> }) {
  return (
    <div className="flex flex-col gap-3">
      {secciones.map((id) => {
        const s = SECCIONES[id](datos, anclas);
        return (
          s && (
            <Seccion key={id} id={id} resumen={s.resumen}>
              {s.contenido}
            </Seccion>
          )
        );
      })}
    </div>
  );
}
