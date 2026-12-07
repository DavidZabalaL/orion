// Núcleo compartido de ejecución de un ReporteProgramado: resuelve filas,
// genera el archivo (PDF/Excel) y envía el correo. Lo usan tanto el cron de
// Vercel (src/app/api/cron/reportes-programados/route.ts) como el botón
// "Ejecutar ahora" del generador — una sola implementación, sin duplicar
// lógica entre el disparo automático y el manual.
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { proyectosPermitidosParaModuloDeUsuario } from "@/lib/proyectos-usuario";
import { resolverFilasReporte } from "@/lib/bi/ejecutar-reporte";
import { generarExcelReporte } from "@/lib/bi/excel-export";
import { generarPdfReporte } from "@/lib/bi/pdf/reporte-tabla-pdf";
import { enviarReporteBI, enviarReporteEstatusFlotaHtml } from "@/lib/email";
import { registrarAccesoReporteBI } from "@/lib/bi/auditoria";
import { calcularEstatusFlotaReporte } from "@/lib/reportes/estatus-flota";
import { generarEstatusFlotaHtml } from "@/lib/reportes/estatus-flota-html";
import { calcularVistasDashboardReporte, adjuntosGraficas } from "@/lib/reportes/vista-dashboard-reporte";
import type { CampoExtraSeleccionado } from "@/lib/reportes/campos-extra-tipos";
import { seccionesVisibles } from "@/lib/reportes/estatus-flota-secciones";
import { inicioDeHoyMx } from "@/lib/timezone";
import { obtenerDataset, obtenerCampo, type FiltroGuardable } from "@/lib/bi/metadata";
import { ejecutarTablaFilas } from "@/lib/bi/motor-consultas";

const TIPO_ESTATUS_FLOTA = "estatus_flota";
const TIPO_BI_TABLA = "bi_tabla";
const DIA_MS = 24 * 60 * 60 * 1000;

export type ResultadoEjecucionReporte = { ok: boolean; estatus: "ok" | "error" | "sin_destinatarios"; error?: string };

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

    if (reporte.tipo === TIPO_ESTATUS_FLOTA) {
      // Reporte de estatus de flota (ver src/lib/reportes/estatus-flota.ts):
      // el "general" es siempre la flota completa sin restricción (no hay
      // sesión en el cron, así que no se deriva de los permisos de
      // creadoPorId); la selección de proyectos la elige quien configuró el
      // envío en el Dashboard (filtrosJson). Cubre periodoDias completos
      // ANTERIORES a hoy (configurable en el modal, ej. últimos 7/30/90 días)
      // — el envío automático es "lo que pasó en el periodo ya cerrado", no
      // un parcial de hoy que aún puede cambiar; el selector manual de
      // fechas (calcularReporteConAlcance, sí incluye el día seleccionado
      // completo) es un caso distinto y no cambia. Va en el cuerpo del
      // correo (HTML), sin PDF adjunto — ver src/lib/reportes/estatus-flota-html.ts.
      const filtros = reporte.filtrosJson as {
        proyectoIds?: string[] | null;
        camposExtra?: CampoExtraSeleccionado[];
        ordenSecciones?: unknown;
        seccionesOcultas?: unknown;
        incluirGeneral?: boolean;
        incluirHoy?: boolean;
        vistaDashboardId?: string | null;
        vistaDashboardIds?: string[] | null;
      } | null;
      const permitidosCreador = await proyectosPermitidosParaModuloDeUsuario(reporte.creadoPorId, "M");
      const elegidos = filtros?.proyectoIds ?? [];
      proyectoIds = permitidosCreador === null ? elegidos : elegidos.filter((id) => permitidosCreador.includes(id));
      // incluirHoy: los mismos N días, pero el último es hoy hasta el momento del envío (datos de hoy parciales).
      const incluirHoy = filtros?.incluirHoy === true;
      const hasta = incluirHoy ? new Date() : new Date(inicioDeHoyMx().getTime() - 1); // sin incluirHoy: 23:59:59.999 MX de ayer
      const desde = incluirHoy
        ? new Date(inicioDeHoyMx().getTime() - (reporte.periodoDias - 1) * DIA_MS)
        : new Date(hasta.getTime() - reporte.periodoDias * DIA_MS + 1);
      const datos = await calcularEstatusFlotaReporte({
        proyectoIdsPermitidos: permitidosCreador,
        proyectoIdsSeleccionados: proyectoIds,
        desde,
        hasta,
        camposExtraSeleccionados: filtros?.camposExtra ?? [],
      });
      // Sin indicadoresDashboard: no hay sesión de navegador en el cron. Las
      // vistas de dashboard elegidas sí se recalculan aquí, con el alcance de
      // proyectos de quien configuró el envío (igual que un reporte bi_tabla).
      const vistaDashboardIds = Array.isArray(filtros?.vistaDashboardIds)
        ? (filtros.vistaDashboardIds as string[])
        : filtros?.vistaDashboardId
        ? [filtros.vistaDashboardId]
        : [];
      const vistasDashboard = vistaDashboardIds.length > 0
        ? await calcularVistasDashboardReporte(vistaDashboardIds, permitidosCreador)
        : [];
      const html = generarEstatusFlotaHtml(datos, undefined, seccionesVisibles(filtros?.ordenSecciones, filtros?.seccionesOcultas), filtros?.incluirGeneral ?? true, vistasDashboard);
      totalRegistros = datos.general.totalUnidades;
      const corte = hasta.toLocaleString("es-MX", { timeZone: "America/Mexico_City", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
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
      await registrarEjecucion(reporteId, "error", envio.error ?? "No se pudo enviar el correo.", destinatarios.length);
      return { ok: false, estatus: "error", error: envio.error };
    }

    await registrarEjecucion(reporteId, "ok", `${totalRegistros} registro(s) enviados a ${destinatarios.length} destinatario(s).`, destinatarios.length);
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
