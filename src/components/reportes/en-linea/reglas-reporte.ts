import type { FilaProyectoReporte, MesVsMesReporte } from "@/lib/reportes/estatus-flota";

/**
 * Reglas de presentación del reporte de Estatus de flota que comparten la
 * página pública /r/[token] y el PDF (EstatusFlotaDocument), para que los dos
 * digan lo mismo. Puro (sin Prisma): corre en el servidor y en el navegador.
 */

const MANTENIMIENTO = ["MANTENIMIENTO_PREVENTIVO", "MANTENIMIENTO_CORRECTIVO"];

export type ColumnasGasto = { gasolina: number; casetas: number; mantenimiento: number; otros: number };

/** Columna de la tabla «Por proyecto» a la que va una partida; lo que no es gasolina, casetas ni mantenimiento va a «otros». */
export const grupoGasto = (categoria: string): keyof ColumnasGasto =>
  categoria === "GASOLINA" ? "gasolina" : categoria === "CASETAS" ? "casetas" : MANTENIMIENTO.includes(categoria) ? "mantenimiento" : "otros";

/** Gasto por partida en las columnas de la tabla «Por proyecto», así las columnas suman el total. */
export function columnasGasto(gastoPorCategoria: { categoria: string; monto: number }[]): ColumnasGasto {
  const c: ColumnasGasto = { gasolina: 0, casetas: 0, mantenimiento: 0, otros: 0 };
  for (const { categoria, monto } of gastoPorCategoria) c[grupoGasto(categoria)] += monto;
  return c;
}

/** Renglón de totales de la tabla «Por proyecto»: la suma de las filas, para que cuadre a la vista; el % anual se recalcula sobre las sumas, sin tope. */
export function totalFilasProyecto(filas: FilaProyectoReporte[]) {
  const suma = (campo: "totalUnidades" | "disponiblesAlCorte" | "gastoTotal" | "presupuestoAnual" | "gastoAcumuladoAnio") => filas.reduce((acc, f) => acc + f[campo], 0);
  const presupuestoAnual = suma("presupuestoAnual");
  const gastoAcumuladoAnio = suma("gastoAcumuladoAnio");
  return {
    totalUnidades: suma("totalUnidades"),
    disponiblesAlCorte: suma("disponiblesAlCorte"),
    gasto: columnasGasto(filas.flatMap((f) => f.gastoPorCategoria)),
    gastoTotal: suma("gastoTotal"),
    presupuestoAnual,
    gastoAcumuladoAnio,
    pctPresupuestoAnual: presupuestoAnual > 0 ? (gastoAcumuladoAnio / presupuestoAnual) * 100 : null,
  };
}

/** Rojo solo al exceder lo presupuestado (más de 100 %); verde hasta entonces; sin presupuesto, sin color. */
export function estadoPresupuesto(pct: number | null): "excedido" | "dentro" | null {
  return pct === null ? null : pct > 100 ? "excedido" : "dentro";
}

type FilaMes = MesVsMesReporte["filas"][number];

/** Mes contra mes: diferencia (actual − anterior) y si es mejora según `mejorSiSube` (null = sin cambio). null si falta alguno de los dos meses. */
export function cambioMes(fila: Pick<FilaMes, "actual" | "anterior" | "mejorSiSube">): { diferencia: number; mejora: boolean | null } | null {
  if (fila.actual === null || fila.anterior === null) return null;
  const diferencia = fila.actual - fila.anterior;
  return { diferencia, mejora: Math.abs(diferencia) < 1e-9 ? null : diferencia > 0 === fila.mejorSiSube };
}

const FMT_MXN = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", minimumFractionDigits: 0, maximumFractionDigits: 0 });
const FMT_MXN_COMPACTO = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: 1 });
const FMT_NUM = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 1 });

/** Pesos sin centavos ("$1,234,568"). */
export const fmtMxn = (v: number) => FMT_MXN.format(v);
/** Pesos abreviados para resúmenes de una línea ("$1.2 M"). */
export const fmtMxnCompacto = (v: number) => FMT_MXN_COMPACTO.format(v);
export const fmtNum = (v: number) => FMT_NUM.format(v);
export const fmtPct = (v: number | null) => (v === null ? "—" : `${FMT_NUM.format(v)}%`);

/** Tope del eje Y: cuatro pasos iguales de una cifra redonda (1, 1.5, 2, 2.5, 3, 4, 5, 6 u 8 × 10ⁿ) que cubren el máximo. */
export function topeEje(max: number): number {
  if (!(max > 0)) return 1;
  const crudo = max / 4;
  const p = 10 ** Math.floor(Math.log10(crudo));
  const paso = ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * p >= crudo * (1 - 1e-9)) ?? 10) * p;
  return paso * 4;
}

export function fmtValorMes(v: number | null, formato: FilaMes["formato"]): string {
  if (v === null) return "—";
  return formato === "pct" ? fmtPct(v) : formato === "mxn" ? fmtMxn(v) : fmtNum(v);
}

/** Diferencia con signo, en puntos porcentuales si el indicador es un %. Solo ASCII: el PDF usa Helvetica (sin «−» ni flechas). */
export function fmtCambioMes(diferencia: number, formato: FilaMes["formato"]): string {
  const signo = diferencia > 0 ? "+" : diferencia < 0 ? "-" : "";
  const abs = Math.abs(diferencia);
  return signo + (formato === "pct" ? `${FMT_NUM.format(abs)} pp` : formato === "mxn" ? FMT_MXN.format(abs) : FMT_NUM.format(abs));
}
