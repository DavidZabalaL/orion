"use client";

import { useState } from "react";
import Link from "next/link";
import { Sigma, LayoutGrid, Compass, CalendarClock, MailCheck, GitCompareArrows, UserRound, Wand2 } from "lucide-react";
import { BiDashboardEditor, type VistaDashboard } from "@/components/bi/bi-dashboard-editor";
import { BiExplorer, type MetricaDisponible } from "@/components/bi/bi-explorer";
import { Comparador } from "@/components/bi/comparador";
import { AsistenteCruce, type UnidadSeleccionable } from "@/components/bi/asistente-cruce";
import type { VistaAsistente } from "@/app/(app)/dashboards/asistente-actions";
import type { ComparacionGuardadaVista } from "@/app/(app)/dashboards/comparador-actions";
import type { ProyectoDisponible } from "@/components/bi/selectores-combinacion";
import { ExportRegistryProvider } from "@/components/dashboard/ExportRegistryContext";
import { EstatusFlotaModal } from "@/components/dashboard/EstatusFlotaModal";
import type { ConfigEstatusFlotaProgramado } from "@/app/(app)/dashboards/actions";

const TABS = [
  { id: "asistente", label: "Arma tu tabla", icon: Wand2 },
  { id: "propios", label: "Mis dashboards", icon: LayoutGrid },
  { id: "mis-reportes", label: "Mis reportes", icon: UserRound },
  { id: "explorador", label: "Explorador libre", icon: Compass },
  { id: "comparador", label: "Comparador", icon: GitCompareArrows },
] as const;
type TabId = (typeof TABS)[number]["id"];

const DESCRIPCION_TAB: Record<TabId, string> = {
  asistente: "Elige de quién, contra qué y qué periodo; Orión arma la tabla.",
  propios: "Guarda tus propias vistas con las combinaciones que más uses.",
  "mis-reportes": "Tus reportes personales: solo tú los ves y los editas.",
  explorador: "Combina cualquier dimensión con cualquier métrica, pregunta en lenguaje natural, o pide un resumen automático.",
  comparador: "Compara varias métricas entre 2 y 4 periodos, en total o desglosadas por proyecto o unidad.",
};

/**
 * Antes eran dos pantallas separadas (/dashboards con la cuadrícula de
 * widgets guardados, /reportes/bi con el explorador ad-hoc) sobre el mismo
 * motor (/api/bi/query) — se unifican aquí como pestañas de una sola
 * pantalla, bajo el permiso "M".
 */
export function DashboardsUnificado({
  vistas,
  misVistas,
  puedeEditar,
  proyectosDisponibles,
  rolesDisponibles = [],
  metricasDisponibles,
  tabInicial,
  configuracionesEstatusFlota,
  abrirEstatusFlota = false,
  programadoEstatusFlota,
  comparacionesGuardadas,
  unidadesDisponibles,
  vistasAsistente,
}: {
  vistas: VistaDashboard[];
  /** Vistas privadas del usuario actual (pestaña "Mis reportes"). */
  misVistas: VistaDashboard[];
  puedeEditar: boolean;
  proyectosDisponibles: ProyectoDisponible[];
  rolesDisponibles?: { id: string; nombre: string }[];
  metricasDisponibles: MetricaDisponible[];
  tabInicial: TabId;
  configuracionesEstatusFlota: ConfigEstatusFlotaProgramado[];
  /** Abre el configurador de "Estatus de flota" al cargar (botón Editar de /reportes/programados). */
  abrirEstatusFlota?: boolean;
  /** Id del programado a editar, o "nuevo" para programar uno — abre el modal en modo «Programar». */
  programadoEstatusFlota?: string;
  comparacionesGuardadas: ComparacionGuardadaVista[];
  /** Unidades (no dadas de baja) de los proyectos que el rol puede ver, para el paso «¿De quién?» del Asistente. */
  unidadesDisponibles: UnidadSeleccionable[];
  /** Vistas personales del Asistente (solo las de quien consulta). */
  vistasAsistente: VistaAsistente[];
}) {
  const [tab, setTab] = useState<TabId>(tabInicial);
  const [mostrarEstatusFlota, setMostrarEstatusFlota] = useState(abrirEstatusFlota);

  return (
    <ExportRegistryProvider>
      <div className="flex flex-col gap-6 p-4 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4" data-no-print>
          <div>
            <h1 style={{ fontFamily: "var(--font)", fontSize: "var(--text-2xl)", fontWeight: 700, color: "var(--sidebar-text-active)" }}>
              Dashboards
            </h1>
            <p style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-md)", color: "var(--sidebar-text)" }}>
              {DESCRIPCION_TAB[tab]}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/reportes/programados"
              className="flex items-center gap-1.5 rounded-md px-3 py-2"
              style={{ background: "var(--chip)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)" }}
              data-no-print
            >
              <MailCheck size={14} /> Panel de Reportes
            </Link>            <button
              onClick={() => setMostrarEstatusFlota(true)}
              className="flex items-center gap-1.5 rounded-md px-3 py-2"
              style={{ background: "var(--chip)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)" }}
              data-no-print
            >
              <CalendarClock size={14} /> Generar reporte
            </button>
            {tab === "explorador" && (
              <Link
                href="/reportes/metricas"
                className="flex items-center gap-1.5 rounded-md px-3 py-2"
                style={{ background: "var(--chip)", color: "var(--sidebar-text-active)", fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)" }}
              >
                <Sigma size={14} /> Métricas de negocio
              </Link>
            )}
          </div>
        </div>

        <div className="flex gap-1 overflow-x-auto border-b" style={{ borderColor: "var(--field-border)" }} data-no-print>
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className="flex items-center gap-2 px-4 py-2.5 whitespace-nowrap border-b-2 -mb-px transition-colors"
              style={{
                borderColor: tab === t.id ? "var(--color-primary)" : "transparent",
                color: tab === t.id ? "var(--sidebar-text-active)" : "var(--sidebar-text)",
                fontFamily: "var(--font-ui)",
                fontSize: "var(--text-base)",
                fontWeight: tab === t.id ? 600 : 400,
              }}
            >
              <t.icon size={16} />
              {t.label}
            </button>
          ))}
        </div>

        {tab === "asistente" && <AsistenteCruce proyectosDisponibles={proyectosDisponibles} unidadesDisponibles={unidadesDisponibles} vistasGuardadas={vistasAsistente} />}
        {tab === "propios" && (
          <BiDashboardEditor
            vistas={vistas}
            puedeEditar={puedeEditar}
            proyectosDisponibles={proyectosDisponibles}
            rolesDisponibles={rolesDisponibles}
          />
        )}
        {tab === "mis-reportes" && <BiDashboardEditor vistas={misVistas} puedeEditar personal proyectosDisponibles={proyectosDisponibles} />}
        {tab === "explorador" && <BiExplorer proyectosDisponibles={proyectosDisponibles} metricasDisponibles={metricasDisponibles} />}
        {tab === "comparador" && (
          <Comparador proyectosDisponibles={proyectosDisponibles} metricasDisponibles={metricasDisponibles} comparacionesGuardadas={comparacionesGuardadas} puedeEditar={puedeEditar} />
        )}

        {mostrarEstatusFlota && (
          <EstatusFlotaModal
            onClose={() => setMostrarEstatusFlota(false)}
            proyectosDisponibles={proyectosDisponibles}
            configuracionesIniciales={configuracionesEstatusFlota}
            programacionId={programadoEstatusFlota}
            puedeEditar={puedeEditar}
            vistasDashboard={vistas.map((v) => ({ id: v.id, nombre: v.nombre }))}
          />
        )}
      </div>
    </ExportRegistryProvider>
  );
}

