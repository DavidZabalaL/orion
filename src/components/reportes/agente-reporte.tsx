"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2, SendHorizontal, Sparkles } from "lucide-react";

/**
 * Chat con el agente de IA (Gemini) sobre el reporte de la liga pública
 * /r/[token]. Contrato dic-2026: la página lo monta con el token; la ruta de
 * API valida ese token y limita las consultas al alcance del reporte. La
 * conversación vive solo en memoria (no se guarda): cada pregunta manda los
 * últimos turnos como contexto.
 */

type Turno = { rol: "usuario" | "agente"; texto: string; consultas?: string[] };

const SUGERENCIAS = [
  "¿Qué unidades no están disponibles y por qué?",
  "¿Cómo va el gasto contra el presupuesto por partida?",
  "¿Qué proyecto tiene el SLA más bajo?",
  "¿Qué checklists diarios faltaron?",
];
const MAX_PREGUNTA = 500;
const TURNOS_CONTEXTO = 6;

// Estilo propio en vez de fieldStyle de selectores-combinacion: ese módulo arrastraría el catálogo BI (con SQL) al bundle de esta página pública.
const estiloCampo: React.CSSProperties = {
  background: "var(--field-bg)",
  border: "1px solid var(--field-border)",
  color: "var(--field-text)",
  fontFamily: "var(--font-ui)",
  fontSize: "var(--text-base)",
  height: "var(--h-lg)",
  borderRadius: "var(--radius-md)",
  padding: "0 12px",
  minWidth: 0,
};
const textoSecundario: React.CSSProperties = { fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text)" };

export function AgenteReporte({ token }: { token: string }) {
  const id = useId();
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [pregunta, setPregunta] = useState("");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const conversacionRef = useRef<HTMLDivElement>(null);
  const campoRef = useRef<HTMLInputElement>(null);

  // Solo se desplaza la conversación (no la página) para que la última respuesta quede a la vista.
  useEffect(() => {
    const el = conversacionRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turnos, cargando]);

  async function preguntar(texto: string) {
    const limpia = texto.trim();
    if (!limpia || cargando) return;
    const historial = turnos.slice(-TURNOS_CONTEXTO).map(({ rol, texto }) => ({ rol, texto }));
    setTurnos((t) => [...t, { rol: "usuario", texto: limpia }]);
    setPregunta("");
    setError(null);
    setCargando(true);
    // Una sugerencia desaparece al usarse: el foco pasa al campo para no perderse.
    campoRef.current?.focus();
    try {
      const res = await fetch(`/api/reporte/${encodeURIComponent(token)}/agente`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pregunta: limpia, historial }),
      });
      const body = (await res.json().catch(() => null)) as { respuesta?: string; consultas?: string[]; error?: string } | null;
      const respuesta = body?.respuesta;
      if (!res.ok || !respuesta) throw new Error(body?.error ?? "No se pudo obtener una respuesta. Intenta de nuevo.");
      setTurnos((t) => [...t, { rol: "agente", texto: respuesta, consultas: body?.consultas }]);
    } catch (e) {
      // La pregunta sin respuesta regresa al campo para reintentar sin reescribirla.
      setTurnos((t) => t.slice(0, -1));
      setPregunta(limpia);
      setError(e instanceof TypeError ? "No se pudo conectar. Revisa tu conexión e intenta de nuevo." : (e as Error).message);
    } finally {
      setCargando(false);
    }
  }

  return (
    <section
      aria-labelledby={`${id}-titulo`}
      className="flex flex-col gap-3 rounded-xl p-4 sm:p-5"
      style={{ background: "var(--panel-bg)", border: "1px solid var(--field-border)", boxShadow: "var(--shadow-panel)" }}
    >
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-titulo`} className="flex items-center gap-2" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-lg)", fontWeight: "var(--fw-semibold)", color: "var(--sidebar-text-active)" }}>
          <Sparkles size={16} color="var(--color-primary)" aria-hidden />
          Pregúntale al reporte
        </h2>
        <p style={textoSecundario}>Responde con los datos de este reporte y de su alcance. Puede equivocarse: confirma las cifras importantes en el reporte.</p>
      </div>

      {(turnos.length > 0 || cargando) && (
        <div
          ref={conversacionRef}
          role="log"
          aria-live="polite"
          aria-busy={cargando}
          aria-label="Conversación con el asistente"
          className="flex flex-col gap-3 overflow-y-auto"
          style={{ maxHeight: "min(60vh, 480px)" }}
        >
          {turnos.map((t, i) =>
            t.rol === "usuario" ? (
              <p
                key={i}
                className="max-w-[85%] self-end rounded-lg px-3 py-2"
                style={{ background: "var(--sidebar-item-active)", color: "var(--sidebar-text-active)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
              >
                <span className="sr-only">Tu pregunta: </span>
                {t.texto}
              </p>
            ) : (
              <div key={i} className="max-w-[95%] self-start rounded-lg px-3 py-2" style={{ background: "var(--chip)" }}>
                <p style={{ color: "var(--field-text)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                  <span className="sr-only">Respuesta: </span>
                  {t.texto}
                </p>
                {t.consultas && t.consultas.length > 0 && (
                  <p className="mt-2" style={{ ...textoSecundario, fontSize: "var(--text-xs)" }}>
                    Fuentes: {t.consultas.join(" · ")}
                  </p>
                )}
              </div>
            ),
          )}
          {cargando && (
            <p className="flex items-center gap-2" style={textoSecundario}>
              <Loader2 size={14} className="animate-spin" aria-hidden />
              Consultando el reporte…
            </p>
          )}
        </div>
      )}

      {turnos.length === 0 && !cargando && (
        <ul className="flex flex-wrap gap-2" aria-label="Preguntas sugeridas">
          {SUGERENCIAS.map((s) => (
            <li key={s}>
              <button
                type="button"
                onClick={() => preguntar(s)}
                className="rounded-md px-3 py-1.5 text-left"
                style={{ background: "var(--chip)", border: "1px solid var(--field-border)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)" }}
              >
                {s}
              </button>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" style={{ ...textoSecundario, color: "var(--color-error)" }}>
          {error}
        </p>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          preguntar(pregunta);
        }}
        className="flex gap-2"
      >
        <label htmlFor={`${id}-pregunta`} className="sr-only">
          Tu pregunta sobre el reporte
        </label>
        <input
          ref={campoRef}
          id={`${id}-pregunta`}
          value={pregunta}
          onChange={(e) => setPregunta(e.target.value)}
          maxLength={MAX_PREGUNTA}
          autoComplete="off"
          placeholder="Ej. ¿Qué partida pasó de su presupuesto?"
          className="flex-1"
          style={estiloCampo}
        />
        <button
          type="submit"
          disabled={cargando || !pregunta.trim()}
          aria-label="Enviar pregunta"
          className="flex shrink-0 items-center gap-2 rounded-md px-4 font-semibold disabled:opacity-60"
          style={{ background: "var(--color-primary)", color: "#fff", height: "var(--h-lg)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)" }}
        >
          {cargando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <SendHorizontal size={16} aria-hidden />}
          <span className="hidden sm:inline">Preguntar</span>
        </button>
      </form>
    </section>
  );
}
