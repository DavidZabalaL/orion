// Reconstruye las fotos (ReporteGenerado) de los envíos pasados de cada reporte
// programado activo de Estatus de flota, desde el 15-sep-2026, para que la
// página /r/[token] tenga históricos. Se recalculan con las reglas vigentes
// (recalculado = true) y con la misma ventana de datos y config que el envío
// real (calcularEnvioEstatusFlota en src/lib/bi/motor-reportes.ts). Por defecto
// solo simula: lista lo que crearía y estima tiempo y tamaño con un cálculo de
// muestra. Con --aplicar escribe. Idempotente: no repite la foto de un reporte
// si ya tiene una con `hasta` en el mismo día (México). Secuencial a propósito,
// para no saturar el cómputo de Neon. Uso:
//   npx tsx prisma/scripts/reconstruir-reportes-generados.ts [--aplicar]
import "dotenv/config";
import { prisma } from "../../src/lib/prisma";
import { calcularEnvioEstatusFlota } from "../../src/lib/bi/motor-reportes";
import { enviosEntre, inicioDelDiaMx, ventanaEnvio } from "../../src/lib/bi/ventana-reporte";
import { crearReporteGenerado } from "../../src/lib/reportes/reporte-generado";
import { parseFechaLocalMx } from "../../src/lib/timezone";

const aplicar = process.argv.includes("--aplicar");
const DESDE = parseFechaLocalMx("2026-09-15")!;
const diaMx = (fecha: Date) => inicioDelDiaMx(fecha).getTime();
const fmt = (fecha: Date) => fecha.toLocaleString("es-MX", { timeZone: "America/Mexico_City", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const fmtDia = (fecha: Date) => fecha.toLocaleDateString("es-MX", { timeZone: "America/Mexico_City", day: "2-digit", month: "short" });

async function main() {
  const ahora = new Date();
  const programados = await prisma.reporteProgramado.findMany({ where: { activo: true, tipo: "estatus_flota" }, orderBy: { createdAt: "asc" } });
  const pendientes: { reporte: (typeof programados)[number]; envio: Date }[] = [];

  console.log(`${aplicar ? "APLICANDO" : "SIMULACIÓN (sin --aplicar no se escribe nada)"} — ${programados.length} reporte(s) programado(s) activo(s) de Estatus de flota, envíos del ${fmt(DESDE)} a hoy`);
  for (const reporte of programados) {
    const incluirHoy = (reporte.filtrosJson as { incluirHoy?: boolean } | null)?.incluirHoy === true;
    const fotos = await prisma.reporteGenerado.findMany({ where: { reporteProgramadoId: reporte.id }, select: { hasta: true } });
    const diasConFoto = new Set(fotos.map((f) => diaMx(f.hasta)));
    const envios = enviosEntre(reporte, DESDE, ahora);
    const faltan = envios.filter((envio) => !diasConFoto.has(diaMx(ventanaEnvio(envio, reporte.periodoDias, incluirHoy).hasta)));
    pendientes.push(...faltan.map((envio) => ({ reporte, envio })));
    console.log(`\n• ${reporte.nombre} (${reporte.id}) — ${reporte.frecuencia} a las ${reporte.hora} h, ${reporte.periodoDias} día(s) de datos${incluirHoy ? " con el día del envío" : ""}`);
    console.log(`  ${envios.length} envío(s) desde el 15-sep · ${envios.length - faltan.length} ya con foto · faltan ${faltan.length}${faltan.length > 0 ? `: ${faltan.map(fmtDia).join(", ")}` : ""}`);
  }

  if (pendientes.length === 0) {
    console.log("\nNada que reconstruir.");
    return;
  }

  if (!aplicar) {
    // Un cálculo de muestra (el envío más reciente) para estimar; no escribe nada.
    const muestra = pendientes[pendientes.length - 1];
    const inicio = Date.now();
    const { datos } = await calcularEnvioEstatusFlota(muestra.reporte, muestra.envio);
    const segundos = (Date.now() - inicio) / 1000;
    const kb = JSON.stringify(datos).length / 1024;
    console.log(`\nCrearía ${pendientes.length} foto(s). Muestra: ${segundos.toFixed(1)} s y ${kb.toFixed(0)} KB por foto → ~${Math.ceil((segundos * pendientes.length) / 60)} min y ~${((kb * pendientes.length) / 1024).toFixed(1)} MB en total.`);
    console.log("Para escribirlas: npx tsx prisma/scripts/reconstruir-reportes-generados.ts --aplicar");
    return;
  }

  let creadas = 0;
  const fallidas: string[] = [];
  for (const [i, { reporte, envio }] of pendientes.entries()) {
    const etiqueta = `[${i + 1}/${pendientes.length}] ${reporte.nombre} · envío del ${fmt(envio)}`;
    try {
      const { datos, config } = await calcularEnvioEstatusFlota(reporte, envio);
      await crearReporteGenerado({ datos, config, reporteProgramadoId: reporte.id, creadoPorId: null, recalculado: true });
      creadas++;
      console.log(`  ${etiqueta} ✓`);
    } catch (e) {
      fallidas.push(`${etiqueta}: ${e instanceof Error ? e.message : String(e)}`);
      console.log(`  ${etiqueta} ✗`);
    }
  }
  console.log(`\nCreadas ${creadas} de ${pendientes.length}.`);
  if (fallidas.length > 0) {
    console.log(`Fallaron ${fallidas.length}; vuelve a correr el script para reintentarlas (no repite las creadas):\n  ${fallidas.join("\n  ")}`);
    process.exitCode = 1;
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
