"use client";

// Resultado del Asistente de cruces: tabla (filas = proyectos o unidades,
// columnas = métricas), gráfica de una métrica y tendencia de 6 meses.
import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown, BarChart3, FileSpreadsheet, LineChart, Table2 } from "lucide-react";
import { BiChart } from "@/components/bi/bi-chart";
import { colorParaValor, promedioDe } from "@/lib/bi/reglas-color";
import { exportarExcel } from "@/lib/exportar-excel";
import { formatearValorBI } from "@/lib/bi/formato-valor";
import { registrarAccesoBI } from "@/app/(app)/reportes/bi/actions";
import { compararPeriodos } from "@/app/(app)/dashboards/comparador-actions";
import { MAX_FILAS_DESGLOSE, variacion, etiquetaRango, type ConfigComparador, type ResultadoMetricaComparador } from "@/lib/bi/comparador-tipos";
import { ultimosMeses } from "@/lib/bi/asistente-nl";
import { fieldStyle, labelStyle, type ProyectoDisponible } from "@/components/bi/selectores-combinacion";

export const textoSecundario: React.CSSProperties = { fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" };
export const tarjeta: React.CSSProperties = { background: "var(--panel-bg)", boxShadow: "var(--shadow-sm)" };
export const chip: React.CSSProperties = { background: "var(--chip)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)" };

/** Resultado junto con la configuración exacta con que se calculó (los pasos pueden cambiar después). */
export type Calculado = { resultados: ResultadoMetricaComparador[]; config: ConfigComparador };

type Vista = "tabla" | "grafica" | "tendencia";
type Columna = { metrica: number; periodo: number | "delta" };

const estiloTabla: React.CSSProperties = { fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text-active)" };
const MAX_GRUPOS_GRAFICA = 12;
const MAX_LINEAS_TENDENCIA = 8;
const FMT_FECHA = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const FMT_MES = new Intl.DateTimeFormat("es-MX", { month: "short", year: "numeric", timeZone: "UTC" });
const fecha = (f: string, fmt = FMT_FECHA) => fmt.format(new Date(`${f}T00:00:00Z`));

const esPct = (r: ResultadoMetricaComparador) => r.sufijo.trim() === "%";
const conUnidad = (r: ResultadoMetricaComparador) => (r.sufijo.trim() && !r.nombre.includes(r.sufijo.trim()) ? `${r.nombre} (${r.sufijo.trim()})` : r.nombre);
const fmt = (v: number | null, sufijo: string) => (v === null ? "—" : formatearValorBI(v, sufijo));

/** Cambio contra la base como se muestra: % (o puntos si la métrica ya es un %, igual que el Comparador). */
function delta(r: ResultadoMetricaComparador, valores: (number | null)[]): number | null {
  const { diferencia, pct } = variacion(valores[0] ?? null, valores[1] ?? null);
  const d = esPct(r) ? diferencia : pct === null ? null : pct * 100;
  return d === null ? null : Math.round(d * 10) / 10;
}
const fmtDelta = (d: number | null, r: ResultadoMetricaComparador) => (d === null ? "—" : `${d > 0 ? "+" : ""}${formatearValorBI(d)}${esPct(r) ? " pp" : "%"}`);

const botonVista = (activo: boolean): React.CSSProperties => ({ ...chip, background: activo ? "var(--color-primary)" : "var(--chip)", color: activo ? "#fff" : "var(--sidebar-text)" });

export function ResultadoAsistente({
  calculado,
  hoy,
  proyectosDisponibles,
  economicosConFicha,
}: {
  calculado: Calculado;
  hoy: string;
  proyectosDisponibles: ProyectoDisponible[];
  /** Unidades con ficha consultable: solo esas etiquetas se vuelven enlace. */
  economicosConFicha: string[];
}) {
  const { resultados, config } = calculado;
  const porUnidad = config.desglose === "unidad";
  const dosPeriodos = config.periodos.length > 1;
  const [vista, setVista] = useState<Vista>("tabla");
  const [metricaSel, setMetricaSel] = useState(0);
  const [orden, setOrden] = useState<{ col: number; desc: boolean } | null>(null);
  const [tendencias, setTendencias] = useState<Record<number, { r: ResultadoMetricaComparador } | { error: string }>>({});
  const [cargandoTendencia, startTendencia] = useTransition();

  const columnas: Columna[] = resultados.flatMap((_, metrica) => (dosPeriodos ? [{ metrica, periodo: 0 }, { metrica, periodo: 1 }, { metrica, periodo: "delta" as const }] : [{ metrica, periodo: 0 }]));
  // Las unidades/proyectos elegidos aparecen aunque no tengan registros ("—", no 0).
  const elegidos = porUnidad ? (config.numerosEconomicos ?? []) : (config.proyectoIds ?? []).flatMap((id) => proyectosDisponibles.filter((p) => p.id === id).map((p) => p.nombre));
  const etiquetas = [...new Set([...resultados.flatMap((r) => r.filas.map((f) => f.label)), ...elegidos])];
  const mapas = resultados.map((r) => new Map(r.filas.map((f) => [f.label, f.valores])));
  const valorDe = (c: Columna, valores: (number | null)[]) => (c.periodo === "delta" ? delta(resultados[c.metrica], valores) : (valores[c.periodo] ?? null));
  const valorCelda = (c: Columna, label: string) => valorDe(c, mapas[c.metrica].get(label) ?? []);
  const valorTotal = (c: Columna) => valorDe(c, resultados[c.metrica].total);
  const promedios = columnas.map((c) => (c.periodo === "delta" ? undefined : promedioDe(etiquetas.map((l) => valorCelda(c, l)).filter((v): v is number => v !== null))));

  const filasOrdenadas = !orden
    ? etiquetas
    : [...etiquetas].sort((a, b) => {
        const va = valorCelda(columnas[orden.col], a);
        const vb = valorCelda(columnas[orden.col], b);
        if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1; // sin dato siempre al final
        return orden.desc ? vb - va : va - vb;
      });

  const ordenarPor = (col: number) => setOrden((o) => ({ col, desc: o?.col === col ? !o.desc : true }));

  const etiquetaPeriodo = (p: number) => `${p === 0 ? "Base" : "Contra"}: ${etiquetaRango(config.periodos[p])}`;
  const desdeMasAntiguo = config.periodos.reduce((min, p) => (p.desde < min ? p.desde : min), config.periodos[0].desde);
  const sinCobertura = resultados.filter((r) => r.datosDesde && r.datosDesde > desdeMasAntiguo);
  const truncado = resultados.some((r) => r.truncado);

  function enlace(label: string): string | null {
    if (porUnidad) return economicosConFicha.includes(label) ? `/unidades/${encodeURIComponent(label)}` : null;
    const p = proyectosDisponibles.find((x) => x.nombre === label);
    return p ? `/proyectos/${p.id}` : null;
  }

  function verTendencia(i: number) {
    if (tendencias[i]) return;
    startTendencia(async () => {
      const res = await compararPeriodos({ ...config, metricas: [config.metricas[i]], periodos: ultimosMeses(hoy) });
      setTendencias((prev) => ({ ...prev, [i]: res.ok ? { r: res.resultados[0] } : { error: res.error } }));
    });
  }

  function exportar() {
    const encabezado = (c: Columna) => {
      const r = resultados[c.metrica];
      if (c.periodo === "delta") return `${r.nombre} · cambio (${esPct(r) ? "pp" : "%"})`;
      return `${conUnidad(r)} · ${etiquetaRango(config.periodos[c.periodo])}`;
    };
    const fila = (label: string, valor: (c: Columna) => number | null) => [label, ...columnas.map((c) => valor(c) ?? "")];
    exportarExcel("asistente-cruce", [
      {
        nombre: "Cruce",
        headers: [porUnidad ? "Unidad" : "Proyecto", ...columnas.map(encabezado)],
        filas: [fila("Total", valorTotal), ...filasOrdenadas.map((l) => fila(l, (c) => valorCelda(c, l)))],
      },
    ]);
    const datasetIds = [...new Set(config.metricas.flatMap((m) => (m.tipo === "bi" ? [m.datasetId] : m.tipo === "cociente" ? [m.numerador.datasetId, m.denominador.datasetId] : ["unidades"])))];
    void registrarAccesoBI({ tipoRecurso: "comparador", accion: "exporto_excel", datasetIds, proyectoIds: config.proyectoIds ?? [] });
  }

  function encabezadoOrdenable(col: number, texto: React.ReactNode, key: string) {
    const activo = orden?.col === col;
    const Icono = !activo ? ArrowUpDown : orden.desc ? ArrowDown : ArrowUp;
    return (
      <th key={key} scope="col" aria-sort={activo ? (orden.desc ? "descending" : "ascending") : "none"} className="px-3 py-2 text-right align-bottom" style={{ fontWeight: 600 }}>
        <button type="button" onClick={() => ordenarPor(col)} className="inline-flex items-center justify-end gap-1 text-right" style={{ color: "var(--sidebar-text-active)" }}>
          {texto}
          <Icono size={12} aria-hidden />
        </button>
      </th>
    );
  }

  const r = resultados[metricaSel];
  const tendencia = tendencias[metricaSel];
  const selectorMetrica = vista !== "tabla" && (
    <div className="max-w-sm">
      <label htmlFor="asistente-metrica-grafica" style={labelStyle}>
        Métrica
      </label>
      <select
        id="asistente-metrica-grafica"
        value={metricaSel}
        onChange={(e) => {
          const i = Number(e.target.value);
          setMetricaSel(i);
          if (vista === "tendencia") verTendencia(i);
        }}
        style={fieldStyle}
      >
        {resultados.map((x, i) => (
          <option key={i} value={i}>
            {x.nombre}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="flex flex-col gap-4 rounded-xl p-4 md:p-5" style={tarjeta}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 style={{ fontFamily: "var(--font)", fontSize: "var(--text-lg)", fontWeight: 600, color: "var(--sidebar-text-active)" }}>Resultado · por {porUnidad ? "unidad" : "proyecto"}</h3>
        <div className="flex flex-wrap gap-1.5">
          <div className="flex gap-1.5" role="group" aria-label="Ver como">
            {(
              [
                ["tabla", "Tabla", Table2],
                ["grafica", "Gráfica", BarChart3],
                ["tendencia", "Tendencia", LineChart],
              ] as const
            ).map(([v, texto, Icono]) => (
              <button
                key={v}
                type="button"
                aria-pressed={vista === v}
                onClick={() => {
                  setVista(v);
                  if (v === "tendencia") verTendencia(metricaSel);
                }}
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5"
                style={botonVista(vista === v)}
              >
                <Icono size={13} aria-hidden /> {texto}
              </button>
            ))}
          </div>
          <button type="button" onClick={exportar} className="flex items-center gap-1.5 rounded-md px-3 py-1.5" style={chip}>
            <FileSpreadsheet size={13} aria-hidden /> Excel
          </button>
        </div>
      </div>

      {sinCobertura.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-md px-3 py-2" style={{ ...textoSecundario, background: "var(--chip)" }}>
          {sinCobertura.map((x) => (
            <li key={x.nombre}>
              «{x.nombre}» tiene datos desde el {fecha(x.datosDesde!)}: antes de esa fecha verás vacío, no ceros.
            </li>
          ))}
        </ul>
      )}
      {resultados.some((x) => x.aviso) && (
        <ul className="flex flex-col gap-1" style={textoSecundario}>
          {resultados.map((x, i) =>
            x.aviso ? (
              <li key={i}>
                {x.nombre}: {x.aviso}
              </li>
            ) : null
          )}
        </ul>
      )}

      {vista === "tabla" && (
        <>
          {dosPeriodos && (
            <p style={textoSecundario}>
              {etiquetaPeriodo(0)} · {etiquetaPeriodo(1)}
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full" style={estiloTabla}>
              <thead style={textoSecundario}>
                <tr>
                  <th scope="col" rowSpan={dosPeriodos ? 2 : 1} className="py-2 pr-3 text-left align-bottom" style={{ fontWeight: 600 }}>
                    {porUnidad ? "Unidad" : "Proyecto"}
                  </th>
                  {dosPeriodos
                    ? resultados.map((x, i) => (
                        <th key={i} scope="colgroup" colSpan={3} className="px-3 pt-2 text-center" style={{ fontWeight: 600, color: "var(--sidebar-text-active)", borderBottom: "1px solid var(--field-border)" }}>
                          {conUnidad(x)}
                        </th>
                      ))
                    : resultados.map((x, i) => encabezadoOrdenable(i, conUnidad(x), `m${i}`))}
                </tr>
                {dosPeriodos && <tr>{columnas.map((c, col) => encabezadoOrdenable(col, c.periodo === "delta" ? "Cambio" : c.periodo === 0 ? "Base" : "Contra", `c${col}`))}</tr>}
              </thead>
              <tbody>
                <tr style={{ fontWeight: 700 }}>
                  <th scope="row" className="py-2 pr-3 text-left" style={{ fontWeight: 700 }}>
                    Total
                  </th>
                  {columnas.map((c, col) => {
                    const v = valorTotal(c);
                    return (
                      <td key={col} className="px-3 py-2 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>
                        {c.periodo === "delta" ? fmtDelta(v, resultados[c.metrica]) : fmt(v, resultados[c.metrica].sufijo)}
                      </td>
                    );
                  })}
                </tr>
                {filasOrdenadas.map((label) => {
                  const href = enlace(label);
                  return (
                    <tr key={label} style={{ borderTop: "1px solid var(--field-border)" }}>
                      <th scope="row" className="py-2 pr-3 text-left" style={{ fontWeight: 400 }}>
                        {href ? (
                          <Link href={href} className="hover:underline" style={{ color: "var(--color-primary)" }}>
                            {label}
                          </Link>
                        ) : (
                          label
                        )}
                      </th>
                      {columnas.map((c, col) => {
                        const v = valorCelda(c, label);
                        const res = resultados[c.metrica];
                        const color = c.periodo === "delta" || v === null ? null : colorParaValor(v, "", config.metricas[c.metrica]?.reglasValor, promedios[col]);
                        return (
                          <td key={col} className="px-3 py-2 text-right" style={{ fontVariantNumeric: "tabular-nums", color: color ?? undefined, fontWeight: color ? 600 : undefined }}>
                            {c.periodo === "delta" ? fmtDelta(v, res) : fmt(v, res.sufijo)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {truncado && (
            <p style={textoSecundario}>
              Se muestran solo {MAX_FILAS_DESGLOSE} filas (ordenadas por «{resultados[0].nombre}»). Para ver otras, elígelas en el paso 1.
            </p>
          )}
          <p style={textoSecundario}>
            «—» = sin registros. Clic en un encabezado para ordenar. Color: verde del lado bueno y rojo del lado malo respecto al promedio de la columna.
          </p>
        </>
      )}

      {vista === "grafica" && (
        <>
          {selectorMetrica}
          <GraficaBarras r={r} config={config} />
        </>
      )}

      {vista === "tendencia" && (
        <>
          {selectorMetrica}
          {!tendencia ? (
            cargandoTendencia && (
              <p role="status" style={textoSecundario}>
                Calculando los últimos 6 meses…
              </p>
            )
          ) : "error" in tendencia ? (
            <p style={{ ...textoSecundario, color: "var(--color-error)" }}>{tendencia.error}</p>
          ) : (
            <TendenciaLineas r={tendencia.r} hoy={hoy} />
          )}
        </>
      )}
    </div>
  );
}

/** Barras por fila de una métrica; con dos periodos, agrupadas (serie = periodo), como la gráfica del Comparador. */
function GraficaBarras({ r, config }: { r: ResultadoMetricaComparador; config: ConfigComparador }) {
  const filas = [...r.filas].sort((a, b) => (b.valores[0] ?? -Infinity) - (a.valores[0] ?? -Infinity)).slice(0, MAX_GRUPOS_GRAFICA);
  const series = config.periodos.map((p, i) => `${i === 0 ? "Base" : "Contra"}: ${etiquetaRango(p)}`);
  const cruzado =
    series.length > 1 && filas.length > 0
      ? { series, filas: filas.map((f) => ({ dimension: f.label, valores: Object.fromEntries(series.map((s, i) => [s, f.valores[i] ?? 0])) })), truncado: r.filas.length > MAX_GRUPOS_GRAFICA }
      : null;
  // Sin desglose posible (aviso de la métrica) se grafican los totales por periodo.
  const datos = filas.length === 0 ? series.map((s, i) => ({ dimension: s, valor: r.total[i] ?? 0 })) : filas.filter((f) => f.valores[0] !== null).map((f) => ({ dimension: f.label, valor: f.valores[0]! }));
  return (
    <div className="flex flex-col gap-1">
      {r.filas.length > MAX_GRUPOS_GRAFICA && <p style={textoSecundario}>Se grafican las {MAX_GRUPOS_GRAFICA} de mayor valor en el periodo base; la tabla muestra todas.</p>}
      {/* Alto fijo: BiChart se dimensiona según su contenedor. */}
      <div style={{ height: 340 }}>
        <BiChart datos={datos} cruzado={cruzado} tipoGrafica="barras" ejeYLabel={r.nombre} ejeYSufijo={r.sufijo} />
      </div>
    </div>
  );
}

/** Una línea por fila (total + las de mayor valor en el último mes). Los meses previos al primer dato de la fuente no se grafican. */
function TendenciaLineas({ r, hoy }: { r: ResultadoMetricaComparador; hoy: string }) {
  const meses = ultimosMeses(hoy);
  const inicio = r.datosDesde ? meses.findIndex((p) => p.hasta >= r.datosDesde!) : 0;
  if (inicio === -1) return <p style={textoSecundario}>«{r.nombre}» aún no tiene datos en los últimos 6 meses.</p>;
  const ultimo = meses.length - 1;
  const filas = [...r.filas].sort((a, b) => (b.valores[ultimo] ?? -Infinity) - (a.valores[ultimo] ?? -Infinity)).slice(0, MAX_LINEAS_TENDENCIA);
  const series = [{ label: "Total", valores: r.total }, ...filas.map((f) => ({ label: f.label, valores: f.valores }))];
  return (
    <div className="flex flex-col gap-2">
      {inicio > 0 && <p style={textoSecundario}>«{r.nombre}» tiene datos desde el {fecha(r.datosDesde!)}: los meses anteriores no se grafican.</p>}
      {r.filas.length > MAX_LINEAS_TENDENCIA && <p style={textoSecundario}>Total y las {MAX_LINEAS_TENDENCIA} filas con mayor valor en el mes actual.</p>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {series.map((s) => {
          // Mes sin registros = sin punto (no 0).
          const datos = meses.flatMap((p, i) => (i >= inicio && s.valores[i] != null ? [{ dimension: fecha(p.desde, FMT_MES), valor: s.valores[i]! }] : []));
          return (
            <section key={s.label} className="flex flex-col gap-1">
              <h4 style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600, color: "var(--sidebar-text-active)" }}>{s.label}</h4>
              {datos.length === 0 ? (
                <p style={textoSecundario}>Sin registros en estos meses.</p>
              ) : (
                <div style={{ height: 200 }}>
                  <BiChart datos={datos} tipoGrafica="lineas" ejeYLabel={r.nombre} ejeYSufijo={r.sufijo} />
                </div>
              )}
            </section>
          );
        })}
      </div>
      <p style={textoSecundario}>{r.sufijo.trim() ? `Unidad: ${r.sufijo.trim()}. ` : ""}El mes actual va hasta hoy.</p>
    </div>
  );
}
