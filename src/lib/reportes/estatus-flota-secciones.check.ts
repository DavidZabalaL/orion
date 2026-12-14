// Autoverificación del saneo de secciones guardadas. Uso: npx tsx src/lib/reportes/estatus-flota-secciones.check.ts
import assert from "node:assert/strict";
import { ORDEN_SECCIONES_DEFAULT, sanearOrdenSecciones, sanearSeccionesOcultas } from "@/lib/reportes/estatus-flota-secciones";

// Orden guardado antes de dic-2026 (ids viejos): queda igual al default, con las secciones nuevas en su lugar.
const viejo = ["indicadoresDashboard", "resumen", "disponibilidadGasto", "flotaPorProyecto", "proximosServicios", "unidadesNoDisponibles", "siniestros", "apoyosComprasFinanzas", "checklistsPendientes", "checklistsRealizados", "gpsSinReporte", "gpsSinMovimiento", "datosAdicionales"];
assert.deepEqual(sanearOrdenSecciones(viejo), ORDEN_SECCIONES_DEFAULT);

// Un orden personalizado conserva lo elegido; lo nuevo entra después de su vecina.
const propio = sanearOrdenSecciones(["siniestros", "resumen", "inventada"]);
assert.equal(propio.length, ORDEN_SECCIONES_DEFAULT.length);
assert.ok(propio.indexOf("siniestros") < propio.indexOf("disponibilidad"));
assert.equal(propio[propio.indexOf("siniestros") + 1], "ocSinPagar");
assert.equal(propio[0], "resumenBreve"); // indicadoresDashboard ya no existe: se descarta de los órdenes guardados
assert.deepEqual(sanearOrdenSecciones(null), ORDEN_SECCIONES_DEFAULT);

// Ocultas: los ids viejos se traducen, salvo gpsSinReporte (no debe ocultar la lista fusionada).
assert.deepEqual(sanearSeccionesOcultas(["resumen", "gpsSinReporte", "x"]), ["disponibilidad"]);
assert.deepEqual(sanearSeccionesOcultas("nada"), []);

console.log("estatus-flota-secciones.check OK");
