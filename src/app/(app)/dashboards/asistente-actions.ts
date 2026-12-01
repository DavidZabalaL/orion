"use server";

// Vistas guardadas del Asistente de cruces. Reutilizan la tabla
// ComparacionGuardada (sin migración) con config.origen = "asistente": son
// personales — solo las ve y modifica quien las creó — y por eso basta el
// permiso "ver" de Dashboards, igual que "Mis reportes" (vistas privadas).
// Para ejecutar, el cliente usa compararPeriodos (comparador-actions.ts).
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { tienePermisoModulo } from "@/lib/permisos";
import { validarConfigComparador } from "@/lib/bi/comparador";
import type { ConfigComparador } from "@/lib/bi/comparador-tipos";

export type VistaAsistente = { id: string; nombre: string; config: ConfigComparador };

async function usuarioConPermiso(): Promise<string | null> {
  if (!(await tienePermisoModulo("M", "ver"))) return null;
  return (await auth())?.user?.id ?? null;
}

async function esPropia(id: string, usuarioId: string): Promise<boolean> {
  const existente = await prisma.comparacionGuardada.findUnique({ where: { id }, select: { creadoPorId: true, config: true } });
  return !!existente && existente.creadoPorId === usuarioId && (existente.config as { origen?: string } | null)?.origen === "asistente";
}

export async function guardarVistaAsistente(input: { id?: string; nombre: string; config: unknown }): Promise<{ ok: true; vista: VistaAsistente } | { ok: false; error: string }> {
  const usuarioId = await usuarioConPermiso();
  if (!usuarioId) return { ok: false, error: "No tienes permiso para guardar vistas." };
  const nombre = typeof input.nombre === "string" ? input.nombre.trim().slice(0, 120) : "";
  if (!nombre) return { ok: false, error: "Ponle un nombre a la vista." };
  const validado = validarConfigComparador(input.config);
  if (!validado.ok) return validado;
  const config: ConfigComparador = { ...validado.config, origen: "asistente" };

  try {
    if (input.id) {
      if (!(await esPropia(input.id, usuarioId))) return { ok: false, error: "Solo puedes modificar tus propias vistas." };
      await prisma.comparacionGuardada.update({ where: { id: input.id }, data: { nombre, config } });
      revalidatePath("/dashboards");
      return { ok: true, vista: { id: input.id, nombre, config } };
    }
    const r = await prisma.comparacionGuardada.create({ data: { nombre, config, creadoPorId: usuarioId }, select: { id: true } });
    revalidatePath("/dashboards");
    return { ok: true, vista: { id: r.id, nombre, config } };
  } catch (error) {
    console.error("Error en guardarVistaAsistente", error);
    return { ok: false, error: "No se pudo guardar la vista." };
  }
}

export async function eliminarVistaAsistente(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const usuarioId = await usuarioConPermiso();
  if (!usuarioId) return { ok: false, error: "No tienes permiso para eliminar vistas." };
  if (typeof id !== "string" || !id) return { ok: false, error: "Vista inválida." };
  if (!(await esPropia(id, usuarioId))) return { ok: false, error: "Solo puedes eliminar tus propias vistas." };
  await prisma.comparacionGuardada.delete({ where: { id } });
  revalidatePath("/dashboards");
  return { ok: true };
}
