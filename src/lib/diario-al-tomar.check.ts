// Autoverificación de la regla del diario al tomar unidad. Uso: npx tsx src/lib/diario-al-tomar.check.ts
import assert from "node:assert/strict";
import { requiereDiarioAlTomar } from "./diario-al-tomar";

const ana = { operadorId: "op-ana" };
const beto = { operadorId: "op-beto" };
const cuentaCv = { usuarioId: "us-cv" };
const tomaDe = (operadorId: string | null, usuarioId: string | null = null) => ({ operadorId, usuarioId });

// Primera toma registrada de la unidad: cuenta como cambio.
assert.equal(requiereDiarioAlTomar(ana, null, false), true);
// La misma persona la vuelve a tomar (otro día o tras liberarla): no se pide.
assert.equal(requiereDiarioAlTomar(ana, tomaDe("op-ana"), false), false);
// Otra persona: se pide.
assert.equal(requiereDiarioAlTomar(beto, tomaDe("op-ana"), false), true);
// Ya hay diario hoy (lo haya hecho quien sea): no se vuelve a pedir.
assert.equal(requiereDiarioAlTomar(beto, tomaDe("op-ana"), true), false);
assert.equal(requiereDiarioAlTomar(ana, null, true), false);
// Cuenta de usuario sin operador (toma excepcional): la persona es el usuario.
assert.equal(requiereDiarioAlTomar(cuentaCv, tomaDe(null, "us-cv"), false), false);
assert.equal(requiereDiarioAlTomar(cuentaCv, tomaDe("op-ana"), false), true);
assert.equal(requiereDiarioAlTomar(ana, tomaDe(null, "us-cv"), false), true);
// Si una toma trae los dos ids, manda el operador (el COALESCE del SQL).
assert.equal(requiereDiarioAlTomar(ana, tomaDe("op-ana", "us-otro"), false), false);

console.log("diario-al-tomar.check: ok");
