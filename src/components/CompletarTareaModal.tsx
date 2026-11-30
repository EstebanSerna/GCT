import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2 } from "lucide-react";
import type { ApiTarea } from "../lib/api";
import { MINIMO_RETROALIMENTACION } from "../lib/tareas";
import { ArchivosTarea } from "./ArchivosTarea";

/** Finalizar una tarea: exige contar qué se hizo y permite adjuntar la evidencia. */
export function CompletarTareaModal({
  tarea,
  onCerrar,
  onConfirmar,
}: {
  tarea: ApiTarea;
  onCerrar: () => void;
  onConfirmar: (nota: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [nota, setNota] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const lista = nota.trim().length >= MINIMO_RETROALIMENTACION;

  useEffect(() => {
    panelRef.current?.querySelector("textarea")?.focus();
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onCerrar();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCerrar]);

  async function confirmar() {
    setError(null);
    setGuardando(true);
    const resultado = await onConfirmar(nota.trim());
    setGuardando(false);
    if (!resultado.ok) setError(resultado.error ?? "No se pudo guardar.");
  }

  // Se dibuja sobre toda la página aunque se abra desde dentro de otra ventana.
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-ink/60 px-4 backdrop-blur-sm">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="completar-tarea-titulo"
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl bg-paper p-6 shadow-2xl"
      >
        <p className="font-mono text-[11px] uppercase tracking-wider text-ash">Finalizar tarea</p>
        <h2 id="completar-tarea-titulo" className="mt-1 font-display text-lg font-semibold text-ink">
          {tarea.titulo}
        </h2>
        <p className="mt-0.5 text-xs text-magenta-deep">{tarea.clienteNombre}</p>

        <label className="mt-4 block text-sm">
          <span className="font-medium text-ink">Retroalimentación de la tarea</span>
          <textarea
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            rows={4}
            maxLength={1000}
            placeholder="Qué hiciste, cómo quedó y qué queda pendiente o debe saber gerencia"
            className="mt-1.5 w-full resize-none rounded-lg border border-ash-light/50 bg-white px-3 py-2 text-sm text-ink outline-none focus:border-magenta"
          />
          {!lista && <span className="text-xs text-ash">Escribe al menos {MINIMO_RETROALIMENTACION} caracteres para finalizar.</span>}
        </label>

        <div className="mt-3">
          <p className="mb-1 text-sm font-medium text-ink">Evidencia (opcional)</p>
          <ArchivosTarea tarea={tarea} />
        </div>

        {error && <p className="mt-2 text-xs text-folio-red">{error}</p>}

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onCerrar}
            className="flex-1 rounded-md border border-ash-light px-4 py-2.5 text-sm font-medium text-ash transition-colors hover:bg-ink/5"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={guardando || !lista}
            onClick={confirmar}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-magenta px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-magenta-deep disabled:opacity-50"
          >
            {guardando && <Loader2 size={14} className="animate-spin" />} Finalizar
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
