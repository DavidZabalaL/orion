"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { esRolGlobal, tienePermisoModulo } from "@/lib/permisos";
import { consumirCuotaUsuario } from "@/lib/limite-intentos";
import { logActivity } from "@/lib/activity";
import { proyectosPermitidosParaModulo } from "@/lib/proyectos-usuario";
import { calcularEstatusFlotaReporte, type EstatusFlotaReporte } from "@/lib/reportes/estatus-flota";
import { generarEstatusFlotaHtml, ligaReporteEnLinea } from "@/lib/reportes/estatus-flota-html";
import { crearReporteGenerado, nuevoTokenReporte, obtenerTendenciaReporte, type ConfigReporteGenerado, type TendenciaReporte } from "@/lib/reportes/reporte-generado";
import { calcularVistasDashboardReporte, adjuntosGraficas } from "@/lib/reportes/vista-dashboard-reporte";
import { sanearOrdenSecciones, sanearSeccionesOcultas, seccionesVisibles, type SeccionReporteId } from "@/lib/reportes/estatus-flota-secciones";
import type { CampoExtraSeleccionado } from "@/lib/reportes/campos-extra-tipos";
import { enviarReporteEstatusFlotaHtml } from "@/lib/email";
import { LABEL_MOTIVO } from "@/lib/reportes/estatus-flota-labels";
import { TIPO_VEHICULO_LABEL } from "@/lib/estatus";
import { parseFechaLocalMx, finDelDiaMx } from "@/lib/timezone";
import type { MotivoIndisponibilidad, FrecuenciaReporte } from "@/generated/prisma/enums";
import {
  obtenerDataset,
  obtenerCampo,
  agregacionesDisponibles,
  campoValidoParaEje,
  REQUISITOS_TIPO_GRAFICA,
  type WidgetDashboardBI,
  type FiltroGuardable,
  type TipoAgregacion,
  type TipoGrafica,
  type TipoOrden,
  type LayoutWidget,
  type DatasetMeta,
} from "@/lib/bi/metadata";
import { validarColumnasTabla } from "@/lib/bi/motor-consultas";
import { validarReglasColor } from "@/lib/bi/reglas-color";

export type ResultadoVistaDashboard = { ok: boolean; error?: string; id?: string };

const TIPOS_GRAFICA_VALIDOS: TipoGrafica[] = ["barras", "lineas", "pie", "contador", "puntos", "divergente", "histograma", "dispersion", "calendario", "caja", "piramide", "mapa", "avance"];
const ORDENES_VALIDOS: TipoOrden[] = ["dimension", "valor_desc", "valor_asc"];
const ORIENTACIONES_VALIDAS = ["vertical", "horizontal"] as const;
const COLORIMETRIAS_VALIDAS = ["positivo", "negativo"] as const;
const VISTAS_PREFERIDAS_VALIDAS = ["grafica", "tabla"] as const;
const MAX_FILTROS = 20;
const MAX_VALORES_POR_FILTRO = 100;

function validarFiltros(filtros: unknown, ds: DatasetMeta): FiltroGuardable[] | undefined | null {
  if (filtros === undefined) return undefined;
  if (!Array.isArray(filtros) || filtros.length > MAX_FILTROS) return null;
  const limpios: FiltroGuardable[] = [];
  for (const f of filtros) {
    if (!f || typeof f !== "object") return null;
    const { campoId, valores } = f as Record<string, unknown>;
    if (typeof campoId !== "string" || !obtenerCampo(ds, campoId)) return null;
    if (!Array.isArray(valores) || valores.length > MAX_VALORES_POR_FILTRO || !valores.every((v) => typeof v === "string")) return null;
    limpios.push({ campoId, valores: valores.map((v: string) => v.slice(0, 200)) });
  }
  return limpios;
}

function validarProyectoIds(proyectoIds: unknown): string[] | undefined | null {
  if (proyectoIds === undefined) return undefined;
  if (!Array.isArray(proyectoIds) || !proyectoIds.every((id) => typeof id === "string")) return null;
  return proyectoIds;
}

function validarLayout(layout: unknown): LayoutWidget | null {
  if (!layout || typeof layout !== "object") return null;
  const { x, y, w, h } = layout as Record<string, unknown>;
  if (![x, y, w, h].every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)) return null;
  return { x: x as number, y: y as number, w: w as number, h: h as number };
}

function validarWidgets(widgets: unknown): WidgetDashboardBI[] | null {
  if (!Array.isArray(widgets)) return null;
  const limpios: WidgetDashboardBI[] = [];
  for (const w of widgets) {
    if (!w || typeof w !== "object") return null;
    const { id, label, dataset, ejeX, ejeY, agregacion, tipoGrafica, layout, ejeSplit, ejeMeta, orden, limite, orientacion, colorimetria, vistaPreferida, filtros, proyectoIds, emiteFiltro, escuchaFiltro, tipoWidget, columnas, reglasColor } = w as Record<string, unknown>;
    if (typeof id !== "string" || typeof label !== "string") return null;
    if (typeof dataset !== "string") return null;

    const ds = obtenerDataset(dataset);
    if (!ds) return null;

    // "tabla_filas": tabla de registros con columnas libres, sin ejeX/ejeY/
    // tipoGrafica/agregacion — se valida y se construye por separado, con
    // valores de relleno para esos campos (el tipo WidgetDashboardBI los
    // sigue requiriendo, pero no se usan en este modo).
    if (tipoWidget === "tabla_filas") {
      const camposTabla = validarColumnasTabla(ds, columnas);
      if (!camposTabla) return null;

      const filtrosLimpiosTabla = validarFiltros(filtros, ds);
      if (filtrosLimpiosTabla === null) return null;

      const proyectoIdsLimpiosTabla = validarProyectoIds(proyectoIds);
      if (proyectoIdsLimpiosTabla === null) return null;

      const reglasColorLimpiasTabla = validarReglasColor(reglasColor);
      if (reglasColorLimpiasTabla === null) return null;

      const layoutValidoTabla = validarLayout(layout);
      if (!layoutValidoTabla) return null;

      limpios.push({
        id,
        label: label.slice(0, 120),
        dataset,
        tipoWidget: "tabla_filas",
        columnas: camposTabla.map((c) => c.id),
        // Relleno: este widget no usa estos 4 campos (ver tipoWidget arriba).
        ejeX: camposTabla[0].id,
        ejeY: camposTabla[0].id,
        agregacion: "conteo",
        tipoGrafica: "barras",
        filtros: filtrosLimpiosTabla,
        proyectoIds: proyectoIdsLimpiosTabla,
        reglasColor: reglasColorLimpiasTabla,
        layout: layoutValidoTabla,
      });
      continue;
    }

    if (typeof ejeX !== "string" || typeof ejeY !== "string") return null;
    if (!TIPOS_GRAFICA_VALIDOS.includes(tipoGrafica as TipoGrafica)) return null;
    if (agregacion !== "conteo" && agregacion !== "suma" && agregacion !== "promedio") return null;
    const requisitos = REQUISITOS_TIPO_GRAFICA[tipoGrafica as TipoGrafica];
    const campoX = obtenerCampo(ds, ejeX);
    if (!campoX || !campoValidoParaEje(campoX, requisitos.ejeX)) return null;

    if (requisitos.ejeY !== "ninguno") {
      const campoY = obtenerCampo(ds, ejeY);
      if (!campoY || !campoValidoParaEje(campoY, requisitos.ejeY)) return null;
      if (tipoGrafica !== "dispersion" && tipoGrafica !== "caja" && tipoGrafica !== "avance" && !agregacionesDisponibles(campoY).includes(agregacion as TipoAgregacion)) return null;
    }

    let ejeSplitLimpio: string | undefined;
    if (requisitos.ejeSplit) {
      if (requisitos.ejeSplit.obligatorio) {
        if (typeof ejeSplit !== "string" || !obtenerCampo(ds, ejeSplit)) return null;
        ejeSplitLimpio = ejeSplit;
      } else if (ejeSplit !== undefined) {
        if (typeof ejeSplit !== "string" || !obtenerCampo(ds, ejeSplit)) return null;
        ejeSplitLimpio = ejeSplit;
      }
    }

    let ejeMetaLimpio: string | undefined;
    if (requisitos.ejeMeta) {
      if (typeof ejeMeta !== "string") return null;
      const campoMeta = obtenerCampo(ds, ejeMeta);
      if (!campoMeta || !campoValidoParaEje(campoMeta, requisitos.ejeMeta)) return null;
      ejeMetaLimpio = ejeMeta;
    }

    let ordenLimpio: TipoOrden | undefined;
    if (orden !== undefined) {
      if (!ORDENES_VALIDOS.includes(orden as TipoOrden)) return null;
      ordenLimpio = orden as TipoOrden;
    }

    let orientacionLimpia: "vertical" | "horizontal" | undefined;
    if (orientacion !== undefined) {
      if (!ORIENTACIONES_VALIDAS.includes(orientacion as "vertical" | "horizontal")) return null;
      orientacionLimpia = orientacion as "vertical" | "horizontal";
    }

    let colorimetriaLimpia: "positivo" | "negativo" | undefined;
    if (colorimetria !== undefined) {
      if (!COLORIMETRIAS_VALIDAS.includes(colorimetria as "positivo" | "negativo")) return null;
      colorimetriaLimpia = colorimetria as "positivo" | "negativo";
    }

    let vistaPreferidaLimpia: "grafica" | "tabla" | undefined;
    if (vistaPreferida !== undefined) {
      if (!VISTAS_PREFERIDAS_VALIDAS.includes(vistaPreferida as "grafica" | "tabla")) return null;
      vistaPreferidaLimpia = vistaPreferida as "grafica" | "tabla";
    }

    const filtrosLimpios = validarFiltros(filtros, ds);
    if (filtrosLimpios === null) return null;

    const proyectoIdsLimpios = validarProyectoIds(proyectoIds);
    if (proyectoIdsLimpios === null) return null;

    const reglasColorLimpias = validarReglasColor(reglasColor);
    if (reglasColorLimpias === null) return null;

    const layoutValido = validarLayout(layout);
    if (!layoutValido) return null;

    limpios.push({
      id,
      label: label.slice(0, 120),
      dataset,
      ejeX,
      ejeY,
      agregacion: agregacion as TipoAgregacion,
      tipoGrafica: tipoGrafica as TipoGrafica,
      ejeSplit: ejeSplitLimpio,
      ejeMeta: ejeMetaLimpio,
      orden: ordenLimpio,
      // Top N: solo con orden por valor; entero entre 1 y 100.
      limite:
        ordenLimpio && ordenLimpio !== "dimension" && typeof limite === "number" && Number.isInteger(limite) && limite >= 1 && limite <= 100 ? limite : undefined,
      orientacion: orientacionLimpia,
      colorimetria: colorimetriaLimpia,
      vistaPreferida: vistaPreferidaLimpia,
      filtros: filtrosLimpios,
      proyectoIds: proyectoIdsLimpios,
      reglasColor: reglasColorLimpias,
      layout: layoutValido,
      emiteFiltro: emiteFiltro === true ? true : undefined,
      escuchaFiltro: escuchaFiltro === true ? true : undefined,
    });
  }
  return limpios;
}

export async function guardarVistaDashboard(input: {
  id?: string;
  nombre: string;
  widgets: WidgetDashboardBI[];
  rolesPrioritarios?: string[];
  proyectosPrioritarios?: string[];
  /** "Mis reportes": basta con ver Dashboards; solo su creador la ve y la edita. */
  privada?: boolean;
}): Promise<ResultadoVistaDashboard> {
  const privada = input.privada === true;
  if (!(await tienePermisoModulo("M", privada ? "ver" : "editar"))) {
    return { ok: false, error: "No tienes permiso para guardar vistas de dashboard." };
  }

  const nombre = input.nombre.trim().slice(0, 120);
  if (!nombre) return { ok: false, error: "Ponle un nombre a la vista." };

  const widgets = validarWidgets(input.widgets);
  if (!widgets) return { ok: false, error: "Combinación inválida en uno de los widgets." };
  if (widgets.length === 0) return { ok: false, error: "Agrega al menos una combinación antes de guardar." };

  const rolesPrioritariosSolicitados = Array.isArray(input.rolesPrioritarios)
    ? Array.from(new Set(input.rolesPrioritarios.filter((r): r is string => typeof r === "string" && r.trim().length > 0)))
    : [];
  const proyectosPrioritarios = Array.isArray(input.proyectosPrioritarios)
    ? Array.from(new Set(input.proyectosPrioritarios.filter((p): p is string => typeof p === "string" && p.trim().length > 0)))
    : [];

  const session = await auth();
  const usuarioId = session?.user?.id;
  if (!usuarioId) return { ok: false, error: "Sesión no válida." };
  const esGlobal = await esRolGlobal();

  try {
    if (input.id) {
      const existente = await prisma.vistaDashboardBI.findUnique({
        where: { id: input.id },
        select: { creadoPorId: true, rolesPrioritarios: true, privada: true },
      });
      if (!existente) return { ok: false, error: "La vista ya no existe." };
      // La privacidad no se cambia al editar: una vista personal solo la toca su dueño.
      if (existente.privada !== privada || (existente.privada && existente.creadoPorId !== usuarioId)) {
        return { ok: false, error: "La vista ya no existe." };
      }
      if (existente.creadoPorId !== usuarioId && !esGlobal) {
        return { ok: false, error: "Solo quien creó esta vista o un Administrador puede editarla." };
      }
      const rolesPrioritarios = esGlobal ? rolesPrioritariosSolicitados : existente.rolesPrioritarios;
      const actualizada = await prisma.vistaDashboardBI.update({
        where: { id: input.id },
        data: { nombre, widgets, rolesPrioritarios, proyectosPrioritarios },
      });
      await logActivity({ userId: usuarioId, modulo: "dashboards", accion: "update", entidad: "VistaDashboardBI", entidadId: actualizada.id, detalle: { nombre } });
      revalidatePath("/dashboards");
      return { ok: true, id: actualizada.id };
    }

    const rolesPrioritarios = esGlobal && !privada ? rolesPrioritariosSolicitados : [];
    const creada = await prisma.vistaDashboardBI.create({
      data: {
        nombre,
        widgets,
        rolesPrioritarios,
        proyectosPrioritarios: privada ? [] : proyectosPrioritarios,
        privada,
        creadoPorId: usuarioId,
      },
    });
    await logActivity({ userId: usuarioId, modulo: "dashboards", accion: "create", entidad: "VistaDashboardBI", entidadId: creada.id, detalle: { nombre } });
    revalidatePath("/dashboards");
    return { ok: true, id: creada.id };
  } catch {
    return { ok: false, error: "No se pudo guardar la vista." };
  }
}

export async function eliminarVistaDashboard(id: string): Promise<ResultadoVistaDashboard> {
  if (!id) return { ok: false, error: "Vista inválida." };

  const session = await auth();
  const existente = await prisma.vistaDashboardBI.findUnique({ where: { id }, select: { creadoPorId: true, privada: true } });
  if (!existente || (existente.privada && existente.creadoPorId !== session?.user?.id)) {
    return { ok: false, error: "La vista ya no existe." };
  }
  if (!(await tienePermisoModulo("M", existente.privada ? "ver" : "editar"))) {
    return { ok: false, error: "No tienes permiso para eliminar vistas de dashboard." };
  }
  if (existente.creadoPorId !== session?.user?.id && !(await esRolGlobal())) {
    return { ok: false, error: "Solo quien creó esta vista o un Administrador puede eliminarla." };
  }

  try {
    await prisma.vistaDashboardBI.delete({ where: { id } });
  } catch {
    return { ok: false, error: "No se pudo eliminar la vista." };
  }

  if (session?.user?.id) {
    await logActivity({ userId: session.user.id, modulo: "dashboards", accion: "delete", entidad: "VistaDashboardBI", entidadId: id });
  }

  revalidatePath("/dashboards");
  return { ok: true };
}

// ───────────────────────── Estatus semanal de flota ─────────────────────────
// SLA/disponibilidad/estatus/motivos/gastos — reporte en línea (/r/[token]) y
// envío inmediato o programado desde el Dashboard (ver EstatusFlotaModal). No
// es un módulo aparte: se administra desde aquí, aunque por debajo reutiliza
// el mismo ReporteProgramado/motor de reportes que /reportes/generador.

/**
 * Alcance completo permitido para el usuario actual (módulo M) — si está
 * limitado a ciertos proyectos, es "todos los suyos"; si no, null (sin
 * restricción). Se usa siempre para el bloque "general" del reporte, sin
 * importar qué haya seleccionado.
 */
async function alcanceGeneralPermitido(): Promise<string[] | null> {
  return proyectosPermitidosParaModulo("M");
}

/** Filtra la selección solicitada contra lo que el usuario tiene permitido — nunca se confía en lo que mande el cliente. */
async function validarSeleccion(proyectoIdsSolicitados: string[], permitidos: string[] | null): Promise<string[]> {
  if (permitidos === null) return proyectoIdsSolicitados;
  return proyectoIdsSolicitados.filter((id) => permitidos.includes(id));
}

/** Configuración del modal que comparten «Enviar ahora» y «Generar reporte». */
type EntradaEstatusFlota = {
  proyectoIds: string[];
  desde: string;
  hasta: string;
  camposExtra?: CampoExtraSeleccionado[];
  /** Orden de secciones elegido en el modal — ver estatus-flota-secciones.ts. */
  ordenSecciones?: SeccionReporteId[];
  /** Secciones deshabilitadas en el modal — no se pintan. */
  seccionesOcultas?: SeccionReporteId[];
  /** Incluir el bloque de alcance global (todo lo permitido, no solo los proyectos seleccionados) — default true. */
  incluirGeneral?: boolean;
  /** Nombre que muestra la página del reporte en línea (el de la programación, si se abrió una). */
  nombre?: string;
};

/** `seleccion`: los proyectos pedidos ya filtrados con validarSeleccion. */
async function calcularReporteConAlcance(input: EntradaEstatusFlota, permitidos: string[] | null, seleccion: string[]): Promise<EstatusFlotaReporte> {
  const desde = parseFechaLocalMx(input.desde);
  const hasta = finDelDiaMx(input.hasta);
  if (!desde || !hasta) throw new Error("Fechas inválidas.");
  return calcularEstatusFlotaReporte({
    proyectoIdsPermitidos: permitidos,
    proyectoIdsSeleccionados: seleccion,
    desde,
    hasta,
    camposExtraSeleccionados: (input.camposExtra ?? []).slice(0, MAX_CAMPOS_EXTRA),
  });
}

/** Cómo se pinta la foto en /r/[token]; el agente de IA se limita a `alcanceProyectoIds`. */
function configFoto(input: EntradaEstatusFlota, permitidos: string[] | null, seleccion: string[]): ConfigReporteGenerado {
  const incluirGeneral = input.incluirGeneral ?? true;
  return {
    nombre: input.nombre?.trim().slice(0, 120) || "Estatus de flota",
    ordenSecciones: sanearOrdenSecciones(input.ordenSecciones),
    seccionesOcultas: sanearSeccionesOcultas(input.seccionesOcultas),
    incluirGeneral,
    // El agente de IA no ve más que el reporte: sin bloque general, solo los proyectos desglosados.
    alcanceProyectoIds: incluirGeneral ? permitidos : seleccion,
  };
}

/** «Generar reporte»: calcula con la configuración del modal y guarda la foto; el modal abre /r/[token] (la página trae el PDF). */
export async function generarEstatusFlotaEnLinea(input: EntradaEstatusFlota): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  if (!(await tienePermisoModulo("M"))) return { ok: false, error: "No tienes permiso para generar este reporte." };
  const session = await auth();
  if (!session?.user?.id) return { ok: false, error: "Sesión no válida." };

  try {
    const permitidos = await alcanceGeneralPermitido();
    const seleccion = await validarSeleccion(input.proyectoIds, permitidos);
    const datos = await calcularReporteConAlcance(input, permitidos, seleccion);
    const { token } = await crearReporteGenerado({ datos, config: configFoto(input, permitidos, seleccion), creadoPorId: session.user.id });
    return { ok: true, token };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo generar el reporte." };
  }
}

/** "Enviar por correo ahora" — calcula, guarda la foto y envía de inmediato el correo corto con su liga, sin pasar por la programación. */
export async function enviarEstatusFlotaAhora(
  input: EntradaEstatusFlota & {
    destinatarios: string[];
    /** Programación abierta en el modal: la foto entra a sus históricos si es de quien envía. */
    reporteProgramadoId?: string | null;
    /** Vista guardada de "Mis dashboards" a incluir (compatibilidad). */
    vistaDashboardId?: string | null;
    /** Vistas guardadas de "Mis dashboards" a incluir — ver vista-dashboard-reporte.ts. */
    vistaDashboardIds?: string[];
    /** Solo el correo: no guarda foto ni manda liga al reporte en línea. */
    soloCorreo?: boolean;
  }
): Promise<{ ok: true; aviso?: string } | { ok: false; error: string }> {
  if (!(await tienePermisoModulo("M"))) return { ok: false, error: "No tienes permiso para generar este reporte." };
  if (input.destinatarios.length === 0) return { ok: false, error: "Indica al menos un destinatario." };

  const session = await auth();
  const usuarioId = session?.user?.id;
  if (!usuarioId || !(await consumirCuotaUsuario("envio_correo", usuarioId, 5, 60_000))) {
    return { ok: false, error: "Demasiados envíos de correo en poco tiempo. Espera un minuto e intenta de nuevo." };
  }

  try {
    const permitidos = await alcanceGeneralPermitido();
    const seleccion = await validarSeleccion(input.proyectoIds, permitidos);
    const ids = input.vistaDashboardIds ?? (input.vistaDashboardId ? [input.vistaDashboardId] : []);
    const [datos, vistasDashboard] = await Promise.all([calcularReporteConAlcance(input, permitidos, seleccion), calcularVistasDashboardReporte(ids, permitidos)]);
    const config = configFoto(input, permitidos, seleccion);
    // Si la foto no se guarda, el correo sale igual, sin liga y con aviso.
    let liga: string | null = null;
    let tendencia: TendenciaReporte = {};
    if (!input.soloCorreo) try {
      // Solo a los históricos de una programación propia: comparten liga y deben tener el mismo alcance de proyectos.
      const propia = input.reporteProgramadoId
        ? await prisma.reporteProgramado.findFirst({ where: { id: input.reporteProgramadoId, tipo: TIPO_ESTATUS_FLOTA, creadoPorId: usuarioId }, select: { id: true } })
        : null;
      const { token } = await crearReporteGenerado({ datos, config, reporteProgramadoId: propia?.id ?? null, creadoPorId: usuarioId });
      liga = ligaReporteEnLinea(token);
      if (propia) tendencia = await obtenerTendenciaReporte({ reporteProgramadoId: propia.id, hasta: datos.hasta }).catch(() => ({}));
    } catch (e) {
      console.error("[enviarEstatusFlotaAhora] no se guardó la foto del reporte:", e);
    }
    const html = generarEstatusFlotaHtml(datos, liga, seccionesVisibles(config.ordenSecciones, config.seccionesOcultas), config.incluirGeneral, vistasDashboard, tendencia, input.soloCorreo === true);
    const envio = await enviarReporteEstatusFlotaHtml({ destinatarios: input.destinatarios, html, imagenesInline: adjuntosGraficas(vistasDashboard) });
    if (!envio.enviado) return { ok: false, error: envio.error ?? "No se pudo enviar el correo." };
    return liga || input.soloCorreo ? { ok: true } : { ok: true, aviso: "Correo enviado, pero sin liga al reporte en línea: no se pudo guardar." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo generar el reporte." };
  }
}

/**
 * «Generar enlace nuevo»: reemplaza el token de TODAS las fotos de una
 * programación, así las ligas ya enviadas (o reenviadas fuera de la
 * organización) dejan de abrir. Mismos permisos que editar la programación.
 */
export async function generarEnlaceNuevoReporte(reporteProgramadoId: string): Promise<{ ok: true; total: number } | { ok: false; error: string }> {
  if (!reporteProgramadoId) return { ok: false, error: "Programación inválida." };
  const session = await auth();
  if (!(await tienePermisoModulo("M", "editar")) || !session?.user?.id) {
    return { ok: false, error: "No tienes permiso para cambiar los enlaces de este reporte." };
  }
  const existente = await prisma.reporteProgramado.findUnique({ where: { id: reporteProgramadoId }, select: { creadoPorId: true, tipo: true } });
  if (!existente || existente.tipo !== TIPO_ESTATUS_FLOTA) return { ok: false, error: "La programación ya no existe." };
  if (existente.creadoPorId !== session.user.id && !(await esRolGlobal())) {
    return { ok: false, error: "Solo quien creó esta programación o un Administrador puede cambiar sus enlaces." };
  }

  try {
    const fotos = await prisma.reporteGenerado.findMany({ where: { reporteProgramadoId }, select: { id: true } });
    await prisma.$transaction(fotos.map((f) => prisma.reporteGenerado.update({ where: { id: f.id }, data: { token: nuevoTokenReporte() } })));
    await logActivity({ userId: session.user.id, modulo: "dashboards", accion: "update", entidad: "ReporteProgramado", entidadId: reporteProgramadoId, detalle: { enlacesNuevos: fotos.length } });
    return { ok: true, total: fotos.length };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo generar el enlace nuevo." };
  }
}

export type ConfigEstatusFlotaProgramado = {
  id: string | null;
  nombre: string;
  proyectoIds: string[];
  hora: string;
  frecuencia: FrecuenciaReporte;
  /** Día de la semana: 0 = domingo … 6 = sábado (getUTCDay, hora México). Solo SEMANAL. */
  diaSemana: number;
  /** Día del mes (1-31). Solo MENSUAL. */
  diaMes: number;
  /** Ventana de datos que cubre cada envío, en días hacia atrás (ej. 7, 15, 30, 60, 90). */
  periodoDias: number;
  destinatarios: string[];
  activo: boolean;
  /** Datos adicionales elegidos libremente (cualquier "etiqueta" del catálogo BI) — ver campos-extra.ts. */
  camposExtra: CampoExtraSeleccionado[];
  /** Orden de las secciones del PDF elegido en el modal — ver estatus-flota-secciones.ts. */
  ordenSecciones: SeccionReporteId[];
  /** Secciones deshabilitadas (no se pintan) — configuraciones guardadas antes de este campo no ocultan ninguna. */
  seccionesOcultas: SeccionReporteId[];
  /** Incluir el bloque de alcance global (todo lo permitido, no solo los proyectos seleccionados) — default true, configuraciones guardadas antes de este campo lo asumen así. */
  incluirGeneral: boolean;
  /** El periodo termina en el momento del envío (hoy parcial) en vez de ayer 23:59 — ver motor-reportes.ts. */
  incluirHoy: boolean;
  /** Solo el correo, sin foto en la página de reportes ni liga — default false (configuraciones previas mandan liga). */
  soloCorreo: boolean;
  /** Vista guardada de "Mis dashboards" que se incluye en cada envío (null = ninguna, compatibilidad). */
  vistaDashboardId: string | null;
  /** Vistas guardadas de "Mis dashboards" que se incluyen en cada envío — ver vista-dashboard-reporte.ts. */
  vistaDashboardIds: string[];
};

const TIPO_ESTATUS_FLOTA = "estatus_flota";
const MAX_CAMPOS_EXTRA = 18;

/**
 * Envíos automáticos — uno o más ReporteProgramado (tipo "estatus_flota"),
 * cada uno con su configuración completa (secciones, datos adicionales,
 * dashboards, proyectos) y su propia frecuencia diaria/semanal/mensual. Se
 * crean y editan en EstatusFlotaModal y se listan en /reportes/programados;
 * el cron los itera todos (ver src/app/api/cron/reportes-programados/route.ts).
 */
const PERIODOS_DIAS_VALIDOS = [1, 7, 15, 30, 60, 90];
const FRECUENCIAS_VALIDAS: FrecuenciaReporte[] = ["DIARIO", "SEMANAL", "MENSUAL"];

export async function guardarProgramacionEstatusFlota(input: {
  id: string | null;
  nombre: string;
  proyectoIds: string[];
  hora: string;
  frecuencia: FrecuenciaReporte;
  diaSemana: number;
  diaMes: number;
  periodoDias: number;
  destinatarios: string[];
  activo: boolean;
  camposExtra: CampoExtraSeleccionado[];
  ordenSecciones: SeccionReporteId[];
  seccionesOcultas?: SeccionReporteId[];
  incluirGeneral: boolean;
  incluirHoy?: boolean;
  soloCorreo?: boolean;
  vistaDashboardId?: string | null;
  vistaDashboardIds?: string[];
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const session = await auth();
  if (!(await tienePermisoModulo("M", "editar")) || !session?.user?.id) {
    return { ok: false, error: "No tienes permiso para configurar el envío automático." };
  }

  const nombre = input.nombre.trim() || "Estatus semanal de flota";
  if (!FRECUENCIAS_VALIDAS.includes(input.frecuencia)) return { ok: false, error: "Frecuencia inválida." };
  if (!Number.isInteger(input.diaSemana) || input.diaSemana < 0 || input.diaSemana > 6) {
    return { ok: false, error: "Día de la semana inválido." };
  }
  if (!Number.isInteger(input.diaMes) || input.diaMes < 1 || input.diaMes > 31) {
    return { ok: false, error: "Día del mes inválido." };
  }
  if (!/^\d{2}$/.test(input.hora) || Number(input.hora) > 23) return { ok: false, error: "Hora inválida." };
  const destinatarios = input.destinatarios.map((d) => d.trim()).filter(Boolean);
  if (destinatarios.length === 0) return { ok: false, error: "Indica al menos un destinatario." };
  const invalidos = destinatarios.filter((d) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d));
  if (invalidos.length > 0) return { ok: false, error: `Correo(s) inválido(s): ${invalidos.join(", ")}` };
  if (!PERIODOS_DIAS_VALIDOS.includes(input.periodoDias)) {
    return { ok: false, error: "Periodo de datos inválido." };
  }
  const camposExtraValidos = input.camposExtra
    .filter((c) => {
      const dataset = obtenerDataset(c.datasetId);
      return !!dataset && !!obtenerCampo(dataset, c.campoId);
    })
    .slice(0, MAX_CAMPOS_EXTRA);

  const rawIds = input.vistaDashboardIds ?? (input.vistaDashboardId ? [input.vistaDashboardId] : []);
  const vistasValidas = rawIds.length > 0
    ? await prisma.vistaDashboardBI.findMany({
        where: { id: { in: rawIds }, privada: false },
        select: { id: true },
      })
    : [];
  const setValidos = new Set(vistasValidas.map((v) => v.id));
  const vistaDashboardIds = rawIds.filter((id) => setValidos.has(id));
  const vistaDashboardId = vistaDashboardIds[0] ?? null;

  const permitidos = await alcanceGeneralPermitido();
  const proyectoIdsValidados = await validarSeleccion(input.proyectoIds, permitidos);

  if (input.id) {
    const existente = await prisma.reporteProgramado.findUnique({ where: { id: input.id }, select: { creadoPorId: true, tipo: true } });
    if (!existente || existente.tipo !== TIPO_ESTATUS_FLOTA) {
      return { ok: false, error: "La programación ya no existe." };
    }
    if (existente.creadoPorId !== session.user.id && !(await esRolGlobal())) {
      return { ok: false, error: "Solo quien creó esta programación o un Administrador puede editarla." };
    }
  }

  const data = {
    nombre,
    tipo: TIPO_ESTATUS_FLOTA,
    camposJson: [],
    filtrosJson: {
      proyectoIds: proyectoIdsValidados,
      camposExtra: camposExtraValidos,
      ordenSecciones: sanearOrdenSecciones(input.ordenSecciones),
      seccionesOcultas: sanearSeccionesOcultas(input.seccionesOcultas),
      incluirGeneral: input.incluirGeneral,
      incluirHoy: input.incluirHoy === true,
      soloCorreo: input.soloCorreo === true,
      vistaDashboardId,
      vistaDashboardIds,
    },
    destinatarios,
    hora: input.hora,
    diaSemana: input.diaSemana,
    diaMes: input.diaMes,
    periodoDias: input.periodoDias,
    frecuencia: input.frecuencia,
    formato: "PDF" as const,
    activo: input.activo,
    creadoPorId: session.user.id,
  };

  try {
    const fila = input.id
      ? await prisma.reporteProgramado.update({ where: { id: input.id }, data })
      : await prisma.reporteProgramado.create({ data });
    revalidatePath("/dashboards");
    revalidatePath("/reportes/programados");
    return { ok: true, id: fila.id };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo guardar la programación." };
  }
}

export type UnidadDrillDown = {
  numeroEconomico: string;
  vehiculo: string;
  tipoVehiculo: string;
  proyecto: string;
  motivo: string;
  motivoDetalle: string | null;
};

/**
 * Detalle de unidades detrás de una categoría clickeada en un widget del
 * dataset "unidades" — por ahora solo para los dos campos donde tiene
 * sentido ("¿cuáles unidades son estas?"): disponibilidad y motivo de no
 * disponibilidad. `valor` es el texto ya traducido que se ve en la gráfica
 * (ver metadata.ts campo "motivoIndisponibilidad"), así que hay que
 * revertirlo al valor real del enum para consultar `Unidad`.
 */
export async function obtenerUnidadesPorCategoria(input: {
  campoId: "disponibilidad" | "motivoIndisponibilidad";
  valor: string;
  proyectoIds?: string[];
}): Promise<{ ok: true; unidades: UnidadDrillDown[] } | { ok: false; error: string }> {
  if (!(await tienePermisoModulo("M"))) return { ok: false, error: "No tienes permiso para ver este detalle." };

  const permitidos = await proyectosPermitidosParaModulo("M");
  const proyectoIdsSolicitados = input.proyectoIds ?? [];
  const proyectoIdsEfectivos = permitidos === null
    ? (proyectoIdsSolicitados.length > 0 ? proyectoIdsSolicitados : null)
    : (proyectoIdsSolicitados.length > 0 ? proyectoIdsSolicitados.filter((id) => permitidos.includes(id)) : permitidos);

  const where: { proyectoId?: { in: string[] }; disponibilidad?: boolean; motivoIndisponibilidad?: MotivoIndisponibilidad | null } = {};
  if (proyectoIdsEfectivos !== null) where.proyectoId = { in: proyectoIdsEfectivos };

  if (input.campoId === "disponibilidad") {
    where.disponibilidad = input.valor === "Disponible";
  } else {
    where.disponibilidad = false;
    if (input.valor === "Sin motivo registrado") {
      where.motivoIndisponibilidad = null;
    } else {
      const entrada = (Object.entries(LABEL_MOTIVO) as [MotivoIndisponibilidad, string][]).find(([, label]) => label === input.valor);
      if (!entrada) return { ok: false, error: "Motivo no reconocido." };
      where.motivoIndisponibilidad = entrada[0];
    }
  }

  try {
    const unidades = await prisma.unidad.findMany({
      where,
      select: {
        numeroEconomico: true,
        marca: true,
        unidadModelo: true,
        tipoVehiculo: true,
        motivoIndisponibilidad: true,
        motivoIndisponibilidadDetalle: true,
        proyecto: { select: { nombre: true } },
      },
      orderBy: { numeroEconomico: "asc" },
    });
    return {
      ok: true,
      unidades: unidades.map((u) => ({
        numeroEconomico: u.numeroEconomico,
        vehiculo: `${u.marca} ${u.unidadModelo}`,
        tipoVehiculo: TIPO_VEHICULO_LABEL[u.tipoVehiculo] ?? u.tipoVehiculo,
        proyecto: u.proyecto?.nombre ?? "Sin proyecto",
        motivo: u.motivoIndisponibilidad ? LABEL_MOTIVO[u.motivoIndisponibilidad] : "Sin motivo registrado",
        motivoDetalle: u.motivoIndisponibilidadDetalle,
      })),
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo consultar el detalle." };
  }
}
