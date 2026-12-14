import { OrionIcon } from "@/components/brand/orion-icon";

/** Token inválido, reemplazado o inexistente: mismo mensaje en todos los casos, sin decir cuál fue. */
export default function ReporteNoEncontrado() {
  return (
    <main className="flex flex-1 items-center justify-center p-4" style={{ background: "var(--color-bg)" }}>
      <div className="w-full max-w-sm rounded-xl p-8 text-center" style={{ background: "var(--panel-bg)", boxShadow: "var(--shadow-panel)" }}>
        <div className="mb-4 flex justify-center">
          <OrionIcon size={36} />
        </div>
        <h1 style={{ fontFamily: "var(--font)", fontSize: "var(--text-xl)", fontWeight: 700, color: "var(--sidebar-text-active)" }}>Reporte no disponible</h1>
        <p className="mt-2" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-md)", color: "var(--sidebar-text)" }}>
          La liga no es válida o ya se reemplazó por una nueva. Pide a quien te la envió la liga más reciente.
        </p>
      </div>
    </main>
  );
}
