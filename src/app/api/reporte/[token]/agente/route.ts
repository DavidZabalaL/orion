// Agente de IA de la liga pública del reporte (/r/[token]). Sin sesión (ver
// src/proxy.ts): el token es la única credencial, así que el agente solo ve el
// alcance de esa foto, nunca datos personales (src/lib/ai/agente-reporte-datos.ts),
// y la cuota de Gemini se cobra por foto.
import { NextResponse } from "next/server";
import { obtenerReportePorToken } from "@/lib/reportes/reporte-generado";
import { consumirCuotaClave } from "@/lib/limite-intentos";
import { geminiDisponible } from "@/lib/ai/gemini-client";
import { validarEntradaAgente } from "@/lib/ai/agente-reporte-datos";
import { responderPreguntaReporte } from "@/lib/ai/agente-reporte";

export const dynamic = "force-dynamic";
// Hasta 4 vueltas con Gemini más las consultas BI de cada una.
export const maxDuration = 60;

const MINUTO_MS = 60_000;
const LIMITES = [
  { max: 10, ventanaMs: MINUTO_MS },
  { max: 60, ventanaMs: 24 * 60 * MINUTO_MS },
];
// Pregunta de 500 caracteres + 6 turnos de historial caben de sobra.
const MAX_CUERPO = 20_000;

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }): Promise<NextResponse> {
  const { token } = await params;
  const reporte = await obtenerReportePorToken(token);
  if (!reporte) return NextResponse.json({ error: "Reporte no encontrado." }, { status: 404 });

  const texto = await request.text();
  if (texto.length > MAX_CUERPO) return NextResponse.json({ error: "La solicitud es demasiado grande." }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(texto);
  } catch {
    return NextResponse.json({ error: "Cuerpo de solicitud inválido." }, { status: 400 });
  }
  const entrada = validarEntradaAgente(body);
  if (!entrada.ok) return NextResponse.json({ error: entrada.error }, { status: 400 });

  if (!geminiDisponible()) return NextResponse.json({ error: "El asistente no está disponible en este momento." }, { status: 503 });

  const limite = await consumirCuotaClave("agente_reporte", reporte.id, LIMITES);
  if (limite) {
    const porMinuto = limite.ventanaMs === MINUTO_MS;
    return NextResponse.json(
      { error: `Se alcanzó el límite de ${limite.max} preguntas por ${porMinuto ? "minuto" : "día"} para este reporte. ${porMinuto ? "Espera un minuto e intenta de nuevo." : "Intenta de nuevo mañana."}` },
      { status: 429 },
    );
  }

  try {
    const { respuesta, consultas } = await responderPreguntaReporte(reporte, entrada.pregunta, entrada.historial);
    return NextResponse.json(consultas.length > 0 ? { respuesta, consultas } : { respuesta });
  } catch (error) {
    console.error("Error en /api/reporte/[token]/agente", error);
    return NextResponse.json({ error: "El asistente no pudo responder en este momento. Intenta de nuevo en unos minutos." }, { status: 502 });
  }
}
