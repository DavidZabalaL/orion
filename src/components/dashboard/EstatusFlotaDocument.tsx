import { Fragment, type ReactNode } from "react";
import { formatearValorBI, formatearCeldaBI } from "@/lib/bi/formato-valor";
import type { VistaDashboardReporte, WidgetReporte } from "@/lib/reportes/vista-dashboard-reporte";
import { Document, Page, Text, View, StyleSheet, Image } from "@react-pdf/renderer";
import { CATEGORIA_GASTO_LABEL } from "@/lib/categorias-gasto";
import {
  LABEL_MOTIVO,
  TIPO_SINIESTRO_LABEL,
  ESTATUS_SINIESTRO_LABEL,
  ESTATUS_GASTO_LABEL,
} from "@/lib/reportes/estatus-flota-labels";
import { TIPO_VEHICULO_LABEL } from "@/lib/estatus";
import { KABAT_LOGO_DATA_URI } from "@/components/dashboard/kabat-logo-base64";
import type { EstatusFlota, EstatusFlotaReporte, FlotaProyecto, ApoyoReporteItem, UnidadReporteItem, FilaProyectoReporte, MesVsMesReporte, OcSinPagarReporte } from "@/lib/reportes/estatus-flota";
import type { TipoVehiculo, MotivoIndisponibilidad } from "@/generated/prisma/enums";
import { ORDEN_SECCIONES_DEFAULT, type SeccionReporteId } from "@/lib/reportes/estatus-flota-secciones";
import { AGRUPACION_TEMPORAL_LABEL } from "@/lib/reportes/campos-extra-tipos";
import { colorParaValor, promedioDe, type ReglaColorColumna } from "@/lib/bi/reglas-color";
import { cambioMes, columnasGasto, estadoPresupuesto, fmtCambioMes, fmtMxnCompacto, fmtPct, fmtValorMes, totalFilasProyecto, type ColumnasGasto } from "@/components/reportes/en-linea/reglas-reporte";

// Paleta Grupo Kabat — mismo azul/marino que el resto de la plataforma
// (var(--color-primary) / sidebar oscuro), reproducida en hex fijo porque
// @react-pdf/renderer no resuelve variables CSS.
const NAVY = "#0f1b2d";
const BLUE = "#2b7fff";
const GREEN = "#22c55e";
const RED = "#ef4444";
// Rojo solo para presupuesto excedido; lo demás (ej. no disponibles) va en gris.
const GRIS = "#94a3b8";
// Texto verde (dentro de presupuesto, mejora mes contra mes) y ámbar (alertas): más oscuros que los de las barras para leerse sobre blanco.
const VERDE_TEXTO = "#15803d";
const AMBAR = "#b45309";
const SLATE = "#6b7785";
const BORDER = "#e8ecef";
const SURFACE = "#f6f9fc";
const PAGE_BG = "#f4f6fb";
const PALETA_BARRAS = ["#f59e0b", "#22c55e", "#6366f1", "#38bdf8", "#ef4444", "#a855f7", "#14b8a6", "#f43f5e"];

const CATEGORIA_MANTENIMIENTO_ABREV: Record<string, string> = {
  MANTENIMIENTO_PREVENTIVO: "Prev",
  MANTENIMIENTO_CORRECTIVO: "Corr",
};

const styles = StyleSheet.create({
  page: { fontSize: 9.5, fontFamily: "Helvetica", color: NAVY, backgroundColor: PAGE_BG, padding: 24 },

  headerCard: {
    backgroundColor: NAVY, borderRadius: 8, borderLeftWidth: 4, borderLeftColor: BLUE,
    paddingVertical: 14, paddingHorizontal: 18, marginBottom: 14,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
  },
  headerTitulo: { fontSize: 18, fontWeight: "bold", color: "#ffffff" },
  headerSubtitulo: { fontSize: 9, color: "#a8b4c8", marginTop: 3, letterSpacing: 0.3 },
  headerLogo: { width: 62, height: 42, objectFit: "contain" },

  fila: { flexDirection: "row", gap: 14, marginBottom: 14 },
  tarjeta: {
    flex: 1, backgroundColor: "#ffffff", borderRadius: 8, borderWidth: 1, borderColor: BORDER,
    padding: 14, minHeight: 96,
  },
  tarjetaTitulo: { fontSize: 8, fontWeight: "bold", color: SLATE, letterSpacing: 0.6, marginBottom: 10 },

  kpiValor: { fontSize: 22, fontWeight: "bold", color: NAVY },
  kpiCaption: { fontSize: 8.5, color: SLATE, marginTop: 4 },

  barraFondo: { height: 7, backgroundColor: SURFACE, borderRadius: 4, overflow: "hidden" },

  barraLabelFila: { flexDirection: "row", alignItems: "center", marginBottom: 8, gap: 6 },
  barraLabelTexto: { width: 78, fontSize: 8, color: SLATE },
  barraTrack: { flex: 1, height: 9, backgroundColor: SURFACE, borderRadius: 3, overflow: "hidden" },
  barraValor: { width: 58, textAlign: "right", fontSize: 8.5, fontWeight: "bold", color: NAVY },

  listaItem: { fontSize: 8.5, color: NAVY, marginBottom: 5, lineHeight: 1.3 },
  listaVacio: { fontSize: 8.5, color: SLATE, fontStyle: "italic" },

  seccionTitulo: { fontSize: 9, fontWeight: "bold", color: NAVY, letterSpacing: 0.5, marginBottom: 8 },
  bloque: { marginBottom: 26 },
  tablaContenedor: {
    backgroundColor: "#ffffff", borderRadius: 8, borderWidth: 1, borderColor: BORDER,
    overflow: "hidden",
  },
  tablaHeaderFila: {
    flexDirection: "row", backgroundColor: SURFACE, paddingVertical: 6, paddingHorizontal: 12,
    borderBottomWidth: 1, borderBottomColor: BORDER,
  },
  tablaFila: {
    flexDirection: "row", paddingVertical: 5, paddingHorizontal: 12,
    borderBottomWidth: 1, borderBottomColor: BORDER,
  },
  tablaCeldaHeader: { fontSize: 7.5, fontWeight: "bold", color: SLATE, letterSpacing: 0.4 },
  tablaCeldaTexto: { fontSize: 8.5, color: NAVY },

  footer: {
    position: "absolute", bottom: 14, left: 24, right: 24, paddingTop: 8,
    borderTopWidth: 1, borderTopColor: BORDER, flexDirection: "row", justifyContent: "space-between",
  },
  footerText: { fontSize: 7.5, color: SLATE },
});

/**
 * Props de un bloque de la hoja (título + tabla) con 26 pt de aire abajo. react-pdf cuenta ese margin para decidir si el bloque cabe y,
 * si no cabe, manda completa a la siguiente hoja una tabla que sí cabía; el minPresenceAhead negativo lo descuenta. Los bloques van como
 * hijos directos de <Page> (ver PaginaEstatus): dentro de otro View, un margin o padding final que no cabe abre una hoja en blanco.
 */
const BLOQUE = { style: styles.bloque, minPresenceAhead: -26 };

const TARJETAS_POR_FILA = 3;

/** Divide una lista en grupos de `tamano` — cada grupo se renderiza como su propia fila, así ninguna fila termina con más tarjetas de las que caben en el ancho de la página. */
function enGrupos<T>(lista: T[], tamano: number): T[][] {
  const grupos: T[][] = [];
  for (let i = 0; i < lista.length; i += tamano) grupos.push(lista.slice(i, i + tamano));
  return grupos;
}

function fmtMoneyPdf(valor: number): string {
  return `$${Math.round(valor).toLocaleString("es-MX")}`;
}

function fmtFechaPdf(fecha: Date | string): string {
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  return d.toLocaleDateString("es-MX", { year: "numeric", month: "short", day: "numeric", timeZone: "America/Mexico_City" }).replace(".", "");
}

function fmtFechaCorta(fecha: Date | string): string {
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  return d.toLocaleDateString("es-MX", { month: "short", day: "numeric", timeZone: "America/Mexico_City" }).replace(".", "");
}

/**
 * Título de una tabla: si al pie de la hoja no cabe ni el encabezado de la tabla con su primer renglón, se va con ella a la siguiente.
 * react-pdf solo aplica minPresenceAhead si el nodo tiene un hermano antes; de ahí el <View /> vacío.
 */
function TituloBloque({ children, color, fontSize, presencia = 48 }: { children: ReactNode; color?: string; fontSize?: number; presencia?: number }) {
  return (
    <>
      <View />
      <Text style={{ ...styles.seccionTitulo, ...(color ? { color } : {}), ...(fontSize ? { fontSize } : {}) }} minPresenceAhead={presencia}>
        {children}
      </Text>
    </>
  );
}

function Tarjeta({ titulo, children, flexBasis }: { titulo: string; children: React.ReactNode; flexBasis?: number }) {
  return (
    <View style={flexBasis ? { ...styles.tarjeta, flex: flexBasis } : styles.tarjeta}>
      <Text style={styles.tarjetaTitulo}>{titulo.toUpperCase()}</Text>
      {children}
    </View>
  );
}

/** Barra de avance contra presupuesto: el ancho se topa en 100 % y el color es rojo solo si se excede (el % que se muestra aparte va sin tope). */
function BarraPresupuestoPdf({ pct }: { pct: number | null }) {
  return (
    <View style={styles.barraFondo}>
      {pct !== null && <View style={{ width: `${Math.min(100, pct)}%`, height: "100%", backgroundColor: estadoPresupuesto(pct) === "excedido" ? RED : GREEN }} />}
    </View>
  );
}

/** % contra presupuesto en texto: verde hasta 100 %, rojo solo si se excede; sin presupuesto, gris. */
function PctPresupuestoPdf({ pct }: { pct: number | null }) {
  const estado = estadoPresupuesto(pct);
  return <Text style={{ fontWeight: "bold", color: estado === "excedido" ? RED : estado === "dentro" ? VERDE_TEXTO : SLATE }}>{pct === null ? "sin presupuesto" : fmtPct(pct)}</Text>;
}

function etiquetaMotivo(motivo: MotivoIndisponibilidad | "SIN_MOTIVO"): string {
  return motivo === "SIN_MOTIVO" ? "Sin motivo" : LABEL_MOTIVO[motivo];
}

function BarraHorizontal({ label, valor, max, color, formatear }: { label: string; valor: number; max: number; color: string; formatear: (v: number) => string }) {
  const pct = max > 0 ? Math.max(2, Math.round((valor / max) * 100)) : 0;
  return (
    <View style={styles.barraLabelFila}>
      <Text style={styles.barraLabelTexto}>{label}</Text>
      <View style={styles.barraTrack}>
        <View style={{ width: `${pct}%`, height: "100%", backgroundColor: color }} />
      </View>
      <Text style={styles.barraValor}>{formatear(valor)}</Text>
    </View>
  );
}

function TarjetaBarras({ titulo, filas, vacio, formatear = (v: number) => String(v), reglasColor, pie }: { titulo: string; filas: { label: string; valor: number }[]; vacio: string; formatear?: (v: number) => string; reglasColor?: ReglaColorColumna[]; pie?: string }) {
  if (filas.length === 0) {
    return (
      <Tarjeta titulo={titulo}>
        <Text style={styles.listaVacio}>{vacio}</Text>
      </Tarjeta>
    );
  }
  const max = Math.max(...filas.map((f) => f.valor));
  const promedio = promedioDe(filas.map((f) => f.valor));
  return (
    <Tarjeta titulo={titulo}>
      {filas.map((f, i) => (
        <BarraHorizontal key={f.label} label={f.label} valor={f.valor} max={max} color={colorParaValor(f.valor, f.label, reglasColor, promedio) ?? PALETA_BARRAS[i % PALETA_BARRAS.length]} formatear={formatear} />
      ))}
      {pie && <Text style={{ ...styles.kpiCaption, marginTop: 6 }}>{pie}</Text>}
    </Tarjeta>
  );
}

/** "General" es la etiqueta interna del alcance sin restricción de proyecto — se muestra como "Todos los proyectos", más claro para quien lee el reporte. */
function etiquetaAlcance(proyectoLabel: string): string {
  return proyectoLabel === "General" ? "Todos los proyectos" : proyectoLabel;
}

function TarjetaKpi({ titulo, valor, caption, campoLabel, reglasColor, sufijo }: { titulo: string; valor: number; caption: string; campoLabel: string; reglasColor?: ReglaColorColumna[]; sufijo?: string }) {
  const color = colorParaValor(valor, campoLabel, reglasColor);
  return (
    <Tarjeta titulo={titulo}>
      <Text style={color ? { ...styles.kpiValor, color } : styles.kpiValor}>{formatearValorBI(valor, sufijo)}</Text>
      <Text style={styles.kpiCaption}>{caption}</Text>
    </Tarjeta>
  );
}

/** Una fila de la tabla «Por proyecto» (también la de totales): mismas columnas que la página /r/[token]. */
function FilaProyectoPdf({ proyecto, disponibles, total, sla, gasto, gastoTotal, ejercido, presupuesto, pct, negrita }: { proyecto: string; disponibles: number; total: number; sla: number | null; gasto: ColumnasGasto; gastoTotal: number; ejercido: number; presupuesto: number; pct: number | null; negrita?: boolean }) {
  const celda = { ...styles.tablaCeldaTexto, textAlign: "right" as const, ...(negrita ? { fontWeight: "bold" as const } : {}) };
  return (
    <View style={styles.tablaFila} wrap={false}>
      <Text style={{ ...celda, flex: 1, textAlign: "left" }}>{proyecto}</Text>
      <Text style={{ ...celda, width: 58 }}>{disponibles}/{total}</Text>
      <Text style={{ ...celda, width: 42 }}>{fmtPct(sla)}</Text>
      <Text style={{ ...celda, width: 62 }}>{fmtMoneyPdf(gasto.gasolina)}</Text>
      <Text style={{ ...celda, width: 58 }}>{fmtMoneyPdf(gasto.casetas)}</Text>
      <Text style={{ ...celda, width: 62 }}>{fmtMoneyPdf(gasto.mantenimiento)}</Text>
      <Text style={{ ...celda, width: 58 }}>{fmtMoneyPdf(gasto.otros)}</Text>
      <Text style={{ ...celda, width: 68, fontWeight: "bold" }}>{fmtMoneyPdf(gastoTotal)}</Text>
      <View style={{ width: 140, paddingLeft: 6 }}>
        <Text style={celda}>
          {fmtMxnCompacto(ejercido)}
          {pct !== null ? ` / ${fmtMxnCompacto(presupuesto)}` : ""} · <PctPresupuestoPdf pct={pct} />
        </Text>
        <View style={{ marginTop: 3 }}>
          <BarraPresupuestoPdf pct={pct} />
        </View>
      </View>
    </View>
  );
}

function TablaProyectosPdf({ filas, sla }: { filas: FilaProyectoReporte[]; sla: number | null }) {
  if (filas.length === 0) return null;
  const t = totalFilasProyecto(filas);
  const encabezados: [string, number | undefined][] = [["PROYECTO", undefined], ["DISP./TOTAL", 58], ["SLA", 42], ["GASOLINA", 62], ["CASETAS", 58], ["MANTTO.", 62], ["OTROS", 58], ["TOTAL PERIODO", 68], ["EJERCIDO ANUAL / PRESUP.", 140]];
  return (
    <View {...BLOQUE}>
      <TituloBloque>POR PROYECTO — UNIDADES, SLA, GASTO DEL PERIODO Y PRESUPUESTO ANUAL</TituloBloque>
      <View style={styles.tablaContenedor}>
        <View style={styles.tablaHeaderFila} fixed>
          {encabezados.map(([titulo, ancho]) => (
            <Text key={titulo} style={{ ...styles.tablaCeldaHeader, ...(ancho ? { width: ancho, textAlign: "right" } : { flex: 1 }) }}>{titulo}</Text>
          ))}
        </View>
        {filas.map((f, i) => (
          <FilaProyectoPdf key={`${f.proyecto}-${i}`} proyecto={f.proyecto} disponibles={f.disponiblesAlCorte} total={f.totalUnidades} sla={f.slaPromedio} gasto={columnasGasto(f.gastoPorCategoria)} gastoTotal={f.gastoTotal} ejercido={f.gastoAcumuladoAnio} presupuesto={f.presupuestoAnual} pct={f.pctPresupuestoAnual} />
        ))}
        {filas.length > 1 && <FilaProyectoPdf proyecto="Total" disponibles={t.disponiblesAlCorte} total={t.totalUnidades} sla={sla} gasto={t.gasto} gastoTotal={t.gastoTotal} ejercido={t.gastoAcumuladoAnio} presupuesto={t.presupuestoAnual} pct={t.pctPresupuestoAnual} negrita />}
      </View>
    </View>
  );
}

/** Presupuesto anual vs. ejercido por partida, con el total del año al final. */
function PresupuestoPartidasPdf({ datos }: { datos: EstatusFlota }) {
  if (datos.presupuestoPorPartida.length === 0) return null;
  const pctTotal = datos.presupuestoAnual > 0 ? (datos.gastoAcumuladoAnio / datos.presupuestoAnual) * 100 : null;
  const filas = [
    ...datos.presupuestoPorPartida.map((p) => ({ ...p, etiqueta: CATEGORIA_GASTO_LABEL[p.categoria] ?? p.categoria, negrita: false })),
    { categoria: "TOTAL", etiqueta: "Total del año", presupuestoAnual: datos.presupuestoAnual, ejercido: datos.gastoAcumuladoAnio, pct: pctTotal, negrita: true },
  ];
  return (
    <View {...BLOQUE} wrap={false}>
      <Text style={styles.seccionTitulo}>
        PRESUPUESTO ANUAL VS. EJERCIDO POR PARTIDA ({new Date(datos.hasta).toLocaleDateString("es-MX", { year: "numeric", timeZone: "America/Mexico_City" })}, AL {fmtFechaCorta(datos.hasta).toUpperCase()})
      </Text>
      <View style={styles.tablaContenedor}>
        <View style={styles.tablaHeaderFila}>
          <Text style={{ ...styles.tablaCeldaHeader, width: 150 }}>PARTIDA</Text>
          <Text style={{ ...styles.tablaCeldaHeader, width: 95, textAlign: "right" }}>PRESUPUESTO</Text>
          <Text style={{ ...styles.tablaCeldaHeader, width: 95, textAlign: "right" }}>EJERCIDO</Text>
          <Text style={{ ...styles.tablaCeldaHeader, flex: 1, paddingLeft: 14 }}>AVANCE</Text>
          <Text style={{ ...styles.tablaCeldaHeader, width: 80, textAlign: "right" }}>%</Text>
        </View>
        {filas.map((p) => (
          <View key={p.categoria} style={{ ...styles.tablaFila, alignItems: "center" }}>
            <Text style={{ ...styles.tablaCeldaTexto, width: 150, ...(p.negrita ? { fontWeight: "bold" } : {}) }}>{p.etiqueta}</Text>
            <Text style={{ ...styles.tablaCeldaTexto, width: 95, textAlign: "right" }}>{p.presupuestoAnual > 0 ? fmtMoneyPdf(p.presupuestoAnual) : "—"}</Text>
            <Text style={{ ...styles.tablaCeldaTexto, width: 95, textAlign: "right" }}>{fmtMoneyPdf(p.ejercido)}</Text>
            <View style={{ flex: 1, paddingLeft: 14 }}>
              <BarraPresupuestoPdf pct={p.pct} />
            </View>
            <Text style={{ ...styles.tablaCeldaTexto, width: 80, textAlign: "right" }}>
              <PctPresupuestoPdf pct={p.pct} />
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Mes contra mes (meses completos): verde si el cambio es mejora, gris si empeora — nunca rojo. Sin flechas: Helvetica no las trae. */
function MesVsMesPdf({ mesVsMes }: { mesVsMes: MesVsMesReporte | null }) {
  return (
    <View {...BLOQUE} wrap={false}>
      <Text style={styles.seccionTitulo}>MES CONTRA MES (MESES COMPLETOS)</Text>
      {mesVsMes === null ? (
        <View style={{ ...styles.tablaContenedor, padding: 12 }}>
          <Text style={styles.listaVacio}>Sin un mes completo anterior para comparar.</Text>
        </View>
      ) : (
        <View style={styles.tablaContenedor}>
          <View style={styles.tablaHeaderFila}>
            <Text style={{ ...styles.tablaCeldaHeader, flex: 1 }}>INDICADOR</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 120, textAlign: "right" }}>{mesVsMes.mesActual.etiqueta.toUpperCase()}</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 120, textAlign: "right" }}>{mesVsMes.mesAnterior.etiqueta.toUpperCase()}</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 110, textAlign: "right" }}>CAMBIO</Text>
          </View>
          {mesVsMes.filas.map((f) => {
            const c = cambioMes(f);
            return (
              <View key={f.indicador} style={styles.tablaFila}>
                <Text style={{ ...styles.tablaCeldaTexto, flex: 1 }}>{f.indicador}</Text>
                <Text style={{ ...styles.tablaCeldaTexto, width: 120, textAlign: "right" }}>{fmtValorMes(f.actual, f.formato)}</Text>
                <Text style={{ ...styles.tablaCeldaTexto, width: 120, textAlign: "right" }}>{fmtValorMes(f.anterior, f.formato)}</Text>
                <Text style={{ ...styles.tablaCeldaTexto, width: 110, textAlign: "right", fontWeight: "bold", color: c?.mejora ? VERDE_TEXTO : SLATE }}>
                  {c ? `${fmtCambioMes(c.diferencia, f.formato)}${c.mejora === null ? "" : c.mejora ? " (mejora)" : " (empeora)"}` : "—"}
                </Text>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

/** OC sin pagar al corte: resumen por estatus y detalle agrupado por estatus. */
function OcSinPagarPdf({ oc }: { oc: OcSinPagarReporte }) {
  return (
    <View {...BLOQUE}>
      {/* Título y resumen juntos: si no caben al pie de la hoja, pasan juntos a la siguiente. */}
      <View wrap={false}>
        <Text style={styles.seccionTitulo}>
          OC SIN PAGAR AL CORTE ({oc.total} · {fmtMoneyPdf(oc.monto)})
        </Text>
        {oc.total === 0 ? (
          <View style={{ ...styles.tablaContenedor, padding: 12 }}>
            <Text style={styles.listaVacio}>Sin órdenes de compra pendientes de pago al corte.</Text>
          </View>
        ) : (
          <View style={{ ...styles.tablaContenedor, width: 360 }}>
            <View style={styles.tablaHeaderFila}>
              <Text style={{ ...styles.tablaCeldaHeader, flex: 1 }}>ESTATUS</Text>
              <Text style={{ ...styles.tablaCeldaHeader, width: 70, textAlign: "right" }}>CANTIDAD</Text>
              <Text style={{ ...styles.tablaCeldaHeader, width: 95, textAlign: "right" }}>MONTO</Text>
            </View>
            {[...oc.porEstatus.map((g) => ({ ...g, etiqueta: ESTATUS_GASTO_LABEL[g.estatus] ?? g.estatus, negrita: false })), { estatus: "TOTAL", etiqueta: "Total", cantidad: oc.total, monto: oc.monto, negrita: true }].map((g) => (
              <View key={g.estatus} style={styles.tablaFila}>
                <Text style={{ ...styles.tablaCeldaTexto, flex: 1, ...(g.negrita ? { fontWeight: "bold" } : {}) }}>{g.etiqueta}</Text>
                <Text style={{ ...styles.tablaCeldaTexto, width: 70, textAlign: "right" }}>{g.cantidad}</Text>
                <Text style={{ ...styles.tablaCeldaTexto, width: 95, textAlign: "right" }}>{fmtMoneyPdf(g.monto)}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
      {oc.total > 0 && (
        <>
          <Text style={{ ...styles.kpiCaption, marginTop: 8 }}>{oc.scSinOdc} con solicitud de compra (SC) todavía sin orden de compra (ODC).</Text>
          {oc.porEstatus.map((g) => {
            const items = oc.items.filter((it) => it.estatus === g.estatus);
            if (items.length === 0) return null;
            return (
              <View key={g.estatus} style={{ marginTop: 14 }}>
                <TituloBloque fontSize={8.5}>
                  {(ESTATUS_GASTO_LABEL[g.estatus] ?? g.estatus).toUpperCase()} ({g.cantidad} · {fmtMoneyPdf(g.monto)}){items.length < g.cantidad ? ` — SE MUESTRAN ${items.length}` : ""}
                </TituloBloque>
                <View style={styles.tablaContenedor}>
                  <View style={styles.tablaHeaderFila} fixed>
                    <Text style={{ ...styles.tablaCeldaHeader, width: 55 }}>FECHA</Text>
                    <Text style={{ ...styles.tablaCeldaHeader, width: 120 }}>PROYECTO</Text>
                    <Text style={{ ...styles.tablaCeldaHeader, width: 60 }}>UNIDAD</Text>
                    <Text style={{ ...styles.tablaCeldaHeader, width: 95 }}>PARTIDA</Text>
                    <Text style={{ ...styles.tablaCeldaHeader, flex: 1 }}>PROVEEDOR</Text>
                    <Text style={{ ...styles.tablaCeldaHeader, width: 120 }}>SC / ODC</Text>
                    <Text style={{ ...styles.tablaCeldaHeader, width: 75, textAlign: "right" }}>MONTO</Text>
                  </View>
                  {items.map((it) => (
                    <View key={it.id} style={styles.tablaFila} wrap={false}>
                      <Text style={{ ...styles.tablaCeldaTexto, width: 55 }}>{fmtFechaCorta(it.fecha)}</Text>
                      <Text style={{ ...styles.tablaCeldaTexto, width: 120 }}>{it.proyecto ?? "—"}</Text>
                      <Text style={{ ...styles.tablaCeldaTexto, width: 60 }}>{it.numeroEconomico ?? "—"}</Text>
                      <Text style={{ ...styles.tablaCeldaTexto, width: 95 }}>{CATEGORIA_GASTO_LABEL[it.categoria] ?? it.categoria}</Text>
                      <Text style={{ ...styles.tablaCeldaTexto, flex: 1 }}>{it.proveedor ?? "—"}</Text>
                      <Text style={{ ...styles.tablaCeldaTexto, width: 120 }}>{[it.sc ? `SC: ${it.sc}` : null, it.odc ? `ODC: ${it.odc}` : null].filter(Boolean).join(" · ") || "—"}</Text>
                      <Text style={{ ...styles.tablaCeldaTexto, width: 75, textAlign: "right" }}>{fmtMoneyPdf(it.costo)}</Text>
                    </View>
                  ))}
                </View>
              </View>
            );
          })}
        </>
      )}
    </View>
  );
}

/**
 * Detalle completo (sin truncar) de cada unidad no disponible — económico,
 * vehículo (marca + modelo), proyecto y motivo. Se pidió explícitamente poder
 * ver el número económico de cada una, y de ser posible qué vehículo es — antes
 * esta sección solo mostraba un conteo agrupado con máximo 6 económicos por
 * motivo. Es una sección propia a ancho completo (no una tarjeta de la fila
 * de 3 columnas) porque la lista puede ser larga; al no llevar `wrap={false}`
 * fluye a la siguiente página sola si no cabe completa.
 */

function TablaUnidadesNoDisponibles({ datos }: { datos: EstatusFlota }) {
  if (datos.indisponibilidadDetalle.length === 0) {
    return (
      <View {...BLOQUE}>
        <TituloBloque>UNIDADES NO DISPONIBLES — DETALLE (0)</TituloBloque>
        <View style={{ ...styles.tablaContenedor, padding: 12 }}>
          <Text style={styles.listaVacio}>Todas las unidades activas estaban disponibles al corte.</Text>
        </View>
      </View>
    );
  }
  const filas = [...datos.indisponibilidadDetalle].sort((a, b) => {
    const etiquetaA = etiquetaMotivo(a.motivo);
    const etiquetaB = etiquetaMotivo(b.motivo);
    return etiquetaA !== etiquetaB ? etiquetaA.localeCompare(etiquetaB) : a.numeroEconomico.localeCompare(b.numeroEconomico);
  });
  return (
    <View {...BLOQUE}>
      <TituloBloque>UNIDADES NO DISPONIBLES — DETALLE ({filas.length})</TituloBloque>
      <View style={styles.tablaContenedor}>
        <View style={styles.tablaHeaderFila}>
          <Text style={{ ...styles.tablaCeldaHeader, width: 55 }}>ECONÓMICO</Text>
          <Text style={{ ...styles.tablaCeldaHeader, width: 130, paddingRight: 6 }}>VEHÍCULO</Text>
          <Text style={{ ...styles.tablaCeldaHeader, width: 55 }}>TIPO</Text>
          <Text style={{ ...styles.tablaCeldaHeader, width: 100 }}>PROYECTO</Text>
          <Text style={{ ...styles.tablaCeldaHeader, width: 85 }}>MOTIVO</Text>
          <Text style={{ ...styles.tablaCeldaHeader, flex: 1 }}>DESCRIPCIÓN</Text>
          <Text style={{ ...styles.tablaCeldaHeader, width: 55 }}>INGRESO</Text>
          <Text style={{ ...styles.tablaCeldaHeader, width: 55 }}>SALIDA EST.</Text>
          <Text style={{ ...styles.tablaCeldaHeader, width: 60, textAlign: "right" }}>GASTO</Text>
        </View>
        {filas.map((u, i) => (
          <View key={`${u.numeroEconomico}-${i}`} style={styles.tablaFila}>
            <Text style={{ ...styles.tablaCeldaTexto, width: 55, fontWeight: "bold" }}>{u.numeroEconomico}</Text>
            <Text style={{ ...styles.tablaCeldaTexto, width: 130, paddingRight: 6 }}>{u.vehiculo ?? "—"}</Text>
            <Text style={{ ...styles.tablaCeldaTexto, width: 55 }}>{u.tipoVehiculo ? TIPO_VEHICULO_LABEL[u.tipoVehiculo] : "—"}</Text>
            <Text style={{ ...styles.tablaCeldaTexto, width: 100 }}>{u.proyecto ?? "—"}</Text>
            <Text style={{ ...styles.tablaCeldaTexto, width: 85 }}>{etiquetaMotivo(u.motivo)}</Text>
            <Text style={{ ...styles.tablaCeldaTexto, flex: 1 }}>{u.motivoDetalle ?? "—"}</Text>
            <Text style={{ ...styles.tablaCeldaTexto, width: 55 }}>{u.fechaIngresoTaller ? fmtFechaCorta(u.fechaIngresoTaller) : "—"}</Text>
            <Text style={{ ...styles.tablaCeldaTexto, width: 55 }}>{u.fechaEstimadaSalida ? fmtFechaCorta(u.fechaEstimadaSalida) : "—"}</Text>
            <Text style={{ ...styles.tablaCeldaTexto, width: 60, textAlign: "right" }}>{u.costoMantenimiento !== null ? fmtMoneyPdf(u.costoMantenimiento) : "—"}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const TIPOS_VEHICULO_ORDEN: TipoVehiculo[] = ["CAMIONETA", "GRUA", "AUTO", "MOTO", "OTRO"];

/**
 * Flota activa desglosada por proyecto y tipo de vehículo — mismo criterio
 * que el widget "Flota por tipo y zona" del dashboard. Se pidió explícitamente
 * ("sí o sí") que el reporte incluya este desglose por proyecto.
 */
function TablaFlotaPorProyecto({ datos }: { datos: FlotaProyecto[] }) {
  if (datos.length === 0) return null;
  const tiposPresentes = TIPOS_VEHICULO_ORDEN.filter((t) => datos.some((p) => (p.porTipo[t] ?? 0) > 0));
  const totalGeneral = datos.reduce((acc, p) => acc + p.total, 0);
  return (
    <View {...BLOQUE}>
      <TituloBloque>FLOTA POR PROYECTO ({totalGeneral} unidades activas)</TituloBloque>
      <View style={styles.tablaContenedor}>
        <View style={styles.tablaHeaderFila}>
          <Text style={{ ...styles.tablaCeldaHeader, width: 220 }}>PROYECTO</Text>
          {tiposPresentes.map((t) => (
            <Text key={t} style={{ ...styles.tablaCeldaHeader, width: 75, textAlign: "right" }}>{TIPO_VEHICULO_LABEL[t].toUpperCase()}</Text>
          ))}
          <Text style={{ ...styles.tablaCeldaHeader, width: 75, textAlign: "right" }}>TOTAL</Text>
        </View>
        {datos.map((p) => (
          <View key={p.proyecto} style={styles.tablaFila}>
            <Text style={{ ...styles.tablaCeldaTexto, width: 220 }}>{p.proyecto}</Text>
            {tiposPresentes.map((t) => (
              <Text key={t} style={{ ...styles.tablaCeldaTexto, width: 75, textAlign: "right" }}>{p.porTipo[t] ?? 0}</Text>
            ))}
            <Text style={{ ...styles.tablaCeldaTexto, width: 75, textAlign: "right", fontWeight: "bold" }}>{p.total}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function ListaProximosServicios({ datos }: { datos: EstatusFlota }) {
  if (datos.proximosServicios.length === 0) {
    return <Text style={styles.listaVacio}>Sin mantenimiento programado</Text>;
  }
  const MAX_MOSTRAR = 10;
  const filas = datos.proximosServicios.slice(0, MAX_MOSTRAR);
  const restantes = datos.proximosServicios.length - filas.length;
  return (
    <>
      {filas.map((f, i) => (
        <Text key={`${f.numeroEconomico}-${i}`} style={styles.listaItem}>
          • {f.numeroEconomico}{f.proyecto ? ` (${f.proyecto})` : ""} — {CATEGORIA_MANTENIMIENTO_ABREV[f.categoria] ?? CATEGORIA_GASTO_LABEL[f.categoria]} - {fmtFechaCorta(f.fecha)}
        </Text>
      ))}
      {restantes > 0 && <Text style={styles.listaVacio}>+ {restantes} más</Text>}
    </>
  );
}

/**
 * Los mismos indicadores que muestra el widget "Contador" del dashboard
 * (título + valor tal cual se ve en pantalla) — se pasan solo para la página
 * "General" cuando el reporte se genera desde el dashboard (ver
 * EstatusFlotaModal), para que el PDF nunca diga un número distinto al que
 * la persona tenía enfrente al pedirlo. En el envío automático programado no
 * hay dashboard abierto, así que esta sección simplemente no aparece.
 */
export type IndicadorDashboard = { title: string; value: string };

function TarjetaIndicadorDashboard({ indicador }: { indicador: IndicadorDashboard }) {
  return (
    <Tarjeta titulo={indicador.title}>
      <Text style={styles.kpiValor}>{indicador.value}</Text>
    </Tarjeta>
  );
}

/** Lista simple de unidades (checklists / GPS) — misma tabla que tablaUnidades del correo. */
function TablaUnidades({ titulo, filas, columnaDetalle, vacio, colorTitulo }: { titulo: string; filas: UnidadReporteItem[]; columnaDetalle: string; vacio: string; colorTitulo?: string }) {
  return (
    <View {...BLOQUE}>
      <TituloBloque color={colorTitulo}>
        {titulo} ({filas.length})
      </TituloBloque>
      {filas.length === 0 ? (
        <View style={{ ...styles.tablaContenedor, padding: 12 }}>
          <Text style={styles.listaVacio}>{vacio}</Text>
        </View>
      ) : (
        <View style={styles.tablaContenedor}>
          <View style={styles.tablaHeaderFila}>
            <Text style={{ ...styles.tablaCeldaHeader, width: 200 }}>UNIDAD</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 160 }}>PROYECTO</Text>
            <Text style={{ ...styles.tablaCeldaHeader, flex: 1 }}>{columnaDetalle}</Text>
          </View>
          {filas.map((u) => (
            <View key={u.numeroEconomico} style={styles.tablaFila} wrap={false}>
              <Text style={{ ...styles.tablaCeldaTexto, width: 200 }}>{u.numeroEconomico}{u.vehiculo ? ` (${u.vehiculo})` : ""}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, width: 160 }}>{u.proyecto ?? "—"}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, flex: 1 }}>{u.detalle}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function TablaSiniestros({ datos }: { datos: EstatusFlota }) {
  const filas = datos.siniestrosDetalle;
  return (
    <View {...BLOQUE}>
      <TituloBloque>
        SINIESTROS ({datos.siniestrosPeriodo} en el periodo · {datos.siniestrosAcumuladoAnio} acumulados en el año)
      </TituloBloque>
      {filas.length === 0 ? (
        <View style={{ ...styles.tablaContenedor, padding: 12 }}>
          <Text style={styles.listaVacio}>Sin siniestros registrados en el periodo.</Text>
        </View>
      ) : (
        <View style={styles.tablaContenedor}>
          <View style={styles.tablaHeaderFila}>
            <Text style={{ ...styles.tablaCeldaHeader, width: 85 }}>FOLIO</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 55 }}>FECHA</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 110 }}>UNIDAD</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 90 }}>PROYECTO</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 80 }}>TIPO</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 75 }}>ESTATUS</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 70, textAlign: "right" }}>COSTO/EST.</Text>
            <Text style={{ ...styles.tablaCeldaHeader, flex: 1, paddingLeft: 10 }}>DESCRIPCIÓN</Text>
          </View>
          {filas.map((s, i) => (
            <View key={`${s.id}-${i}`} style={styles.tablaFila}>
              <Text style={{ ...styles.tablaCeldaTexto, width: 85, fontWeight: "bold" }}>{s.folio}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, width: 55 }}>{fmtFechaCorta(s.fecha)}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, width: 110 }}>{s.numeroEconomico}{s.vehiculo ? ` (${s.vehiculo})` : ""}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, width: 90 }}>{s.proyecto ?? "—"}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, width: 80 }}>{TIPO_SINIESTRO_LABEL[s.tipo] ?? s.tipo}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, width: 75 }}>{ESTATUS_SINIESTRO_LABEL[s.estatus] ?? s.estatus}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, width: 70, textAlign: "right" }}>{s.costo !== null ? fmtMoneyPdf(s.costo) : "—"}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, flex: 1, paddingLeft: 10 }}>{s.descripcion}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function SubtablaApoyoPdf({ titulo, items, totalMonto }: { titulo: string; items: ApoyoReporteItem[]; totalMonto: number }) {
  return (
    <View style={{ marginTop: 14 }}>
      <TituloBloque fontSize={8.5}>
        {titulo} ({items.length} solicitudes · {fmtMoneyPdf(totalMonto)})
      </TituloBloque>
      {items.length === 0 ? (
        <View style={{ ...styles.tablaContenedor, padding: 12 }}>
          <Text style={styles.listaVacio}>Sin solicitudes registradas.</Text>
        </View>
      ) : (
        <View style={styles.tablaContenedor}>
          <View style={styles.tablaHeaderFila}>
            <Text style={{ ...styles.tablaCeldaHeader, width: 55 }}>FECHA</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 55 }}>UNIDAD</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 90 }}>PROYECTO</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 130 }}>CONCEPTO</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 130 }}>PROVEEDOR</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 85 }}>ESTATUS</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 75 }}>ODC / SC</Text>
            <Text style={{ ...styles.tablaCeldaHeader, width: 70, textAlign: "right" }}>IMPORTE</Text>
          </View>
          {items.map((a, i) => (
            <View key={`${a.id}-${i}`} style={styles.tablaFila}>
              <Text style={{ ...styles.tablaCeldaTexto, width: 55 }}>{fmtFechaCorta(a.fecha)}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, width: 55, fontWeight: "bold" }}>{a.numeroEconomico ?? "—"}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, width: 90 }}>{a.proyecto ?? "—"}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, width: 130 }}>{a.descripcion ?? a.servicio ?? CATEGORIA_GASTO_LABEL[a.categoria] ?? a.categoria}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, width: 130 }}>{a.proveedor ?? "—"}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, width: 85 }}>{ESTATUS_GASTO_LABEL[a.estatus] ?? a.estatus}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, width: 75 }}>{[a.odc ? `ODC: ${a.odc}` : null, a.sc ? `SC: ${a.sc}` : null].filter(Boolean).join(" · ") || "—"}</Text>
              <Text style={{ ...styles.tablaCeldaTexto, width: 70, textAlign: "right", fontWeight: "bold" }}>{fmtMoneyPdf(a.costo)}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function TablaApoyosComprasFinanzas({ datos }: { datos: EstatusFlota }) {
  const totalGeneral = datos.totalApoyosCompras + datos.totalApoyosFinanzas + datos.apoyosOtros.reduce((acc, a) => acc + a.costo, 0);
  const totalItems = datos.apoyosCompras.length + datos.apoyosFinanzas.length + datos.apoyosOtros.length;
  return (
    <View {...BLOQUE}>
      {/* Más presencia: lo que sigue es otro título (el de la primera subtabla) con su propia presencia. */}
      <TituloBloque presencia={80}>
        APOYOS DE COMPRAS Y FINANZAS ({totalItems} solicitudes · {fmtMoneyPdf(totalGeneral)})
      </TituloBloque>
      <SubtablaApoyoPdf titulo="APOYOS DE COMPRAS" items={datos.apoyosCompras} totalMonto={datos.totalApoyosCompras} />
      <SubtablaApoyoPdf titulo="APOYOS DE FINANZAS" items={datos.apoyosFinanzas} totalMonto={datos.totalApoyosFinanzas} />
      {datos.apoyosOtros.length > 0 && (
        <SubtablaApoyoPdf titulo="OTROS APOYOS" items={datos.apoyosOtros} totalMonto={datos.apoyosOtros.reduce((acc, a) => acc + a.costo, 0)} />
      )}
    </View>
  );
}

/** Una página del reporte para un alcance específico (general, selección combinada, o un proyecto individual). */
function PaginaEstatus({
  datos,
  indicadoresDashboard,
  ordenSecciones = ORDEN_SECCIONES_DEFAULT,
}: {
  datos: EstatusFlota;
  indicadoresDashboard?: IndicadorDashboard[];
  ordenSecciones?: SeccionReporteId[];
}) {
  const c = datos.cuadre;

  // Un renderer por sección — permite que quien configura el reporte
  // (EstatusFlotaModal) decida el orden en que aparecen, en vez de un orden
  // fijo en el código. Cada uno puede devolver `null` (ej. sin datos
  // adicionales elegidos) sin dejar un hueco visible. Mismas reglas que la
  // página /r/[token]: un solo % de disponibilidad (el SLA del periodo), rojo
  // solo si se excede el presupuesto y gris para las no disponibles.
  const seccionesDisponibles: Record<SeccionReporteId, () => React.ReactNode> = {
    // Sin presupuesto ni SLA/disponibilidad del dashboard: el reporte trae los suyos, del periodo (nunca dos % que no cuadran).
    indicadoresDashboard: () => {
      const kpisEfectivos = (indicadoresDashboard ?? []).filter((ind) => !/presupuesto|sla|disponib/i.test(ind.title));
      if (kpisEfectivos.length === 0) return null;
      return (
        <>
          {enGrupos(kpisEfectivos, TARJETAS_POR_FILA).map((grupo, i) => (
            <View key={`dash-${i}`} style={styles.fila} wrap={false}>
              {grupo.map((ind) => (
                <TarjetaIndicadorDashboard key={ind.title} indicador={ind} />
              ))}
            </View>
          ))}
        </>
      );
    },

    resumenBreve: () =>
      datos.resumenTexto.length === 0 ? null : (
        <View style={{ ...styles.tablaContenedor, padding: 12, marginBottom: 14 }} wrap={false}>
          <Text style={styles.seccionTitulo}>RESUMEN</Text>
          {datos.resumenTexto.map((t, i) => (
            <Text key={i} style={styles.listaItem}>
              • {t}
            </Text>
          ))}
        </View>
      ),

    tablaProyectos: () => <TablaProyectosPdf filas={datos.filasProyecto} sla={datos.slaPromedio} />,

    disponibilidad: () => (
      <View style={{ marginBottom: 14 }} wrap={false}>
        <View style={{ ...styles.fila, marginBottom: c.notas.length > 0 ? 6 : 0 }}>
          <Tarjeta titulo="SLA del periodo">
            <Text style={styles.kpiValor}>{fmtPct(datos.slaPromedio)}</Text>
            <Text style={styles.kpiCaption}>Disponibilidad promedio del {fmtFechaPdf(datos.desde)} al {fmtFechaPdf(datos.hasta)}</Text>
          </Tarjeta>
          <Tarjeta titulo={`Unidades al corte (${fmtFechaPdf(datos.hasta)})`}>
            <Text style={styles.kpiValor}>{c.activas}</Text>
            <Text style={styles.kpiCaption}>
              {c.disponiblesAlCorte} disponibles + <Text style={{ color: GRIS }}>{c.noDisponiblesAlCorte} no disponibles</Text> = {c.activas} activas
            </Text>
            {c.bajas > 0 && <Text style={styles.kpiCaption}>De {c.registradas} registradas, {c.bajas === 1 ? "1 dada de baja no cuenta" : `${c.bajas} dadas de baja no cuentan`}.</Text>}
          </Tarjeta>
          <Tarjeta titulo="No disponibles por motivo">
            {datos.porMotivo.length === 0 ? (
              <Text style={styles.listaVacio}>Ninguna</Text>
            ) : (
              datos.porMotivo.map((m) => (
                <Text key={m.motivo} style={{ ...styles.listaItem, color: SLATE }}>
                  • {etiquetaMotivo(m.motivo)}: {m.cantidad}
                </Text>
              ))
            )}
          </Tarjeta>
        </View>
        {c.notas.map((n, i) => (
          <Text key={i} style={styles.kpiCaption}>
            • {n}
          </Text>
        ))}
      </View>
    ),

    presupuestoPartidas: () => <PresupuestoPartidasPdf datos={datos} />,

    mesVsMes: () => <MesVsMesPdf mesVsMes={datos.mesVsMes} />,
    flotaPorProyecto: () => <TablaFlotaPorProyecto datos={datos.flotaPorProyecto} />,

    proximosServicios: () => (
      <View style={styles.fila} wrap={false}>
        <Tarjeta titulo="Próximos servicios (7 días)">
          <ListaProximosServicios datos={datos} />
        </Tarjeta>
        <View style={{ flex: 2 }} />
      </View>
    ),

    unidadesNoDisponibles: () => <TablaUnidadesNoDisponibles datos={datos} />,

    siniestros: () => <TablaSiniestros datos={datos} />,

    apoyosComprasFinanzas: () => <TablaApoyosComprasFinanzas datos={datos} />,

    ocSinPagar: () => <OcSinPagarPdf oc={datos.ocSinPagar} />,

    checklistsPendientes: () => (
      <>
        <View style={styles.fila} wrap={false}>
          <Tarjeta titulo="Checklist diario">
            <Text style={styles.kpiValor}>{fmtPct(datos.checklistDiario.pct)}</Text>
            <Text style={styles.kpiCaption}>
              {datos.checklistDiario.diasConCambio === 0 ? "Sin cambios de operador en Mi Turno en el periodo." : `${datos.checklistDiario.diasConDiario} de ${datos.checklistDiario.diasConCambio} días con cambio de operador en Mi Turno tuvieron diario.`}
            </Text>
          </Tarjeta>
          <Tarjeta titulo="Checklist semanal">
            <Text style={styles.kpiValor}>{fmtPct(datos.checklistSemanal.pct)}</Text>
            <Text style={styles.kpiCaption}>
              {datos.checklistSemanal.conSemanal} de {datos.checklistSemanal.disponibles} unidades disponibles con semanal en el periodo.
            </Text>
          </Tarjeta>
          <View style={{ flex: 1 }} />
        </View>
        <TablaUnidades titulo="DIARIOS PENDIENTES — DÍAS CON CAMBIO DE OPERADOR SIN DIARIO" filas={datos.checklistsPendientes.diarios} columnaDetalle="DÍAS SIN DIARIO" vacio="Todos los días con cambio de operador tuvieron diario." />
        <TablaUnidades titulo="SEMANALES PENDIENTES — DISPONIBLES SIN SEMANAL" filas={datos.checklistsPendientes.semanales} columnaDetalle="DISPONIBILIDAD AL CORTE" vacio="Todas las unidades disponibles tienen checklist semanal." />
      </>
    ),

    checklistsRealizados: () => (
      <>
        <TablaUnidades titulo="CHECKLISTS DIARIOS REALIZADOS EN EL PERIODO" filas={datos.checklistsRealizados.diarios} columnaDetalle="CHECKLISTS" vacio="Ninguna unidad registró checklist diario en el periodo." />
        <TablaUnidades titulo="CHECKLISTS SEMANALES REALIZADOS EN EL PERIODO" filas={datos.checklistsRealizados.semanales} columnaDetalle="CHECKLISTS" vacio="Ninguna unidad registró checklist semanal en el periodo." />
      </>
    ),

    // Alerta, no falla: título en ámbar, nunca rojo.
    movimientoSinTurno: () => <TablaUnidades titulo="ALERTA — UNIDADES CON MOVIMIENTO SIN TURNO" colorTitulo={AMBAR} filas={datos.movimientoSinTurno} columnaDetalle="DÍAS CON MOVIMIENTO SIN TURNO" vacio="Toda la operación del periodo tuvo turno registrado." />,

    gpsSinMovimiento: () => (
      <>
        <Text style={{ ...styles.kpiCaption, marginTop: 0, marginBottom: 8 }}>
          GPS del periodo: {c.gpsMovieron} se movieron + {c.gpsSinMovimiento} sin movimiento + {c.gpsSinReporte} sin reporte = {c.activas} unidades activas.
        </Text>
        <TablaUnidades titulo="UNIDADES SIN MOVIMIENTO GPS (MENOS DE 1 KM)" filas={datos.gpsSinMovimiento} columnaDetalle="RECORRIDO" vacio="Todas las unidades que reportaron GPS se movieron." />
        <TablaUnidades titulo="UNIDADES SIN REPORTE GPS EN EL PERIODO" filas={datos.gpsSinReporte} columnaDetalle="ÚLTIMO REPORTE" vacio="Todas las unidades reportaron GPS en el periodo." />
      </>
    ),

    datosAdicionales: () => {
      if (datos.camposExtra.length === 0) return null;
      const tarjetas: ReactNode[] = [];
      for (const c of datos.camposExtra) {
        const sufijoAgrupacion = c.agrupacionTemporal ? ` (${AGRUPACION_TEMPORAL_LABEL[c.agrupacionTemporal]})` : "";
        const detalleCampo = `${c.campoLabel} · ${etiquetaAlcance(datos.proyectoLabel)}`;
        const etiquetaPeriodo = c.periodoAcotado ? `Periodo: ${fmtFechaCorta(datos.desde)} – ${fmtFechaCorta(datos.hasta)}` : "Histórico, sin acotar";
        const tituloPeriodo = `${c.datasetLabel} del periodo${sufijoAgrupacion}`;
        tarjetas.push(
          c.tipoVisualizacion === "kpi" ? (
            <TarjetaKpi
              key={`${c.datasetId}.${c.campoId}`}
              titulo={tituloPeriodo}
              valor={c.valorKpi ?? 0}
              caption={`${detalleCampo} · ${etiquetaPeriodo}`}
              campoLabel={c.campoLabel}
              reglasColor={c.reglasColor}
              sufijo={c.sufijo}
            />
          ) : (
            <TarjetaBarras
              key={`${c.datasetId}.${c.campoId}`}
              titulo={tituloPeriodo}
              vacio="Sin datos."
              filas={(c.filas ?? []).map((f) => ({ label: f.label, valor: f.valor }))}
              formatear={(v) => formatearValorBI(v, c.sufijo)}
              reglasColor={c.reglasColor}
              pie={`${detalleCampo} · ${etiquetaPeriodo}`}
            />
          )
        );
        if (c.acumuladoAnio) {
          const tituloAnio = `${c.datasetLabel} — Acumulado anual`;
          const etiquetaAnio = `Acumulado ${c.acumuladoAnio.anio}: 1 ene – ${fmtFechaCorta(datos.hasta)}`;
          tarjetas.push(
            c.tipoVisualizacion === "kpi" ? (
              <TarjetaKpi
                key={`${c.datasetId}.${c.campoId}.anio`}
                titulo={tituloAnio}
                valor={c.acumuladoAnio.valorKpi ?? 0}
                caption={`${detalleCampo} · ${etiquetaAnio}`}
                campoLabel={c.campoLabel}
                reglasColor={c.reglasColor}
                sufijo={c.sufijo}
              />
            ) : (
              <TarjetaBarras
                key={`${c.datasetId}.${c.campoId}.anio`}
                titulo={tituloAnio}
                vacio="Sin datos."
                filas={(c.acumuladoAnio.filas ?? []).map((f) => ({ label: f.label, valor: f.valor }))}
                formatear={(v) => formatearValorBI(v, c.sufijo)}
                reglasColor={c.reglasColor}
                pie={`${detalleCampo} · ${etiquetaAnio}`}
              />
            )
          );
        }
      }
      return enGrupos(tarjetas, TARJETAS_POR_FILA).map((grupo, i) => (
        <View key={i} style={styles.fila} wrap={false}>
          {grupo}
          {/* Rellena huecos de la última fila incompleta para que las tarjetas no se estiren de más. */}
          {grupo.length < TARJETAS_POR_FILA && Array.from({ length: TARJETAS_POR_FILA - grupo.length }).map((_, j) => (
            <View key={`hueco-${j}`} style={{ flex: 1 }} />
          ))}
        </View>
      ));
    },
  };

  return (
    <Page size="A4" orientation="landscape" style={styles.page}>
      <View style={styles.headerCard}>
        <View>
          <Text style={styles.headerTitulo}>{datos.proyectoLabel}</Text>
          <Text style={styles.headerSubtitulo}>
            ESTATUS DE FLOTA · {fmtFechaPdf(datos.desde).toUpperCase()} — {fmtFechaPdf(datos.hasta).toUpperCase()}
          </Text>
        </View>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- Image de @react-pdf/renderer, no <img> de HTML; no acepta `alt`. */}
        <Image src={KABAT_LOGO_DATA_URI} style={styles.headerLogo} />
      </View>

      {ordenSecciones.map((id) => (
        <Fragment key={id}>{seccionesDisponibles[id]()}</Fragment>
      ))}

      <View style={styles.footer} fixed>
        <Text style={styles.footerText}>Orión · Control Vehicular — Grupo Kabat</Text>
        <Text style={styles.footerText} render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
      </View>
    </Page>
  );
}

/** Ancho útil (pt) de una gráfica en la página A4 horizontal: 842 − 2×24 de margen − 2×8 de la tarjeta. React-pdf necesita el alto explícito de la imagen; sale de su proporción real. */
const ANCHO_GRAFICA_PDF = 778;
/** Alto máximo (pt) para que la gráfica + su título quepan en una página (595 − márgenes, encabezado y pie): un bloque wrap={false} más alto que la página descuadra el resto del documento. */
const ALTO_MAX_GRAFICA_PDF = 470;

function tamanoGraficaPdf(ancho: number, alto: number): { width: number; height: number; alignSelf: "center" } {
  const altoAncho = (ANCHO_GRAFICA_PDF * alto) / ancho;
  return altoAncho <= ALTO_MAX_GRAFICA_PDF
    ? { width: ANCHO_GRAFICA_PDF, height: altoAncho, alignSelf: "center" }
    : { width: (ALTO_MAX_GRAFICA_PDF * ancho) / alto, height: ALTO_MAX_GRAFICA_PDF, alignSelf: "center" };
}

/** Tabla de un widget de la vista de dashboard incluida en el reporte. */
function TablaWidgetVista({ widget }: { widget: Extract<WidgetReporte, { tipo: "tabla" }> }) {
  return (
    <View {...BLOQUE} wrap={widget.filas.length > 15}>
      <Text style={styles.seccionTitulo}>{widget.titulo.toUpperCase()}</Text>
      <View style={styles.tablaContenedor}>
        <View style={styles.tablaHeaderFila} fixed>
          {widget.columnas.map((c, i) => (
            <Text key={i} style={{ ...styles.tablaCeldaHeader, flex: 1, paddingHorizontal: 4, textAlign: c.numerica ? "right" : "left" }}>{c.label.toUpperCase()}</Text>
          ))}
        </View>
        {widget.filas.length === 0 ? (
          <View style={styles.tablaFila}>
            <Text style={{ ...styles.tablaCeldaTexto, color: SLATE, fontStyle: "italic" }}>Sin registros.</Text>
          </View>
        ) : (
          widget.filas.map((fila, i) => (
            <View key={i} style={styles.tablaFila} wrap={false}>
              {fila.map((v, j) => (
                <Text
                  key={j}
                  style={{
                    ...styles.tablaCeldaTexto,
                    flex: 1,
                    paddingHorizontal: 4,
                    textAlign: widget.columnas[j]?.numerica ? "right" : "left",
                    ...(widget.colores[i]?.[j] ? { color: widget.colores[i][j] as string, fontWeight: "bold" } : {}),
                  }}
                >
                  {formatearCeldaBI(v, widget.columnas[j]?.numerica ? "numero" : "texto", widget.columnas[j]?.sufijo)}
                </Text>
              ))}
            </View>
          ))
        )}
      </View>
      {widget.totalFilas > widget.filas.length && (
        <Text style={{ ...styles.kpiCaption, marginTop: 4 }}>Se muestran {widget.filas.length} de {widget.totalFilas} registros — el detalle completo está en el dashboard.</Text>
      )}
    </View>
  );
}

/** Página con la vista de "Mis dashboards" elegida al generar el reporte — sus KPIs y tablas, en el orden de la cuadrícula. */
function PaginaVistaDashboard({ vista }: { vista: VistaDashboardReporte }) {
  const kpis = vista.widgets.filter((w): w is Extract<WidgetReporte, { tipo: "kpi" }> => w.tipo === "kpi");
  const resto = vista.widgets.filter((w) => w.tipo !== "kpi");
  return (
    <Page size="A4" orientation="landscape" style={styles.page}>
      <View style={styles.headerCard}>
        <View>
          <Text style={styles.headerTitulo}>{vista.nombre}</Text>
          <Text style={styles.headerSubtitulo}>DASHBOARD · CIFRAS AL {fmtFechaPdf(new Date()).toUpperCase()}</Text>
        </View>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- Image de @react-pdf/renderer, no <img> de HTML; no acepta `alt`. */}
        <Image src={KABAT_LOGO_DATA_URI} style={styles.headerLogo} />
      </View>

      {enGrupos(kpis, TARJETAS_POR_FILA).map((grupo, i) => (
        <View key={`kpi-${i}`} style={styles.fila} wrap={false}>
          {grupo.map((k, j) => (
            <Tarjeta key={j} titulo={k.titulo}>
              <Text style={k.color ? { ...styles.kpiValor, color: k.color } : styles.kpiValor}>{formatearValorBI(k.valor, k.sufijo)}</Text>
              <Text style={styles.kpiCaption}>{k.detalle}</Text>
            </Tarjeta>
          ))}
          {grupo.length < TARJETAS_POR_FILA && Array.from({ length: TARJETAS_POR_FILA - grupo.length }).map((_, j) => (
            <View key={`kpi-hueco-${j}`} style={{ flex: 1 }} />
          ))}
        </View>
      ))}

      {resto.map((w, i) =>
        w.tipo === "tabla" ? (
          <TablaWidgetVista key={i} widget={w} />
        ) : w.tipo === "grafica" ? (
          <View key={i} style={{ marginBottom: 14 }} wrap={false}>
            <Text style={styles.seccionTitulo}>{w.titulo.toUpperCase()}</Text>
            {/* Sin `flex: 1` de styles.tarjeta: en una columna colapsa la tarjeta a alto 0 y la imagen no se ve. */}
            <View style={{ backgroundColor: "#ffffff", borderRadius: 8, borderWidth: 1, borderColor: BORDER, padding: 8 }}>
              {/* eslint-disable-next-line jsx-a11y/alt-text -- Image de @react-pdf/renderer, no <img> de HTML; no acepta `alt`. */}
              <Image src={`data:image/png;base64,${w.png}`} style={tamanoGraficaPdf(w.ancho, w.alto)} />
            </View>
            {w.nota && <Text style={{ ...styles.kpiCaption, marginTop: 4 }}>{w.nota}</Text>}
          </View>
        ) : w.tipo === "nota" ? (
          <View key={i} style={{ marginBottom: 14 }} wrap={false}>
            <Text style={styles.seccionTitulo}>{w.titulo.toUpperCase()}</Text>
            <Text style={styles.listaVacio}>{w.texto}</Text>
          </View>
        ) : null
      )}

      <View style={styles.footer} fixed>
        <Text style={styles.footerText}>Orión · Control Vehicular — Grupo Kabat</Text>
        <Text style={styles.footerText} render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
      </View>
    </Page>
  );
}

/**
 * Documento PDF del reporte "Estatus semanal de flota" — una página por
 * alcance: primero el resumen general (todos los proyectos permitidos, si se
 * incluyó), y después el desglose individual de cada proyecto seleccionado.
 * Ver src/lib/reportes/estatus-flota.ts y EstatusFlotaModal.
 */
export function EstatusFlotaDocument({
  datos,
  indicadoresDashboard,
  ordenSecciones,
  incluirGeneral = true,
  vistaDashboard,
  vistasDashboard,
}: {
  datos: EstatusFlotaReporte;
  indicadoresDashboard?: IndicadorDashboard[];
  /** Vista guardada de "Mis dashboards" elegida en el modal (compatibilidad con un solo dashboard). */
  vistaDashboard?: VistaDashboardReporte | null;
  /** Vistas guardadas de "Mis dashboards" elegidas en el modal — van como páginas iniciales. */
  vistasDashboard?: VistaDashboardReporte[] | null;
  /** Orden en que se muestran las secciones — ver EstatusFlotaModal. Sin especificar, usa ORDEN_SECCIONES_DEFAULT. */
  ordenSecciones?: SeccionReporteId[];
  /** Alcance completo de la plataforma (o de todo lo permitido al usuario) — independiente de qué proyectos se hayan seleccionado para desglosar. Se sigue calculando siempre (ver calcularEstatusFlotaReporte); esto solo decide si se incluye en el documento. */
  incluirGeneral?: boolean;
}) {
  const listaVistas = vistasDashboard ?? (vistaDashboard ? [vistaDashboard] : []);
  return (
    <Document>
      {listaVistas.map((vista) => (
        <PaginaVistaDashboard key={vista.id} vista={vista} />
      ))}
      {/* Los indicadores del dashboard actual solo aplican al alcance general —
          es el mismo alcance que se ve al abrir "Mis dashboards". */}
      {incluirGeneral && <PaginaEstatus datos={datos.general} indicadoresDashboard={indicadoresDashboard} ordenSecciones={ordenSecciones} />}
      {datos.porProyecto.map((p, i) => (
        <PaginaEstatus key={i} datos={p} ordenSecciones={ordenSecciones} />
      ))}
    </Document>
  );
}
