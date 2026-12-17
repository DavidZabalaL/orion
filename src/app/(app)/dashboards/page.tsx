import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { requerirPermisoModulo, tienePermisoModulo } from "@/lib/permisos";
import { obtenerProyectosAsignados, proyectosPermitidosParaModulo } from "@/lib/proyectos-usuario";
import { DashboardsUnificado } from "@/components/bi/dashboards-unificado";
import { resolverMetrica } from "@/lib/bi/metricas";
import type { MetricaDisponible } from "@/components/bi/bi-explorer";
import type { WidgetDashboardBI } from "@/lib/bi/metadata";
import type { VistaDashboard } from "@/components/bi/bi-dashboard-editor";
import type { CampoExtraSeleccionado } from "@/lib/reportes/campos-extra-tipos";
import { sanearOrdenSecciones, sanearSeccionesOcultas } from "@/lib/reportes/estatus-flota-secciones";
import type { ConfigEstatusFlotaProgramado } from "@/app/(app)/dashboards/actions";
import type { ConfigComparador } from "@/lib/bi/comparador-tipos";

export const dynamic = "force-dynamic";

export default async function DashboardsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; generar?: string; programado?: string }>;
}) {
  await requerirPermisoModulo("M");
  const { tab, generar, programado } = await searchParams;

  const proyectosPermitidos = await proyectosPermitidosParaModulo("M");
  const session = await auth();
  const selectVista = { id: true, nombre: true, widgets: true, rolesPrioritarios: true, proyectosPrioritarios: true } as const;
  const [vistasDb, misVistasDb, puedeEditar, proyectosDisponibles, metricas, reportesEstatusFlota, rolesDb, asignados, comparacionesDb, unidadesDisponibles] = await Promise.all([
    prisma.vistaDashboardBI.findMany({ where: { privada: false }, orderBy: { createdAt: "asc" }, select: selectVista }),
    // "Mis reportes": cada quien ve solo las suyas (sin sesión válida, ninguna).
    session?.user?.id
      ? prisma.vistaDashboardBI.findMany({ where: { privada: true, creadoPorId: session.user.id }, orderBy: { createdAt: "asc" }, select: selectVista })
      : Promise.resolve([]),
    tienePermisoModulo("M", "editar"),
    prisma.proyecto.findMany({
      where: proyectosPermitidos === null ? undefined : { id: { in: proyectosPermitidos } },
      select: { id: true, nombre: true },
      orderBy: { nombre: "asc" },
    }),
    prisma.metricaBI.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.reporteProgramado.findMany({ where: { tipo: "estatus_flota" }, orderBy: { createdAt: "asc" } }),
    prisma.rol.findMany({ select: { id: true, nombre: true }, orderBy: { nombre: "asc" } }),
    obtenerProyectosAsignados(),
    prisma.comparacionGuardada.findMany({ orderBy: { nombre: "asc" }, select: { id: true, nombre: true, config: true, creadoPorId: true } }),
    // Paso «¿De quién?» del Asistente: mismo alcance que proyectosDisponibles.
    prisma.unidad.findMany({
      where: { estatus: { not: "BAJA" }, ...(proyectosPermitidos === null ? {} : { proyectoId: { in: proyectosPermitidos } }) },
      select: { numeroEconomico: true, proyectoId: true, marca: true, unidadModelo: true },
      orderBy: { numeroEconomico: "asc" },
    }),
  ]);

  // Uno o más envíos automáticos (a pedido: poder tener un 2do/3er reporte
  // con su propio día/hora/periodo/destinatarios/proyectos) — ver
  // guardarProgramacionEstatusFlota en dashboards/actions.ts.
  const configuracionesEstatusFlota: ConfigEstatusFlotaProgramado[] = reportesEstatusFlota.map((r) => {
    const filtros = r.filtrosJson as {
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
    const vistaDashboardIds = Array.isArray(filtros?.vistaDashboardIds)
      ? (filtros.vistaDashboardIds as string[])
      : filtros?.vistaDashboardId
      ? [filtros.vistaDashboardId]
      : [];
    return {
      id: r.id,
      nombre: r.nombre,
      proyectoIds: filtros?.proyectoIds ?? [],
      hora: r.hora,
      frecuencia: r.frecuencia,
      diaSemana: r.diaSemana,
      diaMes: r.diaMes,
      periodoDias: r.periodoDias,
      destinatarios: Array.isArray(r.destinatarios) ? (r.destinatarios as string[]) : [],
      activo: r.activo,
      camposExtra: filtros?.camposExtra ?? [],
      ordenSecciones: sanearOrdenSecciones(filtros?.ordenSecciones),
      seccionesOcultas: sanearSeccionesOcultas(filtros?.seccionesOcultas),
      // Configuraciones guardadas antes de este campo no lo tienen — se asumen "sí" (comportamiento previo).
      incluirGeneral: filtros?.incluirGeneral ?? true,
      incluirHoy: filtros?.incluirHoy === true,
      soloCorreo: filtros?.soloCorreo === true,
      vistaDashboardId: filtros?.vistaDashboardId ?? vistaDashboardIds[0] ?? null,
      vistaDashboardIds,
    };
  });

  const rolUsuario = session?.user?.rol ?? null;
  const rolUsuarioId = rolesDb.find((r) => r.nombre === rolUsuario)?.id;
  const asignacionesProyecto = asignados.todos ? [] : asignados.ids;

  // Ordena las vistas para que aparezcan primero las que coincidan con el rol o proyectos
  // asignados del usuario actual, preservando el orden original para el resto.
  const vistasOrdenadas = [...vistasDb].sort((a, b) => {
    const calcularScore = (v: typeof a) => {
      let score = 0;
      const coincideRol = rolUsuario
        ? (v.rolesPrioritarios ?? []).includes(rolUsuario) || (rolUsuarioId ? (v.rolesPrioritarios ?? []).includes(rolUsuarioId) : false)
        : false;
      if (coincideRol) score += 2;

      const coincideProyecto = asignacionesProyecto.length > 0
        ? (v.proyectosPrioritarios ?? []).some((pid) => asignacionesProyecto.includes(pid))
        : false;
      if (coincideProyecto) score += 2;

      return score;
    };

    return calcularScore(b) - calcularScore(a);
  });

  const aVistaDashboard = (v: (typeof vistasDb)[number]): VistaDashboard => ({
    id: v.id,
    nombre: v.nombre,
    widgets: v.widgets as unknown as WidgetDashboardBI[],
    rolesPrioritarios: v.rolesPrioritarios ?? [],
    proyectosPrioritarios: v.proyectosPrioritarios ?? [],
  });
  const vistas = vistasOrdenadas.map(aVistaDashboard);
  const misVistas = misVistasDb.map(aVistaDashboard);

  // `config` se validó contra el catálogo al guardarse y se revalida en el servidor al ejecutar.
  const comparaciones = comparacionesDb.map((c) => ({ ...c, config: c.config as unknown as ConfigComparador }));

  const metricasDisponibles: MetricaDisponible[] = metricas
    .map((m) => {
      const resuelta = resolverMetrica(m);
      if (!resuelta) return null;
      return { id: m.id, nombre: m.nombre, datasetId: resuelta.datasetId, campoId: resuelta.campoId, agregacion: resuelta.agregacion, filtrosBase: resuelta.filtrosBase };
    })
    .filter((m): m is MetricaDisponible => m !== null);

  return (
    <DashboardsUnificado
      vistas={vistas}
      misVistas={misVistas}
      puedeEditar={puedeEditar}
      proyectosDisponibles={proyectosDisponibles}
      rolesDisponibles={rolesDb}
      metricasDisponibles={metricasDisponibles}
      tabInicial={tab === "propios" || tab === "explorador" || tab === "comparador" || tab === "mis-reportes" ? tab : "asistente"}
      configuracionesEstatusFlota={configuracionesEstatusFlota}
      abrirEstatusFlota={generar === "estatus-flota"}
      programadoEstatusFlota={generar === "estatus-flota" ? programado : undefined}
      // Las vistas del Asistente son personales: no se listan en el Comparador y cada quien ve solo las suyas.
      comparacionesGuardadas={comparaciones.filter((c) => c.config.origen !== "asistente")}
      vistasAsistente={comparaciones.filter((c) => c.config.origen === "asistente" && c.creadoPorId === session?.user?.id)}
      unidadesDisponibles={unidadesDisponibles}
    />
  );
}
