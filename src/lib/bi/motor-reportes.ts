// Núcleo compartido de ejecución de un ReporteProgramado: resuelve filas,
// genera el archivo (PDF/Excel) y envía el correo. Lo usan tanto el cron de
// Vercel (src/app/api/cron/reportes-programados/route.ts) como el botón
// "Ejecutar ahora" del generador — una sola implementación, sin duplicar
// lógica entre el disparo automático y el manual.
import { Prisma, type ReporteProgramado } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { proyectosPermitidosParaModuloDeUsuario } from "@/lib/proyectos-usuario";
import { resolverFilasReporte } from "@/lib/bi/ejecutar-reporte";
import { generarExcelReporte } from "@/lib/bi/excel-export";
import { generarPdfReporte } from "@/lib/bi/pdf/reporte-tabla-pdf";
import { enviarReporteBI, enviarReporteEstatusFlotaHtml } from "@/lib/email";
import { registrarAccesoReporteBI } from "@/lib/bi/auditoria";
import { calcularEstatusFlotaReporte } from "@/lib/reportes/estatus-flota";
import { generarEstatusFlotaHtml, ligaReporteEnLinea } from "@/lib/reportes/estatus-flota-html";
import { crearReporteGenerado, obtenerTendenciaReporte, type ConfigReporteGenerado, type TendenciaReporte } from "@/lib/reportes/reporte-generado";
import { calcularVistasDashboardReporte, adjuntosGraficas } from "@/lib/reportes/vista-dashboard-reporte";
import type { CampoExtraSeleccionado } from "@/lib/reportes/campos-extra-tipos";
import { sanearOrdenSecciones, sanearSeccionesOcultas, seccionesVisibles } from "@/lib/reportes/estatus-flota-secciones";
import { ventanaEnvio } from "@/lib/bi/ventana-reporte";
import { obtenerDataset, obtenerCampo, type FiltroGuardable } from "@/lib/bi/metadata";
import { ejecutarTablaFilas } from "@/lib/bi/motor-consultas";

const TIPO_ESTATUS_FLOTA = "estatus_flota";
const TIPO_BI_TABLA = "bi_tabla";

export type ResultadoEjecucionReporte = { ok: boolean; estatus: "ok" | "error" | "sin_destinatarios"; error?: string };

type FiltrosEstatusFlota = {
  proyectoIds?: string[] | null;
  camposExtra?: CampoExtraSeleccionado[];
  ordenSecciones?: unknown;
  seccionesOcultas?: unknown;
  incluirGeneral?: boolean;
  incluirHoy?: boolean;
  soloCorreo?: boolean;
  vistaDashboardId?: string | null;
  vistaDashboardIds?: string[] | null;
} | null;

/**
 * Reporte de Estatus de flota de un envío hecho en `envio`, más la config de
 * su foto (/r/[token]). Lo usan el envío real y la reconstrucción de
 * históricos (prisma/scripts/reconstruir-reportes-generados.ts), así una foto
 * reconstruida cubre lo mismo que el correo. Sin sesión en el cron, el
 * "general" es el alcance de quien configuró el envío; la selección de
 * proyectos es la que guardó en el Dashboard (filtrosJson), acotada a ese alcance.
 */
export async function calcularEnvioEstatusFlota(reporte: Pick<ReporteProgramado, "nombre" | "creadoPorId" | "periodoDias" | "filtrosJson">, envio: Date) {
  const filtros = reporte.filtrosJson as FiltrosEstatusFlota;
  const permitidosCreador = await proyectosPermitidosParaModuloDeUsuario(reporte.creadoPorId, "M");
  const elegidos = filtros?.proyectoIds ?? [];
  const proyectoIds = permitidosCreador === null ? elegidos : elegidos.filter((id) => permitidosCreador.includes(id));
  const { desde, hasta } = ventanaEnvio(envio, reporte.periodoDias, filtros?.incluirHoy === true);
  const datos = await calcularEstatusFlotaReporte({
    proyectoIdsPermitidos: permitidosCreador,
    proyectoIdsSeleccionados: proyectoIds,
    desde,
    hasta,
    camposExtraSeleccionados: filtros?.camposExtra ?? [],
  });
  const incluirGeneral = filtros?.incluirGeneral ?? true;
  const config: ConfigReporteGenerado = {
    nombre: reporte.nombre,
    ordenSecciones: sanearOrdenSecciones(filtros?.ordenSecciones),
    seccionesOcultas: sanearSeccionesOcultas(filtros?.seccionesOcultas),
    incluirGeneral,
    // El agente de IA no ve más que el reporte: sin bloque general, solo los proyectos desglosados.
    alcanceProyectoIds: incluirGeneral ? permitidosCreador : proyectoIds,
  };
  return { datos, config, filtros, permitidosCreador, proyectoIds };
}

export async function ejecutarReporteProgramado(reporteId: string): Promise<ResultadoEjecucionReporte> {
  const reporte = await prisma.reporteProgramado.findUnique({ where: { id: reporteId } });
  if (!reporte) return { ok: false, estatus: "error", error: "Reporte no encontrado." };

  const destinatarios = (Array.isArray(reporte.destinatarios) ? (reporte.destinatarios as unknown[]) : []).filter((d): d is string => typeof d === "string");
  if (destinatarios.length === 0) {
    await registrarEjecucion(reporteId, "sin_destinatarios", "El reporte no tiene destinatarios configurados.", 0);
    return { ok: false, estatus: "sin_destinatarios", error: "Sin destinatarios." };
  }

  try {
    let proyectoIds: string[] | null;
    let totalRegistros: number;
    let envio: { enviado: boolean; error?: string };
    let avisoFoto = "";

    if (reporte.tipo === TIPO_ESTATUS_FLOTA) {
      // Reporte de estatus de flota (ver src/lib/reportes/estatus-flota.ts):
      // cubre periodoDias completos ANTERIORES a hoy, o hasta el momento del
      // envío con incluirHoy (ver src/lib/bi/ventana-reporte.ts). El correo
      // es corto (resumen, tabla por proyecto y liga a la foto en /r/[token]),
      // sin PDF adjunto — ver src/lib/reportes/estatus-flota-html.ts.
      const { datos, config, filtros, permitidosCreador, proyectoIds: seleccion } = await calcularEnvioEstatusFlota(reporte, new Date());
      proyectoIds = seleccion;
      const incluirHoy = filtros?.incluirHoy === true;
      // Si la foto no se guarda, el correo sale igual (sin liga, con aviso) y el error queda en la ejecución.
      let liga: string | null = null;
      // Rangos de los últimos cortes para el resumen de dirección; sin ellos el correo sale igual.
      let tendencia: TendenciaReporte = {};
      // «Solo correo»: sin foto en la página de reportes ni liga.
      if (filtros?.soloCorreo !== true) try {
        // Un reintento del mismo envío reutiliza la foto de ese corte en vez de duplicarla en los históricos.
        const previa = await prisma.reporteGenerado.findFirst({ where: { reporteProgramadoId: reporte.id, hasta: datos.hasta }, select: { token: true } });
        const { token } = previa ?? (await crearReporteGenerado({ datos, config, reporteProgramadoId: reporte.id, creadoPorId: null }));
        liga = ligaReporteEnLinea(token);
        tendencia = await obtenerTendenciaReporte({ reporteProgramadoId: reporte.id, hasta: datos.hasta }).catch(() => ({}));
      } catch (e) {
        avisoFoto = ` Sin liga al reporte en línea: no se guardó la foto (${e instanceof Error ? e.message : String(e)}).`;
      }
      // Las vistas de dashboard elegidas se recalculan aquí, con el alcance de
      // proyectos de quien configuró el envío (igual que un reporte bi_tabla).
      const vistaDashboardIds = Array.isArray(filtros?.vistaDashboardIds)
        ? (filtros.vistaDashboardIds as string[])
        : filtros?.vistaDashboardId
        ? [filtros.vistaDashboardId]
        : [];
      const vistasDashboard = vistaDashboardIds.length > 0
        ? await calcularVistasDashboardReporte(vistaDashboardIds, permitidosCreador)
        : [];
      const html = generarEstatusFlotaHtml(datos, liga, seccionesVisibles(config.ordenSecciones, config.seccionesOcultas), config.incluirGeneral, vistasDashboard, tendencia, filtros?.soloCorreo === true);
      totalRegistros = datos.general.totalUnidades;
      const corte = datos.hasta.toLocaleString("es-MX", { timeZone: "America/Mexico_City", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
      envio = await enviarReporteEstatusFlotaHtml({
        destinatarios,
        html,
        imagenesInline: adjuntosGraficas(vistasDashboard),
        asunto: incluirHoy ? `Reporte programado — Estatus de flota (corte al ${corte}, día en curso)` : undefined,
      });
    } else if (reporte.tipo === TIPO_BI_TABLA) {
      // Reporte genérico "selector libre de BI" (Panel de Reportes): el
      // alcance de proyecto es el del DUEÑO del reporte (no hay sesión en el
      // cron), intersectado con los proyectos que eligió al configurarlo.
      const campos = reporte.camposJson as { datasetId?: string; columnas?: string[] } | null;
      const filtrosConfig = reporte.filtrosJson as { filtros?: FiltroGuardable[]; proyectoIds?: string[] } | null;
      const dataset = campos?.datasetId ? obtenerDataset(campos.datasetId) : undefined;
      if (!dataset) throw new Error("Dataset del reporte ya no existe.");

      const columnas = (campos?.columnas ?? []).map((id) => obtenerCampo(dataset, id)).filter((c) => c !== undefined);
      if (columnas.length === 0) throw new Error("El reporte no tiene columnas válidas.");

      const permitidos = await proyectosPermitidosParaModuloDeUsuario(reporte.creadoPorId, "M");
      const elegidos = filtrosConfig?.proyectoIds ?? [];
      const efectivos = elegidos.length > 0 ? (permitidos === null ? elegidos : elegidos.filter((id) => permitidos.includes(id))) : permitidos;
      proyectoIds = efectivos;
      const alcance =
        efectivos === null
          ? Prisma.empty
          : efectivos.length === 0
          ? Prisma.sql`FALSE`
          : Prisma.sql`${Prisma.raw(dataset.proyectoScopeExpr)} IN (${Prisma.join(efectivos)})`;

      const resultado = await ejecutarTablaFilas(dataset, columnas, filtrosConfig?.filtros, alcance, efectivos === null ? "ALL" : [...efectivos].sort().join(","), JSON.stringify(filtrosConfig?.filtros ?? []));
      const columnasReporte = resultado.columnas.map((c) => ({ key: c.id, label: c.label }));
      const filas = resultado.filas.map((fila) => Object.fromEntries(Object.entries(fila).map(([k, v]) => [k, v ?? ""])));

      const esPdf = reporte.formato === "PDF";
      const buffer = esPdf ? await generarPdfReporte(reporte.nombre, columnasReporte, filas) : generarExcelReporte(reporte.nombre, columnasReporte, filas);
      const nombreArchivo = `${reporte.nombre.replace(/[^a-z0-9-_]+/gi, "_")}.${esPdf ? "pdf" : "xlsx"}`;
      const mime = esPdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      totalRegistros = filas.length;
      envio = await enviarReporteBI({ destinatarios, nombreReporte: reporte.nombre, buffer, nombreArchivo, mime });
    } else {
      proyectoIds = await proyectosPermitidosParaModuloDeUsuario(reporte.creadoPorId, "J");
      const campos = Array.isArray(reporte.camposJson) ? (reporte.camposJson as unknown[]).filter((c): c is string => typeof c === "string") : [];
      const { columnas, filas } = await resolverFilasReporte(reporte.tipo, campos, proyectoIds);

      const esPdf = reporte.formato === "PDF";
      const buffer = esPdf ? await generarPdfReporte(reporte.nombre, columnas, filas) : generarExcelReporte(reporte.nombre, columnas, filas);
      const nombreArchivo = `${reporte.nombre.replace(/[^a-z0-9-_]+/gi, "_")}.${esPdf ? "pdf" : "xlsx"}`;
      const mime = esPdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      totalRegistros = filas.length;
      envio = await enviarReporteBI({ destinatarios, nombreReporte: reporte.nombre, buffer, nombreArchivo, mime });
    }

    if (!envio.enviado) {
      await registrarEjecucion(reporteId, "error", (envio.error ?? "No se pudo enviar el correo.") + avisoFoto, destinatarios.length);
      return { ok: false, estatus: "error", error: envio.error };
    }

    // El correo sí salió: sin foto se anota el aviso, pero no cuenta como envío fallido.
    await registrarEjecucion(reporteId, "ok", `${totalRegistros} registro(s) enviados a ${destinatarios.length} destinatario(s).${avisoFoto}`, destinatarios.length);
    await registrarAccesoReporteBI({
      userId: reporte.creadoPorId,
      tipoRecurso: "reporte_programado",
      accion: "recibio_correo",
      recursoId: reporteId,
      proyectoIds: proyectoIds ?? [],
      detalle: { destinatarios, filas: totalRegistros },
    });
    return { ok: true, estatus: "ok" };
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : "Error desconocido al generar el reporte.";
    await registrarEjecucion(reporteId, "error", mensaje, destinatarios.length);
    return { ok: false, estatus: "error", error: mensaje };
  }
}

async function registrarEjecucion(reporteId: string, estatus: "ok" | "error" | "sin_destinatarios", detalle: string, destinatariosCount: number): Promise<void> {
  await prisma.$transaction([
    prisma.ejecucionReporteProgramado.create({ data: { reporteId, estatus, detalle, destinatariosCount } }),
    prisma.reporteProgramado.update({
      where: { id: reporteId },
      data: { ultimaEjecucionEn: new Date(), ultimoEstatus: estatus, ultimoErrorDetalle: estatus === "ok" ? null : detalle },
    }),
  ]);
}
