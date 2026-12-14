import Link from "next/link";
import { CalendarDays, Fuel } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { obtenerIndicadoresChecklistSemanal, obtenerPrecioPromedioLitroCargaCombustible } from "./actions";
import { IndicadoresChecklist } from "@/components/checklist/indicadores-checklist";
import { ChecklistLista } from "@/components/checklist/checklist-lista";
import { ChecklistSemanalLista } from "@/components/checklist/checklist-semanal-lista";
import { ChecklistCargaCombustibleLista } from "@/components/checklist/checklist-carga-combustible-lista";
import { ChecklistReporteFallaLista } from "@/components/checklist/checklist-reporte-falla-lista";
import { ChecklistEntrada } from "@/components/checklist/checklist-entrada";
import { TomadasSinChecklistLista } from "@/components/checklist/tomadas-sin-checklist-lista";
import { ExportarChecklistModal } from "@/components/checklist/exportar-checklist-modal";
import { GrupoSecciones, SeccionColapsable } from "@/components/ui/secciones-colapsables";
import { requerirPermisoModulo, puedeUsarGaleriaChecklist, puedeIndicarApoyoOperador } from "@/lib/permisos";
import { proyectosPermitidosParaModulo } from "@/lib/proyectos-usuario";
import { inicioDeHoyMx as inicioDeHoy, inicioDeSemanaMx } from "@/lib/timezone";
import { resolverIdentidadTurno, mismaIdentidad } from "@/lib/identidad-turno";
import { diasConCambioDeOperador, diasConMovimientoSinTurno } from "@/lib/checklist-turno";
import { TIPO_VEHICULO_LABEL } from "@/lib/estatus";
import type { TipoVehiculo } from "@/generated/prisma/enums";

export const dynamic = "force-dynamic";

// Tope defensivo para las listas de "hoy" en esta página — en un día normal
// nunca se acerca, pero evita que la carga inicial de /checklist crezca sin
// límite si algún día la flota o el volumen de checklists diarios es mucho
// mayor (un equipo con poca memoria puede tronar con una carga de página ya
// de por sí pesada, aunque no tenga nada que ver con las fotos).
const LIMITE_CHECKLISTS_HOY = 300;

export default async function ChecklistPage({
  searchParams,
}: {
  searchParams: Promise<{ proyectoId?: string; tipoVehiculo?: string; diario?: string }>;
}) {
  await requerirPermisoModulo("A.1");

  const proyectosPermitidos = await proyectosPermitidosParaModulo("A.1");
  const esAdmin = proyectosPermitidos === null;
  const { proyectoId, tipoVehiculo, diario } = await searchParams;

  // Filtro de permisos (siempre) + lo que la persona haya elegido en el
  // selector de arriba (opcional) — se combinan para las listas de abajo, sin
  // afectar a `unidadesWizard` (el checklist se puede capturar para cualquier
  // unidad permitida, filtrar esa lista sería una restricción no pedida).
  const filtroProyecto = proyectosPermitidos !== null ? { proyectoId: { in: proyectosPermitidos } } : {};
  const filtroSeleccion = {
    ...(proyectoId ? { proyectoId } : {}),
    ...(tipoVehiculo ? { tipoVehiculo: tipoVehiculo as TipoVehiculo } : {}),
  };
  const filtroListas = { ...filtroProyecto, ...filtroSeleccion };

  const inicioHoy = inicioDeHoy();
  const ahora = new Date();
  const fechaHoraActual = ahora.toISOString();

  const [unidades, proyectos, checklistsDiarios, checklistsSemanales, checklistsCombustible, checklistsReporteFalla, sinCapturaHoy, indicadoresChecklist, precioPromedioLitroCombustible, semanalesSemana] = await Promise.all([
    prisma.unidad.findMany({
      where: { estatus: { not: "BAJA" }, ...filtroProyecto },
      select: {
        numeroEconomico: true,
        placas: true,
        marca: true,
        unidadModelo: true,
        tipoVehiculo: true,
        proyectoId: true,
        disponibilidad: true,
        motivoIndisponibilidad: true,
        proyecto: { select: { nombre: true } },
      },
      orderBy: { numeroEconomico: "asc" },
    }),
    prisma.proyecto.findMany({
      where: { estatus: "ACTIVO", ...(proyectosPermitidos !== null ? { id: { in: proyectosPermitidos } } : {}) },
      select: { id: true, nombre: true },
      orderBy: { nombre: "asc" },
    }),
    prisma.checklist.findMany({
      where: { tipo: "DIARIO", fecha: { gte: inicioHoy }, unidad: filtroListas },
      include: {
        unidad: { select: { numeroEconomico: true, marca: true, unidadModelo: true } },
        evidencia: { select: { url: true } },
        capturadoPor: { select: { nombre: true } },
      },
      orderBy: { fecha: "desc" },
      take: LIMITE_CHECKLISTS_HOY,
    }),
    prisma.checklist.findMany({
      where: { tipo: "SEMANAL", fecha: { gte: inicioHoy }, unidad: filtroListas },
      include: {
        unidad: { select: { numeroEconomico: true, marca: true, unidadModelo: true } },
        capturadoPor: { select: { nombre: true } },
      },
      orderBy: { fecha: "desc" },
      take: LIMITE_CHECKLISTS_HOY,
    }),
    prisma.checklist.findMany({
      where: { tipo: "CARGA_COMBUSTIBLE", fecha: { gte: inicioHoy }, unidad: filtroListas },
      include: {
        unidad: { select: { numeroEconomico: true, marca: true, unidadModelo: true, capacidadTanqueLitros: true } },
        capturadoPor: { select: { nombre: true } },
      },
      orderBy: { fecha: "desc" },
      take: LIMITE_CHECKLISTS_HOY,
    }),
    prisma.checklist.findMany({
      where: { tipo: "REPORTE_FALLA", fecha: { gte: inicioHoy }, unidad: filtroListas },
      include: {
        unidad: { select: { numeroEconomico: true, marca: true, unidadModelo: true } },
        capturadoPor: { select: { nombre: true } },
      },
      orderBy: { fecha: "desc" },
      take: LIMITE_CHECKLISTS_HOY,
    }),
    prisma.unidad.findMany({
      where: { estatus: { not: "BAJA" }, checklists: { none: { tipo: "DIARIO", fecha: { gte: inicioHoy } } }, ...filtroListas },
      select: { numeroEconomico: true, marca: true, unidadModelo: true, tipoVehiculo: true, proyecto: { select: { nombre: true } } },
    }),
    obtenerIndicadoresChecklistSemanal(proyectosPermitidos),
    obtenerPrecioPromedioLitroCargaCombustible(),
    prisma.checklist.findMany({
      where: { tipo: "SEMANAL", fecha: { gte: inicioDeSemanaMx() }, unidad: { estatus: { not: "BAJA" }, ...filtroProyecto } },
      distinct: ["numeroEconomico"],
      select: { numeroEconomico: true },
    }),
  ]);

  // Resumen por tipo sobre las unidades permitidas que pasan el filtro elegido:
  // diario = hoy, semanal = desde el lunes (hora de México).
  const unidadesFiltradas = unidades.filter((u) => (!proyectoId || u.proyectoId === proyectoId) && (!tipoVehiculo || u.tipoVehiculo === tipoVehiculo));
  const sinDiario = new Set(sinCapturaHoy.map((u) => u.numeroEconomico));
  const conSemanal = new Set(semanalesSemana.map((c) => c.numeroEconomico));
  const realizadosDiario = unidadesFiltradas.filter((u) => !sinDiario.has(u.numeroEconomico)).length;
  const pendientesSemanal = unidadesFiltradas.filter((u) => !conSemanal.has(u.numeroEconomico)).length;

  // Quién tiene activa cada unidad en "Mi Turno" ahora mismo — se autocompleta
  // como responsable del checklist en vez de un catálogo de personal por área
  // (ver WizardDiario), porque quien hace el checklist es quien tomó la unidad,
  // no un dato administrativo aparte. Solo esa misma persona puede completar
  // su checklist (se revalida server-side en crearChecklist).
  //
  // Regla dic-2026 (src/lib/checklist-turno.ts): el diario solo se pide el día
  // en que la unidad cambia de operador en Mi Turno; «movimiento sin turno»
  // (se movió ≥ 1 km según GPS sin nadie con la unidad tomada) es una alerta,
  // aquí de los últimos 7 días con hoy. Ambos sobre las unidades del filtro.
  const economicosFiltrados = unidadesFiltradas.map((u) => u.numeroEconomico);
  const [sesionesAbiertas, identidadPropia, permitirGaleriaFotos, permitirApoyoOperador, cambiosHoy, movimientoSinTurno] = await Promise.all([
    prisma.bitacoraUsoUnidad.findMany({
      where: { numeroEconomico: { in: unidades.map((u) => u.numeroEconomico) }, fin: null },
      include: { operador: { select: { nombre: true } }, usuario: { select: { nombre: true } } },
    }),
    resolverIdentidadTurno(),
    puedeUsarGaleriaChecklist(),
    puedeIndicarApoyoOperador(),
    diasConCambioDeOperador(economicosFiltrados, inicioHoy, ahora),
    diasConMovimientoSinTurno(economicosFiltrados, new Date(inicioHoy.getTime() - 6 * 24 * 3_600_000), ahora),
  ]);
  const responsablePorUnidad = new Map(
    sesionesAbiertas.map((s) => [
      s.numeroEconomico,
      {
        nombre: s.operador?.nombre ?? s.usuario?.nombre ?? null,
        esUnoMismo: mismaIdentidad(identidadPropia, { operadorId: s.operadorId, usuarioId: s.usuarioId }),
      },
    ])
  );

  // Diarios pendientes: unidades que hoy cambiaron de operador y siguen sin
  // checklist diario. "Tomada por" = quien la tiene ahora (— si ya la liberó).
  const conCambioSinDiario = new Set(cambiosHoy.filter((c) => !c.conDiario).map((c) => c.numeroEconomico));
  const diariosPendientes = sinCapturaHoy
    .filter((u) => conCambioSinDiario.has(u.numeroEconomico))
    .map((u) => ({
      numeroEconomico: u.numeroEconomico,
      marca: u.marca,
      unidadModelo: u.unidadModelo,
      tipoVehiculo: TIPO_VEHICULO_LABEL[u.tipoVehiculo] ?? u.tipoVehiculo,
      proyectoNombre: u.proyecto?.nombre ?? null,
      responsable: responsablePorUnidad.get(u.numeroEconomico)?.nombre ?? null,
    }));
  // ?diario=XX-000 lo manda Mi Turno al cambiar de operador: abre el diario solo si de verdad está pendiente.
  const diarioUnidad = diario && conCambioSinDiario.has(diario) ? diario : undefined;

  // Movimiento sin turno agrupado por unidad, con los días como DD/MM.
  const proyectoDe = new Map(unidades.map((u) => [u.numeroEconomico, u.proyecto?.nombre ?? "Sin proyecto"]));
  const diasSinTurno = new Map<string, string[]>();
  for (const m of movimientoSinTurno) {
    diasSinTurno.set(m.numeroEconomico, [...(diasSinTurno.get(m.numeroEconomico) ?? []), `${m.dia.slice(8, 10)}/${m.dia.slice(5, 7)}`]);
  }

  const unidadesWizard = unidades.map((u) => {
    const responsable = responsablePorUnidad.get(u.numeroEconomico) ?? null;
    return {
      numeroEconomico: u.numeroEconomico,
      placas: u.placas,
      marca: u.marca,
      unidadModelo: u.unidadModelo,
      tipoVehiculo: u.tipoVehiculo,
      proyectoId: u.proyectoId,
      proyectoNombre: u.proyecto?.nombre ?? null,
      disponibilidad: u.disponibilidad,
      motivoIndisponibilidad: u.motivoIndisponibilidad ?? null,
      responsableActivo: responsable?.nombre ?? null,
      esResponsableActual: responsable?.esUnoMismo ?? false,
    };
  });

  return (
    <div className="flex flex-col gap-6 p-4 md:p-6" style={{ maxWidth: 960 }}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1
            style={{
              fontFamily: "var(--font)",
              fontSize: "var(--text-2xl)",
              fontWeight: 700,
              color: "var(--sidebar-text-active)",
            }}
          >
            Checklist
          </h1>
          <p style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-md)", color: "var(--sidebar-text)" }}>
            Inspección diaria y semanal de unidades.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ExportarChecklistModal proyectos={proyectos} />
          <Link
            href="/checklist/combustible"
            className="flex items-center gap-2 rounded-md px-4 h-10"
            style={{
              background: "var(--panel-bg)",
              color: "var(--sidebar-text-active)",
              fontFamily: "var(--font-ui)",
              fontSize: "var(--text-base)",
            }}
          >
            <Fuel size={16} /> Comparativo de combustible
          </Link>
          <Link
            href="/checklist/historial"
            className="flex items-center gap-2 rounded-md px-4 h-10"
            style={{
              background: "var(--panel-bg)",
              color: "var(--sidebar-text-active)",
              fontFamily: "var(--font-ui)",
              fontSize: "var(--text-base)",
            }}
          >
            <CalendarDays size={16} /> Historial por fecha
          </Link>
        </div>
      </div>

      <ChecklistEntrada
        unidades={unidadesWizard}
        proyectos={proyectos}
        esAdmin={esAdmin}
        fechaHoraActual={fechaHoraActual}
        permitirGaleriaFotos={permitirGaleriaFotos}
        permitirApoyoOperador={permitirApoyoOperador}
        diarioUnidad={diarioUnidad}
      />

      {diasSinTurno.size > 0 && (
        <div
          className="rounded-md px-4 py-3"
          style={{
            background: "var(--status-revision-bg)",
            fontFamily: "var(--font-ui)",
            fontSize: "var(--text-sm)",
            color: "var(--color-status-revision)",
          }}
        >
          <strong>Movimiento sin turno (últimos 7 días):</strong> {diasSinTurno.size} unidad(es) se movieron ≥ 1 km según GPS sin que nadie las tuviera tomadas en Mi Turno.
          <ul className="mt-1 list-disc pl-5">
            {[...diasSinTurno].map(([numeroEconomico, dias]) => (
              <li key={numeroEconomico}>
                {numeroEconomico} · {proyectoDe.get(numeroEconomico)} — {dias.join(", ")}
              </li>
            ))}
          </ul>
        </div>
      )}

      <form className="flex flex-wrap items-end gap-2" data-no-print>
        <div>
          <label style={{ display: "block", fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)", marginBottom: 4 }}>Proyecto</label>
          <select
            name="proyectoId"
            defaultValue={proyectoId ?? ""}
            className="rounded-md px-3"
            style={{ background: "var(--field-bg)", border: "1px solid var(--field-border)", color: "var(--field-text)", height: "var(--h-md)", fontFamily: "var(--font-ui)", fontSize: "var(--text-base)" }}
          >
            <option value="">Todos los proyectos</option>
            {proyectos.map((p) => (
              <option key={p.id} value={p.id}>{p.nombre}</option>
            ))}
          </select>
        </div>
        <div>
          <label style={{ display: "block", fontFamily: "var(--font-ui)", fontSize: "var(--text-xs)", color: "var(--sidebar-text)", marginBottom: 4 }}>Tipo de unidad</label>
          <select
            name="tipoVehiculo"
            defaultValue={tipoVehiculo ?? ""}
            className="rounded-md px-3"
            style={{ background: "var(--field-bg)", border: "1px solid var(--field-border)", color: "var(--field-text)", height: "var(--h-md)", fontFamily: "var(--font-ui)", fontSize: "var(--text-base)" }}
          >
            <option value="">Todos los tipos</option>
            {Object.entries(TIPO_VEHICULO_LABEL).map(([valor, label]) => (
              <option key={valor} value={valor}>{label}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="rounded-md px-5 h-9 font-semibold" style={{ background: "var(--color-primary)", color: "#fff", fontFamily: "var(--font-ui)", fontSize: "var(--text-base)" }}>
          Filtrar
        </button>
      </form>

      <p style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-md)", fontWeight: 600, color: "var(--sidebar-text-active)" }}>
        Total de checklists de hoy: {checklistsDiarios.length + checklistsSemanales.length + checklistsCombustible.length + checklistsReporteFalla.length}
      </p>
      <div className="flex flex-wrap gap-x-6 gap-y-1 -mt-4" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color: "var(--sidebar-text)" }}>
        <span>
          <strong style={{ color: "var(--sidebar-text-active)" }}>Diarios de hoy:</strong> {realizadosDiario} realizados · {diariosPendientes.length} pendientes por cambio de operador
        </span>
        <span>
          <strong style={{ color: "var(--sidebar-text-active)" }}>Semanales de esta semana:</strong> {unidadesFiltradas.length - pendientesSemanal} realizados · {pendientesSemanal} pendientes
        </span>
      </div>

      {/* Cada grupo se puede contraer (y "Contraer todo") para no hacer tan largo el scroll. */}
      <GrupoSecciones grupo="checklist">
        <SeccionColapsable id="indicadores" titulo="Indicadores (último checklist semanal de cada unidad)">
          <IndicadoresChecklist unidades={JSON.parse(JSON.stringify(indicadoresChecklist))} />
        </SeccionColapsable>
        <SeccionColapsable id="tomadas" titulo={`Diarios pendientes por cambio de operador (${diariosPendientes.length})`}>
          <TomadasSinChecklistLista unidades={diariosPendientes} />
        </SeccionColapsable>
        <SeccionColapsable id="diarios" titulo={`Checklists diarios de hoy (${checklistsDiarios.length})`}>
          <ChecklistLista checklists={JSON.parse(JSON.stringify(checklistsDiarios))} />
        </SeccionColapsable>
        <SeccionColapsable id="semanales" titulo={`Checklists semanales de hoy (${checklistsSemanales.length})`}>
          <ChecklistSemanalLista checklists={JSON.parse(JSON.stringify(checklistsSemanales))} />
        </SeccionColapsable>
        <SeccionColapsable id="combustible" titulo={`Checklists de carga de combustible de hoy (${checklistsCombustible.length})`}>
          <ChecklistCargaCombustibleLista checklists={JSON.parse(JSON.stringify(checklistsCombustible))} precioPromedioLitro={precioPromedioLitroCombustible} />
        </SeccionColapsable>
        <SeccionColapsable id="fallas" titulo={`Reportes de falla de hoy (${checklistsReporteFalla.length})`}>
          <ChecklistReporteFallaLista checklists={JSON.parse(JSON.stringify(checklistsReporteFalla))} />
        </SeccionColapsable>
      </GrupoSecciones>
    </div>
  );
}
