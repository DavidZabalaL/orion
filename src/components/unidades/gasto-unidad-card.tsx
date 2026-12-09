"use client";

import { useId, useState, type Dispatch, type SetStateAction } from "react";
import { ChevronDown, ChevronRight, Eye } from "lucide-react";
import { fmtFecha, fmtMoney } from "@/lib/formato";
import { Modal } from "@/components/ui/modal";
import type { GastoPorProyecto, GastoProyecto, GastoUnidad, PartidaGasto } from "@/lib/gasto-unidad";

const COLOR_GRUPO: Record<string, string> = {
  combustible: "#2a78d6",
  casetas: "#eb6834",
  mantenimiento: "#1baf7a",
  tramites: "#eda100",
  siniestros: "#e34948",
  seguros: "#4a3aa7",
  otros: "#6b7785",
};

type HistoricoProyecto = { proyectoId: string; fechaInicio: string; fechaFin: string | null; proyecto: { nombre: string } };

/**
 * Gasto total de la unidad como un campo discreto de la ficha (total del año
 * en curso) con un botón que abre el desglose por partida en una ventana
 * flotante. Ver src/lib/gasto-unidad.ts para las fuentes de cada partida.
 * `porProyecto` solo llega si la unidad ha pasado por más de un proyecto.
 */
export function GastoUnidadCampo({
  numeroEconomico,
  anio,
  historico,
  porProyecto,
  historicosProyecto = [],
  proyectoActualId = null,
}: {
  numeroEconomico: string;
  anio: GastoUnidad;
  historico: GastoUnidad;
  porProyecto?: GastoPorProyecto;
  historicosProyecto?: HistoricoProyecto[];
  proyectoActualId?: string | null;
}) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <span className="flex flex-wrap items-center gap-2">
        <span style={{ fontFamily: "var(--font-mono)" }}>{fmtMoney(anio.total)}</span>
        <span style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>año en curso</span>
        <button
          type="button"
          onClick={() => setAbierto(true)}
          className="flex items-center gap-1 rounded-md px-2 h-6"
          style={{ background: "var(--chip)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", fontWeight: 600 }}
        >
          <Eye size={12} /> Ver desglose
        </button>
      </span>
      {abierto && (
        <Modal title={`Gasto total — ${numeroEconomico}`} onClose={() => setAbierto(false)} maxWidth={620}>
          <GastoUnidadDesglose anio={anio} historico={historico} porProyecto={porProyecto} historicosProyecto={historicosProyecto} proyectoActualId={proyectoActualId} />
        </Modal>
      )}
    </>
  );
}

/** Desglose por partida o por proyecto (año en curso o histórico) — contenido de la ventana flotante. */
function GastoUnidadDesglose({
  anio,
  historico,
  porProyecto,
  historicosProyecto,
  proyectoActualId,
}: {
  anio: GastoUnidad;
  historico: GastoUnidad;
  porProyecto?: GastoPorProyecto;
  historicosProyecto: HistoricoProyecto[];
  proyectoActualId: string | null;
}) {
  const [periodo, setPeriodo] = useState<"anio" | "historico">("anio");
  const [vista, setVista] = useState<"partida" | "proyecto">("partida");
  const actualId = proyectoActualId ?? historicosProyecto.find((h) => !h.fechaFin)?.proyectoId ?? null;
  // Vive aquí y no en DesgloseProyectos para que lo abierto sobreviva al cambiar a "Por partida" y volver.
  const [abiertos, setAbiertos] = useState(() => new Set(actualId ? [actualId] : []));
  const g = periodo === "anio" ? anio : historico;
  const max = Math.max(...g.partidas.map((p) => p.monto), 1);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmentado valor={periodo} onChange={setPeriodo} opciones={[["anio", "Año en curso"], ["historico", "Histórico"]]} />
        {porProyecto && <Segmentado valor={vista} onChange={setVista} opciones={[["partida", "Por partida"], ["proyecto", "Por proyecto"]]} />}
      </div>

      <div className="mb-4" style={{ fontFamily: "var(--font-mono)", fontSize: "var(--text-2xl)", fontWeight: 700, color: "var(--sidebar-text-active)" }}>
        {fmtMoney(g.total)}
      </div>

      {g.partidas.length === 0 ? (
        <p style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text)" }}>Sin gastos registrados en este periodo.</p>
      ) : porProyecto && vista === "proyecto" ? (
        <DesgloseProyectos
          lista={porProyecto[periodo]}
          total={g.total}
          nombres={porProyecto.nombres}
          historicos={historicosProyecto}
          proyectoActualId={actualId}
          abiertos={abiertos}
          setAbiertos={setAbiertos}
        />
      ) : (
        <div className="flex flex-col gap-2.5">
          {g.partidas.map((p) => (
            <FilaPartida key={p.clave} p={p} max={max} total={g.total} />
          ))}
        </div>
      )}
      <p className="mt-3" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>
        Combustible, casetas, gastos de mantenimiento y trámites (sin cancelados), siniestros (arrastre y reparación) y pólizas de seguro.
        {porProyecto && vista === "proyecto" && " El proyecto sale del registro del gasto o, si no lo trae, del periodo en que la unidad estaba asignada a ese proyecto."}
      </p>
    </div>
  );
}

function Segmentado<T extends string>({ valor, onChange, opciones }: { valor: T; onChange: (v: T) => void; opciones: [T, string][] }) {
  return (
    <div className="flex rounded-md p-0.5" style={{ background: "var(--chip)" }}>
      {opciones.map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={valor === v}
          onClick={() => onChange(v)}
          className="rounded px-3 h-7"
          style={{
            background: valor === v ? "var(--panel-bg)" : "transparent",
            color: "var(--sidebar-text-active)",
            fontFamily: "var(--font-ui)",
            fontSize: "var(--text-xs)",
            fontWeight: valor === v ? 600 : 400,
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function FilaPartida({ p, max, total }: { p: PartidaGasto; max: number; total: number }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-44 shrink-0 truncate" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text-active)" }} title={p.label}>
        {p.label}
      </span>
      <div className="h-2.5 flex-1 overflow-hidden rounded-full" style={{ background: "var(--chip)" }}>
        <div style={{ width: `${Math.max(1, (p.monto / max) * 100)}%`, height: "100%", background: COLOR_GRUPO[p.grupo] ?? COLOR_GRUPO.otros, borderRadius: 999 }} />
      </div>
      <span className="w-32 shrink-0 text-right" style={{ fontFamily: "var(--font-mono)", fontSize: "var(--text-sm)", fontWeight: 600, color: "var(--sidebar-text-active)" }}>
        {fmtMoney(p.monto)}
      </span>
      <span className="w-12 shrink-0 text-right" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>
        {total > 0 ? `${Math.round((p.monto / total) * 100)}%` : ""}
      </span>
    </div>
  );
}

/** Un colapsable por proyecto: el actual primero (abierto), luego los anteriores del más reciente al más viejo y "Sin proyecto asignado" al final. */
function DesgloseProyectos({
  lista,
  total,
  nombres,
  historicos,
  proyectoActualId,
  abiertos,
  setAbiertos,
}: {
  lista: GastoProyecto[];
  total: number;
  nombres: Record<string, string>;
  historicos: HistoricoProyecto[];
  proyectoActualId: string | null;
  abiertos: Set<string>;
  setAbiertos: Dispatch<SetStateAction<Set<string>>>;
}) {
  const idBase = useId();
  // historicos llega ordenado por fechaInicio desc; los proyectos que solo aparecen como reportante van después.
  const orden = [...new Set([proyectoActualId, ...historicos.map((h) => h.proyectoId)])].filter((id): id is string => !!id);
  const rango = (id: string | null) => (id === null ? Infinity : orden.includes(id) ? orden.indexOf(id) : orden.length);
  const filas = lista.filter((gp) => gp.total > 0).sort((a, b) => rango(a.proyectoId) - rango(b.proyectoId));

  return (
    <div className="flex flex-col">
      {filas.map((gp, i) => {
        const clave = gp.proyectoId ?? "sin-proyecto";
        const abierto = abiertos.has(clave);
        const pct = total > 0 ? (gp.total / total) * 100 : 0;
        const periodos = historicos.filter((h) => h.proyectoId === gp.proyectoId).reverse();
        const subtitulo =
          gp.proyectoId === null
            ? "Fuera de los periodos del historial de proyectos"
            : periodos.length
              ? periodos.map((h) => `${fmtFecha(h.fechaInicio)} → ${h.fechaFin ? fmtFecha(h.fechaFin) : "hoy"}`).join(" · ")
              : "Reportado directamente a este proyecto";
        const max = Math.max(...gp.partidas.map((p) => p.monto), 1);
        return (
          <div key={clave} className="py-3" style={{ borderTop: i ? "1px solid var(--field-border)" : undefined }}>
            <button
              type="button"
              aria-expanded={abierto}
              aria-controls={`${idBase}-${clave}`}
              onClick={() =>
                setAbiertos((prev) => {
                  const s = new Set(prev);
                  if (!s.delete(clave)) s.add(clave);
                  return s;
                })
              }
              className="flex w-full items-start gap-2 text-left"
            >
              {abierto ? <ChevronDown size={16} color="var(--sidebar-text)" className="mt-0.5 shrink-0" /> : <ChevronRight size={16} color="var(--sidebar-text)" className="mt-0.5 shrink-0" />}
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-3">
                  <span className="flex-1 truncate" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", fontWeight: 600, color: "var(--sidebar-text-active)" }}>
                    {gp.proyectoId === null ? "Sin proyecto asignado" : (historicos.find((h) => h.proyectoId === gp.proyectoId)?.proyecto.nombre ?? nombres[gp.proyectoId] ?? "Proyecto")}
                  </span>
                  <span className="w-32 shrink-0 text-right" style={{ fontFamily: "var(--font-mono)", fontSize: "var(--text-sm)", fontWeight: 600, color: "var(--sidebar-text-active)" }}>
                    {fmtMoney(gp.total)}
                  </span>
                  <span className="w-12 shrink-0 text-right" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>
                    {Math.round(pct)}%
                  </span>
                </span>
                <span className="mt-1 block h-1 overflow-hidden rounded-full" style={{ background: "var(--chip)" }}>
                  <span className="block h-full" style={{ width: `${Math.max(1, pct)}%`, background: "var(--sidebar-text)", borderRadius: 999 }} />
                </span>
                <span className="mt-1 block" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)" }}>
                  {subtitulo}
                </span>
              </span>
            </button>
            {abierto && (
              <div id={`${idBase}-${clave}`} className="mt-3 flex flex-col gap-2.5 pl-6">
                {gp.partidas.map((p) => (
                  <FilaPartida key={p.clave} p={p} max={max} total={gp.total} />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
