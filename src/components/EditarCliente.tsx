// Corrección de los datos básicos de un cliente (solo cuentas autorizadas).
import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { useApp } from "../context/AppContext";
import type { Cliente } from "../data/seed";
import type { DatosCliente } from "../lib/api";

const campo = "w-full rounded-lg border border-ash-light/50 bg-white px-3 py-2 text-sm text-ink outline-none focus:border-magenta";

const CAMPOS: { id: keyof DatosCliente; etiqueta: string; ayuda?: string }[] = [
  { id: "nombre", etiqueta: "Nombre o razón social" },
  { id: "nit", etiqueta: "NIT o documento", ayuda: "Ej.: 900123456-8" },
  { id: "regimen", etiqueta: "Régimen" },
  { id: "ciudad", etiqueta: "Ciudad" },
];

export function EditarCliente({ cliente, onCerrar }: { cliente: Cliente; onCerrar: () => void }) {
  const { editarDatosCliente } = useApp();
  const inicial: DatosCliente = { nombre: cliente.nombre, nit: cliente.nit, regimen: cliente.regimen, ciudad: cliente.ciudad };
  const [datos, setDatos] = useState<DatosCliente>(inicial);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    // Solo se envía lo que cambió: el nombre se muestra con otro formato al guardado.
    const cambios = Object.fromEntries(CAMPOS.filter((c) => datos[c.id] !== inicial[c.id]).map((c) => [c.id, datos[c.id]]));
    if (!Object.keys(cambios).length) return onCerrar();
    setGuardando(true);
    const r = await editarDatosCliente(cliente.id, cambios as unknown as DatosCliente);
    setGuardando(false);
    if (r.ok) onCerrar();
    else setError(r.error ?? "No se pudieron guardar los datos.");
  }

  return (
    <form onSubmit={guardar} className="mt-5 grid gap-3 rounded-xl border border-magenta/25 bg-white/70 p-4 sm:grid-cols-2">
      {CAMPOS.map((c, i) => (
        <label key={c.id} className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-ink">{c.etiqueta}</span>
          <input
            autoFocus={i === 1}
            value={datos[c.id]}
            onChange={(e) => setDatos({ ...datos, [c.id]: e.target.value })}
            placeholder={c.ayuda}
            className={campo}
          />
        </label>
      ))}
      {error && (
        <p role="alert" className="text-xs text-folio-red sm:col-span-2">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2 sm:col-span-2">
        <button type="button" onClick={onCerrar} className="rounded-full border border-ink/15 px-4 py-2 text-xs font-semibold text-ink hover:bg-ink/5">
          Cancelar
        </button>
        <button
          type="submit"
          disabled={guardando}
          className="flex items-center gap-1.5 rounded-full bg-magenta px-4 py-2 text-xs font-semibold text-white hover:bg-magenta-deep disabled:opacity-60"
        >
          {guardando && <Loader2 size={12} className="animate-spin" />} Guardar datos
        </button>
      </div>
    </form>
  );
}
