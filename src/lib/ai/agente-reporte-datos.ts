// Lógica pura del agente de IA de la liga pública del reporte (/r/[token]):
// validación de la entrada, lista blanca BI sin datos personales, vistas de la
// foto y plan de consultas BI con el alcance de la foto forzado. Sin Gemini ni
// consultas a la BD (eso vive en agente-reporte.ts), para poder verificarla con
// agente-reporte.check.ts. Invariante: quien abre la liga no tiene sesión — el
// token es la única credencial —, así que nada de aquí confía en el modelo:
// todo parámetro que produce se revalida contra estas listas.
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { obtenerDataset, obtenerCampo, agregacionesDisponibles, AGREGACION_LABEL, type CampoMeta, type DatasetMeta, type TipoAgregacion, type TipoOrden } from "@/lib/bi/metadata";
import type { Filtro } from "@/lib/bi/motor-consultas";
import { fechaComparador, fechaValida } from "@/lib/bi/comparador-tipos";
import { CATEGORIA_GASTO_LABEL, ESTATUS_GASTO_LABEL } from "@/lib/categorias-gasto";
import { TIPO_VEHICULO_LABEL } from "@/lib/estatus";
import { LABEL_ESTATUS, LABEL_MOTIVO, TIPO_SINIESTRO_LABEL, ESTATUS_SINIESTRO_LABEL } from "@/lib/reportes/estatus-flota-labels";
import { SECCION_REPORTE_LABEL, seccionesVisibles, type SeccionReporteId } from "@/lib/reportes/estatus-flota-secciones";
import type { EstatusFlota, UnidadReporteItem } from "@/lib/reportes/estatus-flota";
import type { ReporteEnLinea } from "@/lib/reportes/reporte-generado";
import { parseFechaLocalMx, finDelDiaMx, ZONA_HORARIA_MX } from "@/lib/timezone";

// ───────────── Entrada de la ruta ─────────────

export const MAX_PREGUNTA = 500;
export const MAX_TURNOS_HISTORIAL = 6;
const MAX_TEXTO_TURNO = 1500;

export type TurnoHistorial = { rol: "usuario" | "agente"; texto: string };

const EntradaSchema = z.object({
  pregunta: z.string(),
  historial: z.array(z.object({ rol: z.enum(["usuario", "agente"]), texto: z.string() })).optional(),
});

/** Cuerpo de POST /api/reporte/[token]/agente (frontera de confianza). El historial se recorta a los últimos turnos en vez de rechazarse. */
export function validarEntradaAgente(body: unknown): { ok: true; pregunta: string; historial: TurnoHistorial[] } | { ok: false; error: string } {
  const p = EntradaSchema.safeParse(body);
  if (!p.success) return { ok: false, error: "Solicitud inválida: se espera { pregunta, historial? }." };
  const pregunta = p.data.pregunta.trim();
  if (!pregunta) return { ok: false, error: "Escribe una pregunta." };
  if (pregunta.length > MAX_PREGUNTA) return { ok: false, error: `La pregunta no puede pasar de ${MAX_PREGUNTA} caracteres.` };
  const historial = (p.data.historial ?? [])
    .slice(-MAX_TURNOS_HISTORIAL)
    .map((t) => ({ rol: t.rol, texto: t.texto.trim().slice(0, MAX_TEXTO_TURNO) }))
    .filter((t) => t.texto);
  return { ok: true, pregunta, historial };
}

// ───────────── Lista blanca BI (sin datos personales) ─────────────

/**
 * Datasets y campos del catálogo BI que el agente puede consultar. Fuera a
 * propósito: Operadores y Documentos de operadores (datos de personas,
 * licencias), unidades.resguardante (nombre del operador), unidades.propietario
 * (puede ser una persona), mantenimiento.descripcion (texto libre que puede
 * traer nombres), Posiciones GPS (sin índice por fecha: cada consulta recorre
 * millones de filas), Proyectos (su presupuesto anual no se usa, siempre 0) y
 * los históricos legacy. Un campo nuevo en metadata.ts no entra solo: hay que
 * agregarlo aquí.
 */
export const CAMPOS_BI_PERMITIDOS: Record<string, string[]> = {
  gasto_combinado: ["partida", "proyecto", "numeroEconomico", "mes", "dia", "costo"],
  presupuesto_partida: ["categoria", "proyecto", "mes", "montoPresupuestado", "gastoReal"],
  mantenimiento: ["categoria", "estatus", "proveedor", "servicio", "sc", "odc", "apoyoPago", "departamentoApoyo", "proyecto", "numeroEconomico", "mes", "dia", "costo"],
  combustible: ["proyecto", "numeroEconomico", "mes", "dia", "litros", "costo", "rendimientoCalculado", "rendimientoFicha", "kmRecorridos", "fuenteKm"],
  peajes: ["proveedorTag", "proyecto", "numeroEconomico", "mes", "dia", "monto"],
  unidades: [
    "numeroEconomico", "estatus", "disponibilidad", "motivoIndisponibilidad", "tipoVehiculo", "tipoCombustible", "marca", "unidadModelo", "anio",
    "origenPlaca", "proyecto", "mesAlta", "kmOficial", "rendimientoPromedio", "rendimientoReal", "brechaRendimiento", "capacidadTanqueLitros",
    "slaDisponibilidad", "disponibilidadPct", "costoTallerAbierto", "diasTallerAbierto", "checklistDiarioHoy", "checklistSemanal", "diariosPendientesSemana",
  ],
  siniestros: ["tipo", "estatus", "aseguradora", "proyecto", "numeroEconomico", "mes", "dia", "estimacionDanos", "costoArrastre", "costoReparacion"],
  seguros: ["aseguradora", "estatus", "proyecto", "numeroEconomico", "mesVencimiento", "costo"],
  checklist: ["tipo", "proyecto", "numeroEconomico", "mes", "dia", "odometro", "nivelAceite", "estadoGato", "peorLlanta"],
  tickets_rescate: ["estatus", "prioridad", "categoria", "motivo", "proyecto", "mes", "dia"],
  gps_huecos_senal: ["patronRecurrente", "proyecto", "numeroEconomico", "mes", "dia", "duracionMinutos"],
};

export function campoBIPermitido(datasetId: string, campoId: string): boolean {
  return Object.hasOwn(CAMPOS_BI_PERMITIDOS, datasetId) && CAMPOS_BI_PERMITIDOS[datasetId].includes(campoId);
}

/** Catálogo para el prompt de sistema: solo lo permitido, con los valores exactos de los campos con opciones. */
export function catalogoBIPermitido(): string {
  return Object.entries(CAMPOS_BI_PERMITIDOS)
    .map(([id, campos]) => {
      const d = obtenerDataset(id)!;
      const fecha = fechaComparador(d) ? "con fecha: acepta desde/hasta" : "estado actual, sin fecha";
      const lista = campos.map((cid) => {
        const c = obtenerCampo(d, cid)!;
        const extra = c.opciones ? ` valores: ${c.opciones.map((o) => o.valor).join(", ")}` : c.tipo === "numero" ? ` (${agregacionesDisponibles(c).join("/")})` : "";
        return `${c.id} [${c.tipo}] ${c.label}${extra}`;
      });
      return `- ${d.id} (${d.label}; ${fecha}): ${lista.join("; ")}`;
    })
    .join("\n");
}

// ───────────── Contexto de la foto ─────────────

export type ContextoAgente = {
  nombre: string;
  periodo: { desde: Date; hasta: Date };
  recalculado: boolean;
  /** null = toda la flota; [] = ningún proyecto (no se consulta BI). */
  alcanceProyectoIds: string[] | null;
  /** Bloques que muestra la página: «General» (si se incluye) y uno por proyecto. */
  bloques: Map<string, EstatusFlota>;
  /** Secciones visibles de la página que vienen en la foto. */
  secciones: SeccionReporteId[];
};

export function contextoDelReporte(r: Pick<ReporteEnLinea, "desde" | "hasta" | "recalculado" | "config" | "datos">): ContextoAgente {
  const bloques = new Map<string, EstatusFlota>();
  if (r.config.incluirGeneral) bloques.set("General", r.datos.general);
  for (const p of r.datos.porProyecto) bloques.set(p.proyectoLabel, p);
  return {
    nombre: r.config.nombre,
    periodo: { desde: r.desde, hasta: r.hasta },
    recalculado: r.recalculado,
    alcanceProyectoIds: r.config.alcanceProyectoIds,
    bloques,
    // Los indicadores del dashboard no viajan en la foto.
    secciones: seccionesVisibles(r.config.ordenSecciones, r.config.seccionesOcultas).filter((s) => s !== "indicadoresDashboard"),
  };
}

export const conConsultasBI = (ctx: Pick<ContextoAgente, "alcanceProyectoIds">) => ctx.alcanceProyectoIds === null || ctx.alcanceProyectoIds.length > 0;

// ───────────── datos_del_reporte: vistas de la foto ─────────────

const MAX_ITEMS = 50;
const lista = <T>(items: T[]) => ({ total: items.length, items: items.slice(0, MAX_ITEMS) });
const partida = (c: string) => CATEGORIA_GASTO_LABEL[c] ?? c;
const porPartida = (xs: { categoria: string; monto: number }[]) => xs.map((g) => ({ partida: partida(g.categoria), monto: g.monto }));
// Campo por campo (no `...item`): si el renglón gana un campo con nombres, no se filtra solo hacia el modelo.
const unidades = (xs: UnidadReporteItem[]) => lista(xs.map((u) => ({ numeroEconomico: u.numeroEconomico, vehiculo: u.vehiculo, proyecto: u.proyecto, detalle: u.detalle })));

/** Una sección de un bloque, solo con campos sin datos personales (fuera textos libres: descripciones y detalle del motivo). null = la sección no viene en la foto. */
export function vistaSeccion(seccion: SeccionReporteId, b: EstatusFlota): Record<string, unknown> | null {
  switch (seccion) {
    case "indicadoresDashboard":
      return null;
    case "resumenBreve":
      return { resumen: b.resumenTexto };
    case "tablaProyectos":
      return {
        filas: b.filasProyecto.map((f) => ({
          proyecto: f.proyecto,
          totalUnidades: f.totalUnidades,
          disponiblesAlCorte: f.disponiblesAlCorte,
          noDisponiblesAlCorte: f.noDisponiblesAlCorte,
          slaPromedioPct: f.slaPromedio,
          gastoPeriodo: f.gastoTotal,
          gastoPeriodoPorPartida: porPartida(f.gastoPorCategoria),
          presupuestoAnual: f.presupuestoAnual,
          gastoAcumuladoAnio: f.gastoAcumuladoAnio,
          pctPresupuestoAnual: f.pctPresupuestoAnual,
        })),
      };
    case "disponibilidad":
      return {
        slaPeriodoPct: b.slaPromedio,
        disponiblesAlCorte: b.unidadesDisponibles,
        noDisponiblesAlCorte: b.unidadesNoDisponibles,
        unidadesRegistradas: b.totalUnidades,
        porEstatus: b.porEstatus.map((e) => ({ estatus: LABEL_ESTATUS[e.estatus] ?? e.estatus, cantidad: e.cantidad })),
        noDisponiblesPorMotivo: b.porMotivo.map((m) => ({ motivo: m.motivo === "SIN_MOTIVO" ? "Sin motivo" : LABEL_MOTIVO[m.motivo], cantidad: m.cantidad })),
        cuadre: b.cuadre,
      };
    case "presupuestoPartidas":
      return {
        gastoPeriodo: b.gastoTotal,
        gastoPeriodoPorPartida: porPartida(b.gastoPorCategoria),
        gastoMesEnCurso: b.gastoTotalMes,
        gastoMesPorPartida: porPartida(b.gastoPorCategoriaMes),
        presupuestoMesEnCurso: b.presupuestoMes,
        presupuestoAnual: b.presupuestoAnual,
        gastoAcumuladoAnio: b.gastoAcumuladoAnio,
        gastoAnioPorPartida: porPartida(b.gastoPorCategoriaAnio),
        presupuestoAnualPorPartida: b.presupuestoPorPartida.map((p) => ({ partida: partida(p.categoria), presupuestoAnual: p.presupuestoAnual, ejercido: p.ejercido, pct: p.pct })),
      };
    case "mesVsMes":
      return b.mesVsMes ?? { sinDato: "No se calculó: no hay un mes completo anterior con datos." };
    case "flotaPorProyecto":
      return {
        filas: b.flotaPorProyecto.map((f) => ({
          proyecto: f.proyecto,
          total: f.total,
          porTipo: Object.fromEntries(Object.entries(f.porTipo).map(([t, n]) => [TIPO_VEHICULO_LABEL[t] ?? t, n])),
        })),
      };
    case "proximosServicios":
      return lista(b.proximosServicios.map((s) => ({ numeroEconomico: s.numeroEconomico, servicio: partida(s.categoria), fecha: s.fecha, proyecto: s.proyecto })));
    case "unidadesNoDisponibles":
      return lista(
        b.indisponibilidadDetalle.map((u) => ({
          numeroEconomico: u.numeroEconomico,
          vehiculo: u.vehiculo,
          tipoVehiculo: u.tipoVehiculo ? TIPO_VEHICULO_LABEL[u.tipoVehiculo] ?? u.tipoVehiculo : null,
          proyecto: u.proyecto,
          motivo: u.motivo === "SIN_MOTIVO" ? "Sin motivo" : LABEL_MOTIVO[u.motivo],
          tipoMantenimiento: u.tipoMantenimiento ? partida(u.tipoMantenimiento) : null,
          fechaIngresoTaller: u.fechaIngresoTaller,
          fechaEstimadaSalida: u.fechaEstimadaSalida,
          costoMantenimiento: u.costoMantenimiento,
        })),
      );
    case "siniestros":
      return {
        enPeriodo: b.siniestrosPeriodo,
        acumuladoAnio: b.siniestrosAcumuladoAnio,
        detalle: lista(
          b.siniestrosDetalle.map((s) => ({
            folio: s.folio,
            numeroEconomico: s.numeroEconomico,
            vehiculo: s.vehiculo,
            proyecto: s.proyecto,
            fecha: s.fecha,
            tipo: TIPO_SINIESTRO_LABEL[s.tipo],
            estatus: ESTATUS_SINIESTRO_LABEL[s.estatus],
            costo: s.costo,
          })),
        ),
      };
    case "ocSinPagar":
      return {
        total: b.ocSinPagar.total,
        monto: b.ocSinPagar.monto,
        scSinOdc: b.ocSinPagar.scSinOdc,
        porEstatus: b.ocSinPagar.porEstatus.map((e) => ({ estatus: ESTATUS_GASTO_LABEL[e.estatus] ?? e.estatus, cantidad: e.cantidad, monto: e.monto })),
        detalle: lista(
          b.ocSinPagar.items.map((o) => ({
            proyecto: o.proyecto,
            numeroEconomico: o.numeroEconomico,
            partida: partida(o.categoria),
            estatus: ESTATUS_GASTO_LABEL[o.estatus] ?? o.estatus,
            sc: o.sc,
            odc: o.odc,
            proveedor: o.proveedor,
            fecha: o.fecha,
            costo: o.costo,
          })),
        ),
      };
    case "apoyosComprasFinanzas": {
      const apoyos = (xs: EstatusFlota["apoyosCompras"]) =>
        lista(
          xs.map((a) => ({
            numeroEconomico: a.numeroEconomico,
            vehiculo: a.vehiculo,
            proyecto: a.proyecto,
            partida: partida(a.categoria),
            fecha: a.fecha,
            costo: a.costo,
            proveedor: a.proveedor,
            servicio: a.servicio,
            estatus: ESTATUS_GASTO_LABEL[a.estatus] ?? a.estatus,
            sc: a.sc,
            odc: a.odc,
            fechaPago: a.fechaPago,
          })),
        );
      return { totalCompras: b.totalApoyosCompras, totalFinanzas: b.totalApoyosFinanzas, compras: apoyos(b.apoyosCompras), finanzas: apoyos(b.apoyosFinanzas), sinDepartamento: apoyos(b.apoyosOtros) };
    }
    case "checklistsPendientes":
      return { diario: b.checklistDiario, semanal: b.checklistSemanal, diariosPendientes: unidades(b.checklistsPendientes.diarios), semanalesPendientes: unidades(b.checklistsPendientes.semanales) };
    case "checklistsRealizados":
      return {
        diario: b.checklistDiario,
        semanal: b.checklistSemanal,
        checklistsEnPeriodo: b.totalChecklists,
        promedioPorDia: b.checklistsPromedioDiario,
        diariosRealizados: unidades(b.checklistsRealizados.diarios),
        semanalesRealizados: unidades(b.checklistsRealizados.semanales),
      };
    case "movimientoSinTurno":
      return unidades(b.movimientoSinTurno);
    case "gpsSinMovimiento":
      return { unidadesQueSeMovieron: b.unidadesMovieron, sinMovimiento: unidades(b.gpsSinMovimiento), sinReporteGps: unidades(b.gpsSinReporte) };
    case "datosAdicionales":
      return {
        datos: b.camposExtra
          .filter((c) => campoBIPermitido(c.datasetId, c.campoId))
          .map((c) => ({ dato: `${c.datasetLabel} · ${c.campoLabel}`, periodoAcotado: c.periodoAcotado, valor: c.valorKpi, filas: c.filas, acumuladoAnio: c.acumuladoAnio, sufijo: c.sufijo })),
      };
  }
}

/** Quita los parámetros vacíos que a veces manda el modelo ("" o null) para que cuenten como omitidos. */
const sinVacios = (args: unknown) => Object.fromEntries(Object.entries((args ?? {}) as Record<string, unknown>).filter(([, v]) => v !== "" && v !== null));

const LecturaSchema = z.object({ secciones: z.array(z.string()).min(1).max(6), bloque: z.string().optional() });

export function leerDatosDelReporte(args: unknown, ctx: ContextoAgente): { ok: true; datos: Record<string, unknown>; descripcion: string } | { ok: false; error: string } {
  const p = LecturaSchema.safeParse(sinVacios(args));
  if (!p.success) return { ok: false, error: "Parámetros inválidos: secciones (de 1 a 6 ids) y bloque opcional." };
  const nombreBloque = p.data.bloque ?? [...ctx.bloques.keys()][0];
  const bloque = ctx.bloques.get(nombreBloque);
  if (!bloque) return { ok: false, error: `Bloque desconocido. Disponibles: ${[...ctx.bloques.keys()].join(", ")}.` };
  const fuera = p.data.secciones.filter((s) => !ctx.secciones.includes(s as SeccionReporteId));
  if (fuera.length > 0) return { ok: false, error: `Secciones que este reporte no muestra: ${fuera.join(", ")}.` };
  const secciones = p.data.secciones as SeccionReporteId[];
  return {
    ok: true,
    datos: {
      fuente: "Foto del reporte",
      periodo: `${diaMx(ctx.periodo.desde)} a ${diaMx(ctx.periodo.hasta)}`,
      bloque: nombreBloque,
      secciones: Object.fromEntries(secciones.map((s) => [s, { titulo: SECCION_REPORTE_LABEL[s], datos: vistaSeccion(s, bloque) }])),
    },
    descripcion: `Foto del reporte · ${nombreBloque}: ${secciones.map((s) => SECCION_REPORTE_LABEL[s]).join("; ")}`,
  };
}

// ───────────── consultar_bi: plan con alcance forzado ─────────────

const ConsultaBISchema = z.object({
  dataset: z.string(),
  agrupar_por: z.string(),
  metrica: z.string(),
  agregacion: z.enum(["conteo", "suma", "promedio"]),
  desglose: z.string().optional(),
  comparar_con: z.string().optional(),
  filtros: z.array(z.object({ campo: z.string(), valores: z.array(z.string().max(120)).min(1).max(30) })).max(6).optional(),
  desde: z.string().optional(),
  hasta: z.string().optional(),
  orden: z.enum(["valor_desc", "valor_asc", "dimension"]).optional(),
});

export type PlanConsultaBI = {
  dataset: DatasetMeta;
  campoX: CampoMeta;
  campoY: CampoMeta;
  agregacion: TipoAgregacion;
  campoSplit?: CampoMeta;
  campoMeta?: CampoMeta;
  filtros: Filtro[];
  orden: TipoOrden;
  /** Alcance de la foto (siempre) y rango de fechas — va aparte de `filtros`, que solo pueden acotar más. */
  condicion: Prisma.Sql;
  /** Llave de caché del alcance + rango ya resueltos (ver cachearConsultaBI). */
  llave: string;
  periodo: string;
  descripcion: string;
};

const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** El modelo a veces filtra por la etiqueta («Gasolina») en vez del valor («GASOLINA»). */
function valorDeOpcion(campo: CampoMeta, valor: string): string {
  const opcion = campo.opciones?.find((o) => normalizar(o.valor) === normalizar(valor) || normalizar(o.label) === normalizar(valor));
  return opcion?.valor ?? valor;
}

/**
 * Valida los parámetros que propuso el modelo contra CAMPOS_BI_PERMITIDOS y
 * arma la condición con el alcance de la foto FORZADO: el modelo no elige
 * proyectos (un filtro «proyecto» solo acota dentro del alcance) y con alcance
 * [] no hay plan, así que no se consulta nada.
 */
export function planearConsultaBI(args: unknown, ctx: Pick<ContextoAgente, "alcanceProyectoIds" | "periodo">): { ok: true; plan: PlanConsultaBI } | { ok: false; error: string } {
  const error = (e: string) => ({ ok: false as const, error: e });
  if (!conConsultasBI(ctx)) return error("Este reporte no tiene proyectos en su alcance: no se pueden hacer consultas BI.");
  const p = ConsultaBISchema.safeParse(sinVacios(args));
  if (!p.success) return error("Parámetros inválidos para consultar_bi.");
  const a = p.data;

  const dataset = Object.hasOwn(CAMPOS_BI_PERMITIDOS, a.dataset) ? obtenerDataset(a.dataset) : undefined;
  if (!dataset) return error(`Dataset no permitido: «${a.dataset}».`);
  const campo = (id: string) => (campoBIPermitido(dataset.id, id) ? obtenerCampo(dataset, id) : undefined);
  const campoX = campo(a.agrupar_por);
  const campoY = campo(a.metrica);
  if (!campoX || !campoY) return error(`Campo no permitido en «${dataset.id}»; usa solo los del catálogo.`);
  // En conteo la métrica no se usa (COUNT(*)), así que cualquier campo permitido sirve.
  if (a.agregacion !== "conteo" && !agregacionesDisponibles(campoY).includes(a.agregacion)) {
    return error(`«${a.agregacion}» no aplica a «${campoY.id}»; permitidas: ${agregacionesDisponibles(campoY).join(", ")}.`);
  }
  const campoSplit = a.desglose ? campo(a.desglose) : undefined;
  if (a.desglose && (!campoSplit || campoSplit.id === campoX.id)) return error("«desglose» debe ser otro campo permitido del mismo dataset.");
  const campoMeta = a.comparar_con ? campo(a.comparar_con) : undefined;
  if (a.comparar_con && (!campoMeta || a.agregacion !== "suma" || !agregacionesDisponibles(campoY).includes("suma") || !agregacionesDisponibles(campoMeta).includes("suma"))) {
    return error("«comparar_con» requiere agregacion=suma y dos campos numéricos que se puedan sumar.");
  }
  if (campoSplit && campoMeta) return error("Usa «desglose» o «comparar_con», no ambos.");

  const filtros: Filtro[] = [];
  for (const f of a.filtros ?? []) {
    const c = campo(f.campo);
    if (!c) return error(`No se puede filtrar por «${f.campo}» en «${dataset.id}».`);
    filtros.push({ campoId: c.id, valores: f.valores.map((v) => valorDeOpcion(c, v)) });
  }

  const condiciones: Prisma.Sql[] = [];
  let llave = "ALL";
  if (ctx.alcanceProyectoIds !== null) {
    condiciones.push(Prisma.sql`${Prisma.raw(dataset.proyectoScopeExpr)} IN (${Prisma.join(ctx.alcanceProyectoIds)})`);
    llave = [...ctx.alcanceProyectoIds].sort().join(",");
  }
  const fechaExpr = fechaComparador(dataset);
  let periodo = "dato actual (sin fecha)";
  if (fechaExpr) {
    if ((a.desde && !fechaValida(a.desde)) || (a.hasta && !fechaValida(a.hasta))) return error("Fechas inválidas: usa AAAA-MM-DD.");
    const desde = a.desde ? parseFechaLocalMx(a.desde)! : ctx.periodo.desde;
    const hasta = a.hasta ? finDelDiaMx(a.hasta)! : ctx.periodo.hasta;
    if (desde > hasta) return error("«desde» debe ser anterior o igual a «hasta».");
    condiciones.push(Prisma.sql`${Prisma.raw(fechaExpr)} BETWEEN ${desde} AND ${hasta}`);
    llave += `|${desde.toISOString()}..${hasta.toISOString()}`;
    periodo = `${diaMx(desde)} a ${diaMx(hasta)}`;
  }

  const medida = a.agregacion === "conteo" ? "N° de registros" : `${campoY.label} (${AGREGACION_LABEL[a.agregacion]})`;
  const detalle = `${campoSplit ? ` y ${campoSplit.label}` : ""}${campoMeta ? ` contra ${campoMeta.label}` : ""}${filtros.length > 0 ? " (filtrado)" : ""}`;
  return {
    ok: true,
    plan: {
      dataset,
      campoX,
      campoY,
      agregacion: a.agregacion,
      campoSplit,
      campoMeta,
      filtros,
      orden: a.orden ?? (campoX.tipo === "fecha_mes" || campoX.tipo === "fecha_dia" ? "dimension" : "valor_desc"),
      condicion: condiciones.length > 0 ? Prisma.join(condiciones, " AND ") : Prisma.empty,
      llave,
      periodo,
      descripcion: `Consulta en vivo · ${dataset.label}: ${medida} por ${campoX.label}${detalle} · ${periodo}`,
    },
  };
}

// ───────────── Formato para el modelo ─────────────

const FMT_DIA_MX = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA_HORARIA_MX, year: "numeric", month: "2-digit", day: "2-digit" });

/** "AAAA-MM-DD" del día en México. */
export const diaMx = (d: Date) => FMT_DIA_MX.format(d);

/** Objeto listo para el modelo: fechas como día de México (no ISO en UTC, que se lee como otro día). */
export function aJsonPlano(valor: unknown): Record<string, unknown> {
  return JSON.parse(
    JSON.stringify(valor, function (this: Record<string, unknown>, k, v) {
      return this[k] instanceof Date ? diaMx(this[k] as Date) : v;
    }),
  );
}

/** Totales ya calculados para que el modelo no haga cuentas: suma solo en conteo/suma (sumar promedios no significa nada). */
export function resumirValores(valores: number[], agregacion: TipoAgregacion): { total?: number; mediana: number | null; minimo: number | null; maximo: number | null } {
  const orden = [...valores].sort((x, y) => x - y);
  const n = orden.length;
  const mediana = n === 0 ? null : n % 2 === 1 ? orden[(n - 1) / 2] : (orden[n / 2 - 1] + orden[n / 2]) / 2;
  const base = { mediana, minimo: n ? orden[0] : null, maximo: n ? orden[n - 1] : null };
  return agregacion === "promedio" ? base : { total: valores.reduce((s, v) => s + v, 0), ...base };
}
