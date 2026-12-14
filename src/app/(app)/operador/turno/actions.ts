"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { tienePermisoModulo, puedeLiberarUnidadAjena } from "@/lib/permisos";
import { proyectosPermitidosParaModulo } from "@/lib/proyectos-usuario";
import { resolverIdentidadTurno as resolverIdentidad } from "@/lib/identidad-turno";
import { requiereDiarioAlTomar } from "@/lib/diario-al-tomar";
import type { TipoVehiculo } from "@/generated/prisma/enums";

export type ResultadoTurno = {
  ok: boolean;
  error?: string;
  /** Solo tomarUnidad: la unidad cambió de operador y aún no tiene checklist diario hoy — hay que llenarlo. */
  requiereDiario?: boolean;
};

/** Abre una nueva sesión de uso para la unidad indicada.
 *  Si ya se tiene una sesión abierta con otra unidad, la cierra primero.
 *
 *  Devuelve {ok,error} en vez de lanzar: un conflicto de negocio (unidad ya
 *  tomada) es esperado y frecuente aquí, y Next.js redacta en producción el
 *  mensaje de cualquier error lanzado desde una Server Action a un genérico
 *  "An error occurred in the Server Components render" — el operador nunca
 *  veía el motivo real. Devolver un resultado evita esa redacción. */
export async function tomarUnidad(numeroEconomico: string): Promise<ResultadoTurno> {
  const identidad = await resolverIdentidad();
  if (!identidad) return { ok: false, error: "No tienes permiso para tomar o liberar unidades." };

  const unidad = await prisma.unidad.findUnique({ where: { numeroEconomico }, select: { proyectoId: true, estatus: true } });
  if (!unidad || unidad.estatus === "BAJA") return { ok: false, error: "La unidad no existe o está dada de baja." };

  const permitidos = await proyectosPermitidosParaModulo("O");
  if (permitidos !== null && (!unidad.proyectoId || !permitidos.includes(unidad.proyectoId))) {
    return { ok: false, error: "No tienes permiso para tomar una unidad fuera de tus proyectos asignados." };
  }

  const ahora = new Date();
  let requiereDiario: boolean;

  try {
    requiereDiario = await prisma.$transaction(async (tx) => {
      // Nadie más debe tenerla tomada ahora mismo — una unidad es un objeto
      // físico, solo una persona puede tenerla a la vez (ver también el índice
      // único parcial en la migración, que blinda esto ante condiciones de carrera).
      const yaOcupada = await tx.bitacoraUsoUnidad.findFirst({
        where: { numeroEconomico, fin: null, NOT: identidad },
        include: { operador: { select: { nombre: true } }, usuario: { select: { nombre: true } } },
      });
      if (yaOcupada) {
        throw new Error(`Esta unidad ya está tomada por ${yaOcupada.operador?.nombre ?? yaOcupada.usuario?.nombre ?? "otra persona"}.`);
      }

      // Checklist diario (regla dic-2026): se pide si la toma anterior de la unidad
      // fue de otra persona y aún no hay diario hoy — mismo «hoy» de México que
      // diasConCambioDeOperador (checklist-turno.ts), que lo mide en el reporte.
      const anterior = await tx.bitacoraUsoUnidad.findFirst({
        where: { numeroEconomico },
        orderBy: { inicio: "desc" },
        select: { operadorId: true, usuarioId: true },
      });
      const [{ hay: diarioHoy }] = await tx.$queryRaw<{ hay: boolean }[]>`
        SELECT EXISTS (
          SELECT 1 FROM "Checklist"
          WHERE "numeroEconomico" = ${numeroEconomico} AND "tipo" = 'DIARIO'
            AND (("fecha" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Mexico_City')::date = (NOW() AT TIME ZONE 'America/Mexico_City')::date
        ) AS hay`;

      // Cerrar cualquier sesión abierta propia
      await tx.bitacoraUsoUnidad.updateMany({
        where: { ...identidad, fin: null },
        data: { fin: ahora },
      });

      // Abrir nueva sesión
      await tx.bitacoraUsoUnidad.create({
        data: { ...identidad, numeroEconomico, inicio: ahora },
      });

      return requiereDiarioAlTomar(identidad, anterior, diarioHoy);
    });
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("Esta unidad ya está tomada")) return { ok: false, error: e.message };
    // Violación de alguno de los índices únicos parciales (carrera real entre
    // dos "tomar" simultáneos) — distingue cuál para dar un mensaje preciso:
    // la unidad se la ganó alguien más, o yo mismo ya tengo otra tomada
    // (ej. doble clic o dos pestañas) y esa carrera impidió cerrarla a tiempo.
    const target = e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" ? e.meta?.target : undefined;
    const esMiPropiaIdentidad = typeof target === "string" && (target.includes("operadorId") || target.includes("usuarioId"));
    if (esMiPropiaIdentidad) {
      return { ok: false, error: "Ya tienes otra unidad tomada (puede ser por un doble clic o dos pestañas abiertas). Actualiza la página e intenta de nuevo." };
    }
    return { ok: false, error: "Esta unidad acaba de ser tomada por otra persona. Actualiza la página e intenta de nuevo." };
  }

  revalidatePath("/operador/turno");
  return { ok: true, requiereDiario };
}

/** Cierra la sesión de uso activa propia (libera la unidad). */
export async function liberarUnidad(): Promise<ResultadoTurno> {
  const identidad = await resolverIdentidad();
  if (!identidad) return { ok: false, error: "No tienes permiso para tomar o liberar unidades." };

  await prisma.bitacoraUsoUnidad.updateMany({
    where: { ...identidad, fin: null },
    data: { fin: new Date() },
  });

  revalidatePath("/operador/turno");
  return { ok: true };
}

/** Fuerza el cierre de una sesión que tomó OTRA persona — ver puedeLiberarUnidadAjena. */
export async function liberarUnidadAjena(id: string): Promise<ResultadoTurno> {
  if (!(await puedeLiberarUnidadAjena())) return { ok: false, error: "No tienes permiso para liberar unidades de otras personas." };

  const sesion = await prisma.bitacoraUsoUnidad.findUnique({
    where: { id },
    select: { unidad: { select: { proyectoId: true } } },
  });
  if (!sesion) return { ok: false, error: "Sesión no encontrada." };

  const permitidos = await proyectosPermitidosParaModulo("O");
  if (permitidos !== null && (!sesion.unidad.proyectoId || !permitidos.includes(sesion.unidad.proyectoId))) {
    return { ok: false, error: "No tienes permiso para liberar unidades fuera de tus proyectos asignados." };
  }

  await prisma.bitacoraUsoUnidad.updateMany({
    where: { id, fin: null },
    data: { fin: new Date() },
  });

  revalidatePath("/operador/turno");
  return { ok: true };
}

export type SesionActiva = {
  id: string;
  numeroEconomico: string;
  marcaModelo: string;
  inicio: Date;
} | null;

export type RegistroHoy = {
  id: string;
  numeroEconomico: string;
  marcaModelo: string;
  inicio: Date;
  fin: Date | null;
};

export type UnidadDisponible = {
  numeroEconomico: string;
  marcaModelo: string;
  placas: string;
};

export type DatosTurno = {
  sesionActiva: SesionActiva;
  registrosHoy: RegistroHoy[];
  unidadesDisponibles: UnidadDisponible[];
};

/** Datos del panel de "tomar/liberar unidad" propio — para un Operador real o, de forma excepcional, para un Usuario con "editar" en el módulo O. */
export async function obtenerDatosTurno(): Promise<DatosTurno> {
  const identidad = await resolverIdentidad();
  if (!identidad) throw new Error("No tienes permiso para tomar unidades.");

  // Mismo alcance para operador o usuario: UsuarioProyecto (vía
  // proyectosPermitidosParaModulo) es la única fuente de verdad de "a qué
  // proyecto(s) tiene acceso esta cuenta" — antes un Operador real leía
  // Operador.proyectoId directo, que nadie mantenía sincronizado con lo que
  // se asigna desde Usuarios, así que cambiar su proyecto ahí no se
  // reflejaba aquí. Operador.proyectoId sigue existiendo solo como espejo
  // para mostrar/legado (ver actualizarUsuario/actualizarOperador).
  const proyectosIds = await proyectosPermitidosParaModulo("O");

  const inicioDia = new Date();
  inicioDia.setHours(0, 0, 0, 0);

  const [sesionAbierta, registrosHoy, unidades] = await Promise.all([
    prisma.bitacoraUsoUnidad.findFirst({
      where: { ...identidad, fin: null },
      include: { unidad: { select: { marca: true, unidadModelo: true } } },
      orderBy: { inicio: "desc" },
    }),
    prisma.bitacoraUsoUnidad.findMany({
      where: { ...identidad, inicio: { gte: inicioDia } },
      include: { unidad: { select: { marca: true, unidadModelo: true } } },
      orderBy: { inicio: "asc" },
    }),
    prisma.unidad.findMany({
      where: {
        ...(proyectosIds !== null ? { proyectoId: { in: proyectosIds } } : {}),
        estatus: "ACTIVO",
        disponibilidad: true,
      },
      select: {
        numeroEconomico: true,
        marca: true,
        unidadModelo: true,
        placas: true,
      },
      orderBy: { numeroEconomico: "asc" },
    }),
  ]);

  return {
    sesionActiva: sesionAbierta
      ? {
          id: sesionAbierta.id,
          numeroEconomico: sesionAbierta.numeroEconomico,
          marcaModelo: `${sesionAbierta.unidad.marca} ${sesionAbierta.unidad.unidadModelo}`,
          inicio: sesionAbierta.inicio,
        }
      : null,
    registrosHoy: registrosHoy.map((r) => ({
      id: r.id,
      numeroEconomico: r.numeroEconomico,
      marcaModelo: `${r.unidad.marca} ${r.unidad.unidadModelo}`,
      inicio: r.inicio,
      fin: r.fin,
    })),
    unidadesDisponibles: unidades.map((u) => ({
      numeroEconomico: u.numeroEconomico,
      marcaModelo: `${u.marca} ${u.unidadModelo}`,
      placas: u.placas,
    })),
  };
}

export type RegistroBitacoraAdmin = {
  id: string;
  tomadoPor: string;
  proyectoNombre: string;
  numeroEconomico: string;
  marcaModelo: string;
  tipoVehiculo: TipoVehiculo;
  inicio: Date;
  fin: Date | null;
};

export type FiltrosBitacoraAdmin = {
  proyectoId?: string;
  tipoVehiculo?: TipoVehiculo;
  /** "tomada" = sesión abierta (fin null) ahora mismo; "liberada" = ya cerrada; sin especificar = ambas. */
  estatus?: "tomada" | "liberada";
  /** Proyectos a los que el usuario tiene acceso para el módulo "O" — null = sin restricción (rol global). Se recalcula en el servidor. */
  proyectosPermitidos?: string[] | null;
  desde: Date;
  hasta: Date;
  /** Búsqueda libre por número económico, operador/usuario que la tomó. */
  q?: string;
};

/** Consulta consolidada de toda la bitácora de uso de unidades, para quien tenga permiso de ver el módulo "O". */
export async function obtenerBitacoraUsoTodos(filtros: FiltrosBitacoraAdmin): Promise<RegistroBitacoraAdmin[]> {
  if (!(await tienePermisoModulo("O"))) throw new Error("No tienes permiso para consultar esta información.");

  // El alcance real de proyectos se resuelve en el servidor; cualquier lista
  // recibida del cliente solo puede acotar dentro de lo permitido, nunca ampliarlo.
  const permitidosServidor = await proyectosPermitidosParaModulo("O");
  const permitidosEfectivos =
    permitidosServidor === null
      ? (filtros.proyectosPermitidos ?? null)
      : filtros.proyectosPermitidos
        ? filtros.proyectosPermitidos.filter((id) => permitidosServidor.includes(id))
        : permitidosServidor;

  const proyectosIds =
    permitidosEfectivos === null
      ? filtros.proyectoId
        ? [filtros.proyectoId]
        : null
      : filtros.proyectoId
        ? permitidosEfectivos.filter((id) => id === filtros.proyectoId)
        : permitidosEfectivos;

  const q = filtros.q?.trim();

  const registros = await prisma.bitacoraUsoUnidad.findMany({
    where: {
      inicio: { gte: filtros.desde, lte: filtros.hasta },
      unidad: {
        ...(proyectosIds ? { proyectoId: { in: proyectosIds } } : {}),
        ...(filtros.tipoVehiculo ? { tipoVehiculo: filtros.tipoVehiculo } : {}),
      },
      ...(filtros.estatus === "tomada" ? { fin: null } : filtros.estatus === "liberada" ? { fin: { not: null } } : {}),
      ...(q
        ? {
            OR: [
              { numeroEconomico: { contains: q, mode: "insensitive" } },
              { operador: { nombre: { contains: q, mode: "insensitive" } } },
              { usuario: { nombre: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    },
    include: {
      operador: { select: { nombre: true } },
      usuario: { select: { nombre: true } },
      unidad: { select: { marca: true, unidadModelo: true, tipoVehiculo: true, proyecto: { select: { nombre: true } } } },
    },
    orderBy: { inicio: "desc" },
    take: 500,
  });

  return registros.map((r) => ({
    id: r.id,
    tomadoPor: r.operador?.nombre ?? r.usuario?.nombre ?? "—",
    proyectoNombre: r.unidad.proyecto?.nombre ?? "Sin proyecto",
    numeroEconomico: r.numeroEconomico,
    marcaModelo: `${r.unidad.marca} ${r.unidad.unidadModelo}`,
    tipoVehiculo: r.unidad.tipoVehiculo,
    inicio: r.inicio,
    fin: r.fin,
  }));
}
