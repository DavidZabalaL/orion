// Catálogo del Asistente de cruces (pestaña "Asistente" de Dashboards): las
// métricas en lenguaje de negocio que el usuario palomea en el paso 2, ya
// traducidas a métricas del Comparador. No ejecuta nada: el servidor revalida
// cada dataset/campo/agregación/filtro con validarConfigComparador.
import type { MetricaComparador, MetricaBIComparador, AtajoPeriodo } from "@/lib/bi/comparador-tipos";
import type { ReglaColorColumna } from "@/lib/bi/reglas-color";

export type GrupoMetricaAsistente = "Costos" | "Operación" | "Cruces";

export type MetricaAsistente = {
  id: string;
  grupo: GrupoMetricaAsistente;
  descripcion: string;
  metrica: MetricaComparador;
  /** Para el semáforo por defecto (contra el promedio de la columna). Sin valor = sin color. */
  mejorSi?: "alto" | "bajo";
  /** La fuente no tiene número económico: solo sirve con filas por proyecto. */
  soloProyecto?: boolean;
};

const bi = (datasetId: string, campoId: string, agregacion: MetricaBIComparador["agregacion"], filtros: MetricaBIComparador["filtros"] = []): MetricaBIComparador => ({
  tipo: "bi",
  datasetId,
  campoId,
  agregacion,
  filtros,
});

const CATEGORIAS_MANTENIMIENTO = ["MANTENIMIENTO_PREVENTIVO", "MANTENIMIENTO_CORRECTIVO", "LLANTAS", "REFACCIONES", "CONSUMIBLES"];

export const METRICAS_ASISTENTE: MetricaAsistente[] = [
  // ── Costos ──
  { id: "gasto_total", grupo: "Costos", descripcion: "Combustible + casetas + mantenimiento y demás gastos.", mejorSi: "bajo", metrica: { ...bi("gasto_combinado", "costo", "suma"), nombre: "Gasto total" } },
  { id: "gasto_combustible", grupo: "Costos", descripcion: "Importe de las cargas de combustible.", mejorSi: "bajo", metrica: { ...bi("combustible", "costo", "suma"), nombre: "Gasto en combustible" } },
  { id: "casetas", grupo: "Costos", descripcion: "Cruces de TAG / peajes.", mejorSi: "bajo", metrica: { ...bi("peajes", "monto", "suma"), nombre: "Casetas" } },
  {
    id: "mantenimiento",
    grupo: "Costos",
    descripcion: "Preventivo, correctivo, llantas, refacciones y consumibles.",
    mejorSi: "bajo",
    metrica: { ...bi("gasto_combinado", "costo", "suma", [{ campoId: "partida", valores: CATEGORIAS_MANTENIMIENTO }]), nombre: "Mantenimiento" },
  },
  // ── Operación ──
  { id: "litros", grupo: "Operación", descripcion: "Litros cargados.", metrica: { ...bi("combustible", "litros", "suma"), nombre: "Litros" } },
  { id: "km_recorridos", grupo: "Operación", descripcion: "Km entre cargas de combustible (GPS o captura).", metrica: { ...bi("combustible", "kmRecorridos", "suma"), nombre: "Km recorridos" } },
  { id: "rendimiento_real", grupo: "Operación", descripcion: "Promedio de km/L por carga.", mejorSi: "alto", metrica: { ...bi("combustible", "rendimientoCalculado", "promedio"), nombre: "Rendimiento real" } },
  { id: "disponibilidad", grupo: "Operación", descripcion: "% del tiempo que la unidad estuvo disponible.", mejorSi: "alto", metrica: { tipo: "sla", nombre: "Disponibilidad" } },
  // Sin semáforo: desde dic-2026 el diario solo se pide al cambiar de operador, así que más diarios no es mejor.
  { id: "checklists", grupo: "Operación", descripcion: "Checklists diarios realizados (se piden al cambiar de operador en Mi Turno).", metrica: { ...bi("checklist", "tipo", "conteo", [{ campoId: "tipo", valores: ["DIARIO"] }]), nombre: "Checklists diarios" } },
  { id: "checklists_semanales", grupo: "Operación", descripcion: "Checklists semanales realizados.", mejorSi: "alto", metrica: { ...bi("checklist", "tipo", "conteo", [{ campoId: "tipo", valores: ["SEMANAL"] }]), nombre: "Checklists semanales" } },
  { id: "siniestros", grupo: "Operación", descripcion: "Siniestros registrados.", mejorSi: "bajo", metrica: { ...bi("siniestros", "numeroEconomico", "conteo"), nombre: "Siniestros" } },
  // ── Cruces (cociente entre dos fuentes) ──
  {
    id: "costo_km",
    grupo: "Cruces",
    descripcion: "Gasto total ÷ km recorridos.",
    mejorSi: "bajo",
    metrica: { tipo: "cociente", nombre: "Costo por km", numerador: bi("gasto_combinado", "costo", "suma"), denominador: bi("combustible", "kmRecorridos", "suma"), sufijo: " MXN/km" },
  },
  {
    id: "precio_litro",
    grupo: "Cruces",
    descripcion: "Gasto en combustible ÷ litros.",
    mejorSi: "bajo",
    metrica: { tipo: "cociente", nombre: "Precio por litro", numerador: bi("combustible", "costo", "suma"), denominador: bi("combustible", "litros", "suma"), sufijo: " MXN/L" },
  },
  {
    id: "rendimiento_vs_ficha",
    grupo: "Cruces",
    descripcion: "Rendimiento real como % del de ficha técnica (100% = igual a la ficha).",
    mejorSi: "alto",
    metrica: {
      tipo: "cociente",
      nombre: "Rendimiento vs ficha",
      numerador: bi("combustible", "rendimientoCalculado", "promedio"),
      denominador: bi("combustible", "rendimientoFicha", "promedio"),
      factor: 100,
      sufijo: "%",
    },
  },
  {
    id: "presupuesto_ejercido",
    grupo: "Cruces",
    descripcion: "Gasto real ÷ presupuesto autorizado del proyecto.",
    mejorSi: "bajo",
    soloProyecto: true,
    metrica: {
      tipo: "cociente",
      nombre: "Presupuesto ejercido",
      numerador: bi("presupuesto_partida", "gastoReal", "suma"),
      denominador: bi("presupuesto_partida", "montoPresupuestado", "suma"),
      factor: 100,
      sufijo: "%",
    },
  },
];

export function obtenerMetricaAsistente(id: string): MetricaAsistente | undefined {
  return METRICAS_ASISTENTE.find((m) => m.id === id);
}

export type FilasAsistente = "proyecto" | "unidad";

export type PreguntaArmada = {
  pregunta: string;
  filas: FilasAsistente;
  metricas: string[];
  periodo: AtajoPeriodo;
  /** Segundo periodo a comparar (atajo relativo al primero o absoluto). */
  compararContra?: AtajoPeriodo;
};

export const PREGUNTAS_ARMADAS: PreguntaArmada[] = [
  { pregunta: "¿Cuánto me cuesta cada unidad?", filas: "unidad", metricas: ["gasto_total", "km_recorridos", "costo_km"], periodo: "mes_anterior" },
  { pregunta: "¿Qué unidades rinden menos que su ficha?", filas: "unidad", metricas: ["rendimiento_real", "rendimiento_vs_ficha", "litros"], periodo: "mes_anterior" },
  { pregunta: "Gasto contra presupuesto por proyecto", filas: "proyecto", metricas: ["gasto_total", "presupuesto_ejercido"], periodo: "anio_actual" },
  { pregunta: "¿Cómo va este mes contra el anterior?", filas: "proyecto", metricas: ["gasto_total", "gasto_combustible", "casetas", "disponibilidad"], periodo: "mes_actual", compararContra: "periodo_anterior" },
  { pregunta: "Disponibilidad, checklists y siniestros por proyecto", filas: "proyecto", metricas: ["disponibilidad", "checklists", "checklists_semanales", "siniestros"], periodo: "mes_anterior" },
];

const ROJO = "#dc2626";
const VERDE = "#16a34a";

/** Semáforo por defecto contra el promedio de la columna: rojo del lado malo, verde del bueno. */
export function reglasPorDefecto(m: MetricaAsistente): ReglaColorColumna[] {
  if (!m.mejorSi) return [];
  const [sobre, bajo] = m.mejorSi === "bajo" ? [ROJO, VERDE] : [VERDE, ROJO];
  return [
    { id: `${m.id}-sobre`, columna: "", operador: "sobre_promedio", color: sobre },
    { id: `${m.id}-bajo`, columna: "", operador: "bajo_promedio", color: bajo },
  ];
}
