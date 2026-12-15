"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Modal } from "@/components/ui/modal";
import { cambioMes, fmtCambioMes, fmtPct, topeEje } from "./reglas-reporte";

/**
 * Piezas visuales de la página del reporte (/r/[token]): un solo tooltip, la
 * ventana de detalle (las listas que se abren al tocar un número), medidores,
 * barras segmentadas y pastillas. Specs del skill dataviz: marcas delgadas,
 * 2 px de aire entre segmentos y el tooltip como complemento — cada valor
 * también está escrito en la leyenda, la lista o la tabla de al lado.
 */

type Puntero = { clientX: number; clientY: number };
type Api = {
  mostrar: (e: Puntero, contenido: ReactNode) => void;
  ocultar: () => void;
  abrir: (titulo: string, contenido: ReactNode) => void;
};

const Contexto = createContext<Api | null>(null);

export function useTablero(): Api {
  const api = useContext(Contexto);
  if (!api) throw new Error("useTablero va dentro de <ProveedorTablero>");
  return api;
}

export function ProveedorTablero({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<(Puntero & { contenido: ReactNode }) | null>(null);
  const [detalle, setDetalle] = useState<{ titulo: string; contenido: ReactNode } | null>(null);
  // Estable: quien lo consume no se vuelve a pintar cada vez que se mueve el tooltip.
  const api = useMemo<Api>(
    () => ({
      mostrar: (e, contenido) => setTip({ clientX: e.clientX, clientY: e.clientY, contenido }),
      ocultar: () => setTip(null),
      abrir: (titulo, contenido) => {
        setTip(null);
        setDetalle({ titulo, contenido });
      },
    }),
    [],
  );

  useEffect(() => {
    const ocultar = () => setTip(null);
    // Al saltar a un proyecto (cambia el #) se cierra la ventana: su contenido era del bloque anterior.
    const cerrar = () => setDetalle(null);
    window.addEventListener("scroll", ocultar, { passive: true, capture: true });
    window.addEventListener("hashchange", cerrar);
    return () => {
      window.removeEventListener("scroll", ocultar, { capture: true });
      window.removeEventListener("hashchange", cerrar);
    };
  }, []);

  return (
    <Contexto.Provider value={api}>
      {children}
      {tip && (
        <div
          role="tooltip"
          className="rl-tip"
          style={{
            left: Math.max(8, Math.min(tip.clientX + 14, window.innerWidth - 272)),
            top: tip.clientY + 18,
            transform: tip.clientY > window.innerHeight - 150 ? "translateY(calc(-100% - 34px))" : undefined,
          }}
        >
          {tip.contenido}
        </div>
      )}
      {detalle && (
        <Modal title={detalle.titulo} onClose={() => setDetalle(null)} maxWidth={980}>
          {detalle.contenido}
        </Modal>
      )}
    </Contexto.Provider>
  );
}

/** Contenido del tooltip: el valor manda y la etiqueta acompaña; la serie se marca con una rayita de su color. */
export function ContenidoTip({ titulo, filas }: { titulo: string; filas: { color?: string; etiqueta: string; valor: string }[] }) {
  return (
    <>
      <div className="rl-tip-t">{titulo}</div>
      {filas.map((f) => (
        <div key={f.etiqueta} className="rl-tip-r">
          <span>
            {f.color && <i style={{ background: f.color }} />}
            {f.etiqueta}
          </span>
          <b>{f.valor}</b>
        </div>
      ))}
    </>
  );
}

export type Parte = { clave: string; etiqueta: string; valor: number; color: string };

/**
 * Un todo partido en partes (≤ 6), sin texto adentro: la leyenda o la tabla de al lado dicen cuánto es cada una.
 * Solo <span>: cabe dentro de un botón (las tarjetas KPI). `conPct` false donde un % repetiría el SLA (unidades disponibles).
 */
export function BarraSegmentada({ partes, titulo, formato, grosor = 8, conPct = true }: { partes: Parte[]; titulo: string; formato: (v: number) => string; grosor?: number; conPct?: boolean }) {
  const { mostrar, ocultar } = useTablero();
  const total = partes.reduce((a, p) => a + p.valor, 0);
  const valor = (v: number) => (conPct && total > 0 ? `${formato(v)} · ${fmtPct((v / total) * 100)}` : formato(v));
  return (
    <span className="rl-seg" style={{ height: grosor }} role="img" aria-label={`${titulo}: ${partes.map((p) => `${p.etiqueta} ${valor(p.valor)}`).join("; ")}`}>
      {total <= 0 ? (
        <span style={{ flex: "1 1 0", background: "var(--chip)" }} />
      ) : (
        partes
          .filter((p) => p.valor > 0)
          .map((p) => (
            <span
              key={p.clave}
              style={{ flex: `${p.valor} 1 0`, background: p.color }}
              onPointerMove={(e) => mostrar(e, <ContenidoTip titulo={titulo} filas={[{ color: p.color, etiqueta: p.etiqueta, valor: valor(p.valor) }]} />)}
              onPointerLeave={ocultar}
            />
          ))
      )}
    </span>
  );
}

/** Leyenda en renglones: muestra, nombre, cifra y su parte del total. */
export function LeyendaPartes({ partes, formato }: { partes: Parte[]; formato: (v: number) => string }) {
  const total = partes.reduce((a, p) => a + p.valor, 0);
  return (
    <ul className="rl-ley">
      {partes.map((p) => (
        <li key={p.clave}>
          <i style={{ background: p.color }} aria-hidden />
          <span>{p.etiqueta}</span>
          <b>{formato(p.valor)}</b>
          <span className="rl-ley-p">{total > 0 ? fmtPct((p.valor / total) * 100) : "—"}</span>
        </li>
      ))}
    </ul>
  );
}

export type Tono = "acento" | "ok" | "excedido" | "gris";
const TONOS: Record<Tono, [relleno: string, riel: string]> = {
  acento: ["var(--color-primary)", "var(--rl-acento-suave)"],
  ok: ["var(--rep-ok)", "var(--status-cerrado-bg)"],
  excedido: ["var(--rep-excedido)", "var(--status-escena-bg)"],
  gris: ["var(--rl-gris)", "var(--chip)"],
};

/** Medidor de una razón contra su límite; el ancho se topa en 100 % y el % escrito al lado va sin tope. Decorativo: la cifra siempre va en texto. */
export function Medidor({ pct, tono = "acento", grosor = 8 }: { pct: number | null; tono?: Tono; grosor?: number }) {
  const [relleno, riel] = TONOS[tono];
  return (
    <span className="rl-medidor" style={{ height: grosor, background: riel }} aria-hidden>
      {pct !== null && pct > 0 && <span style={{ width: `${Math.min(100, pct)}%`, background: relleno }} />}
    </span>
  );
}

/** Tope «redondo» del eje (1, 2, 2.5 o 5 × 10ⁿ) para que las 5 marcas caigan en cifras limpias. */
/** Columna con la punta redondeada (4 px) y la base recta sobre el eje. */
const columna = (x: number, y: number, w: number, h: number) => {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
};

type PuntoGrafica = { clave: string; etiqueta: string; valor: number | null; actual: boolean };

/**
 * Una cifra a lo largo de los últimos envíos, en columnas desde 0: eje Y con 5 marcas, el valor del envío
 * actual escrito sobre su columna y el resto en el tooltip; la tabla gemela va junto a la gráfica.
 */
export function GraficaTendencia({ puntos, titulo, formato, formatoEje }: { puntos: PuntoGrafica[]; titulo: string; formato: (v: number) => string; formatoEje: (v: number) => string }) {
  const { mostrar, ocultar } = useTablero();
  const ref = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAncho(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const ALTO = 240;
  const M = { arriba: 22, derecha: 8, abajo: 26, izquierda: 64 };
  const util = { w: Math.max(0, ancho - M.izquierda - M.derecha), h: ALTO - M.arriba - M.abajo };
  const max = topeEje(Math.max(0, ...puntos.map((p) => p.valor ?? 0)));
  const y = (v: number) => M.arriba + util.h - (v / max) * util.h;
  const slot = puntos.length > 0 ? util.w / puntos.length : 0;
  const bw = Math.min(44, slot * 0.6);
  // Con poco ancho se escribe una etiqueta sí y n no, contando desde el envío actual (el último).
  const cada = slot > 0 ? Math.max(1, Math.ceil((Math.max(...puntos.map((p) => p.etiqueta.length)) * 6.2 + 12) / slot)) : 1;

  return (
    <div ref={ref} className="rl-tendencia">
      {ancho > 0 && (
        <svg width={ancho} height={ALTO} role="img" aria-label={`${titulo}: ${puntos.map((p) => `${p.etiqueta} ${p.valor === null ? "sin dato" : formato(p.valor)}`).join("; ")}`}>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <g key={t}>
              <line x1={M.izquierda} x2={ancho - M.derecha} y1={y(max * t)} y2={y(max * t)} className="rl-eje-l" />
              <text x={M.izquierda - 8} y={y(max * t)} dy="0.32em" textAnchor="end" className="rl-eje-t">
                {formatoEje(max * t)}
              </text>
            </g>
          ))}
          {puntos.map((p, i) => {
            const cx = M.izquierda + slot * i + slot / 2;
            return (
              <g
                key={p.clave}
                className="rl-col"
                onPointerMove={(e) => mostrar(e, <ContenidoTip titulo={p.etiqueta} filas={[{ color: "var(--s1)", etiqueta: titulo, valor: p.valor === null ? "Sin dato" : formato(p.valor) }]} />)}
                onPointerLeave={ocultar}
              >
                <rect x={cx - slot / 2} y={M.arriba} width={slot} height={util.h} fill="transparent" />
                {p.valor !== null && p.valor > 0 && <path d={columna(cx - bw / 2, y(p.valor), bw, y(0) - y(p.valor))} fill="var(--s1)" />}
                {/* La cifra solo si cabe en su columna; si no, la marcan la etiqueta en negritas, el tooltip y la tabla. */}
                {p.actual && p.valor !== null && formato(p.valor).length * 6.5 <= slot && (
                  <text x={cx} y={y(p.valor) - 7} textAnchor="middle" className="rl-eje-t rl-eje-actual">
                    {formato(p.valor)}
                  </text>
                )}
                {(puntos.length - 1 - i) % cada === 0 && (
                  <text x={cx} y={ALTO - 8} textAnchor="middle" className={p.actual ? "rl-eje-t rl-eje-actual" : "rl-eje-t"}>
                    {p.etiqueta}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

export function Pill({ tono, children }: { tono: "ok" | "excedido" | "alerta" | "info" | "neutro"; children: ReactNode }) {
  return <span className={`rl-pill rl-pill-${tono}`}>{children}</span>;
}

/** Cambio contra el periodo anterior: verde si mejora; si empeora, gris (rojo solo para presupuesto excedido). */
export function Delta({ actual, anterior, mejorSiSube, formato, contra }: { actual: number | null; anterior: number | null | undefined; mejorSiSube: boolean; formato: "pct" | "mxn" | "num"; contra?: string }) {
  const c = anterior === undefined ? null : cambioMes({ actual, anterior, mejorSiSube });
  if (!c) return null;
  return (
    <span className="rl-delta">
      <Pill tono={c.mejora ? "ok" : "neutro"}>
        <span aria-hidden>{c.diferencia > 0 ? "▲" : c.diferencia < 0 ? "▼" : "="}</span>
        {c.mejora === null ? "Sin cambio" : fmtCambioMes(c.diferencia, formato)}
        <span className="sr-only">{c.mejora === null ? "" : c.mejora ? " (mejora)" : " (empeora)"}</span>
      </Pill>
      {contra && <span>vs {contra}</span>}
    </span>
  );
}
