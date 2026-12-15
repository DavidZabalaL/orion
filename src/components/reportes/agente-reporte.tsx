"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2, RotateCcw, SendHorizontal, Sparkles, X } from "lucide-react";

/**
 * Chat con el agente de IA (Gemini) sobre el reporte de la liga pública
 * /r/[token]: el panel de la derecha del tablero (en pantallas angostas, a
 * pantalla completa). La ruta de API valida el token y limita las consultas al
 * alcance del reporte. La conversación vive solo en memoria (no se guarda):
 * cada pregunta manda los últimos turnos como contexto. Los estilos (rl-*)
 * viven en tablero-reporte.tsx.
 */

type Turno = { rol: "usuario" | "agente"; texto: string; consultas?: string[] };

const MAX_PREGUNTA = 500;
const TURNOS_CONTEXTO = 6;

/** Sugerencias según el bloque a la vista: en un proyecto, preguntan por ese proyecto. */
const sugerencias = (bloque: string | null) =>
  bloque === null
    ? ["¿Qué unidades no están disponibles y por qué?", "¿Cómo va el gasto contra el presupuesto por partida?", "¿Qué proyecto tiene el SLA más bajo?", "¿Qué checklists diarios faltaron?"]
    : [`¿Qué unidades de ${bloque} no están disponibles y por qué?`, `¿Cómo va el gasto de ${bloque} contra su presupuesto?`, `¿Qué OC de ${bloque} siguen sin pagar?`, `¿Qué checklists diarios faltaron en ${bloque}?`];

export function AgenteReporte({ token, bloque, abierto, onCerrar }: { token: string; bloque: string | null; abierto: boolean; onCerrar: () => void }) {
  const id = useId();
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [pregunta, setPregunta] = useState("");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const conversacionRef = useRef<HTMLDivElement>(null);
  const campoRef = useRef<HTMLTextAreaElement>(null);

  // Solo se desplaza la conversación (no la página) para que la última respuesta quede a la vista.
  useEffect(() => {
    const el = conversacionRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turnos, cargando]);

  // En pantallas angostas el panel se abre con «Preguntar»: el foco va directo al campo.
  useEffect(() => {
    if (abierto) campoRef.current?.focus();
  }, [abierto]);

  // El campo crece con el texto hasta 150 px; después se desplaza.
  useEffect(() => {
    const el = campoRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [pregunta]);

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

  function nuevaConversacion() {
    setTurnos([]);
    setError(null);
    setPregunta("");
    campoRef.current?.focus();
  }

  return (
    <aside className="rl-chat" data-abierto={abierto || undefined} aria-labelledby={`${id}-titulo`}>
      <header className="rl-chat-hd">
        <h2 id={`${id}-titulo`}>
          <Sparkles size={16} color="var(--color-primary)" aria-hidden />
          Pregúntale a Orión
        </h2>
        {turnos.length > 0 && (
          <button type="button" className="rl-btn rl-btn-sm" onClick={nuevaConversacion} disabled={cargando}>
            <RotateCcw size={12} aria-hidden />
            Nueva conversación
          </button>
        )}
        <button type="button" className="rl-ico rl-cerrar" onClick={onCerrar} aria-label="Cerrar el chat">
          <X size={16} aria-hidden />
        </button>
      </header>

      <div ref={conversacionRef} className="rl-chat-cuerpo">
        {turnos.length === 0 && !cargando && (
          <div className="rl-chat-vacio">
            <p>Responde con los datos de este reporte y de su alcance{bloque ? `. Estás viendo ${bloque}.` : "."}</p>
            <ul className="rl-chips" aria-label="Preguntas sugeridas">
              {sugerencias(bloque).map((s) => (
                <li key={s}>
                  <button type="button" onClick={() => preguntar(s)}>
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div role="log" aria-live="polite" aria-busy={cargando} aria-label="Conversación con el asistente" className="rl-chat-log">
          {turnos.map((t, i) =>
            t.rol === "usuario" ? (
              <p key={i} className="rl-msg-u">
                <span className="sr-only">Tu pregunta: </span>
                {t.texto}
              </p>
            ) : (
              <div key={i} className="rl-msg-a">
                <p>
                  <span className="sr-only">Respuesta: </span>
                  {t.texto}
                </p>
                {t.consultas && t.consultas.length > 0 && <p className="rl-msg-f">Fuentes: {t.consultas.join(" · ")}</p>}
              </div>
            ),
          )}
          {cargando && (
            <p className="rl-pensando">
              <Loader2 size={14} className="animate-spin" aria-hidden />
              Consultando el reporte…
            </p>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="rl-chat-error">
          {error}
        </p>
      )}

      <form
        className="rl-chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          preguntar(pregunta);
        }}
      >
        <label htmlFor={`${id}-pregunta`} className="sr-only">
          Tu pregunta sobre el reporte
        </label>
        <textarea
          ref={campoRef}
          id={`${id}-pregunta`}
          rows={1}
          value={pregunta}
          onChange={(e) => setPregunta(e.target.value)}
          onKeyDown={(e) => {
            // Enter envía; Mayús + Enter hace un salto de línea (y nada se envía a media composición de un acento).
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              preguntar(pregunta);
            }
          }}
          maxLength={MAX_PREGUNTA}
          placeholder="Ej. ¿Qué partida pasó de su presupuesto?"
        />
        <button type="submit" className="rl-enviar" disabled={cargando || !pregunta.trim()} aria-label="Enviar pregunta">
          {cargando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <SendHorizontal size={16} aria-hidden />}
        </button>
      </form>
      <p className="rl-chat-nota">Puede equivocarse: confirma las cifras importantes en el reporte. Enter envía; Mayús + Enter, salto de línea.</p>
    </aside>
  );
}
