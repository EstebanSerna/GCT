// Archivos de una tarea: ver, descargar, adjuntar y quitar.
import { useState } from "react";
import { Download, Loader2, Paperclip, X } from "lucide-react";
import { useApp } from "../context/AppContext";
import { api, type ApiArchivoTarea, type ApiTarea } from "../lib/api";
import { ARCHIVOS_ACEPTADOS, MAX_BYTES_ARCHIVO, tamanoLegible } from "../lib/tareas";
import { formatoNombre } from "../lib/texto";

export function ArchivosTarea({ tarea }: { tarea: ApiTarea }) {
  const { adjuntarATarea, quitarArchivoTarea } = useApp();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function adjuntar(archivos: File[]) {
    setError(null);
    setOcupado("subiendo");
    const fallos: string[] = [];
    for (const archivo of archivos) {
      if (archivo.size > MAX_BYTES_ARCHIVO) {
        fallos.push(`${archivo.name}: pesa más de 15 MB.`);
        continue;
      }
      const resultado = await adjuntarATarea(tarea.id, archivo);
      if (!resultado.ok) fallos.push(`${archivo.name}: ${resultado.error}`);
    }
    setOcupado(null);
    if (fallos.length) setError(fallos.join(" "));
  }

  async function descargar(archivo: ApiArchivoTarea) {
    setError(null);
    setOcupado(archivo.id);
    try {
      const { url } = await api.urlArchivoTarea(tarea.id, archivo.id);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      setError("No se pudo abrir el archivo. Intenta de nuevo.");
    } finally {
      setOcupado(null);
    }
  }

  async function quitar(archivo: ApiArchivoTarea) {
    if (!window.confirm(`¿Quitar “${archivo.nombreArchivo}” de la tarea? Queda guardado entre los documentos archivados del cliente.`)) return;
    setError(null);
    setOcupado(archivo.id);
    const resultado = await quitarArchivoTarea(tarea.id, archivo.id);
    setOcupado(null);
    if (!resultado.ok) setError(resultado.error ?? "No se pudo quitar el archivo.");
  }

  return (
    <div className="flex flex-col items-start gap-1.5">
      {tarea.archivos.map((a) => (
        <div key={a.id} className="flex max-w-full items-center gap-1">
          <button
            type="button"
            onClick={() => descargar(a)}
            disabled={ocupado !== null}
            title={a.subidoPorNombre ? `Subido por ${formatoNombre(a.subidoPorNombre)}` : undefined}
            className="flex min-w-0 items-center gap-1.5 rounded-md bg-ink/5 px-2 py-1 text-xs text-ink/80 transition-colors hover:bg-ink/10 hover:text-ink disabled:opacity-60"
          >
            {ocupado === a.id ? <Loader2 size={11} className="shrink-0 animate-spin" /> : <Download size={11} className="shrink-0" />}
            <span className="max-w-[220px] truncate">{a.nombreArchivo}</span>
            <span className="shrink-0 text-ink/40">{tamanoLegible(a.tamanoBytes)}</span>
          </button>
          {a.puedeQuitar && (
            <button
              type="button"
              onClick={() => quitar(a)}
              disabled={ocupado !== null}
              aria-label={`Quitar ${a.nombreArchivo}`}
              className="rounded p-1 text-ash hover:text-folio-red disabled:opacity-60"
            >
              <X size={12} />
            </button>
          )}
        </div>
      ))}
      {tarea.estado !== "cancelada" && (
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-ink/15 bg-white/80 px-3 py-1 text-xs font-medium text-ink/80 hover:border-magenta/40 hover:text-magenta-deep">
          {ocupado === "subiendo" ? <Loader2 size={12} className="animate-spin" /> : <Paperclip size={12} />}
          {ocupado === "subiendo" ? "Subiendo…" : "Adjuntar archivo"}
          <input
            type="file"
            multiple
            accept={ARCHIVOS_ACEPTADOS}
            disabled={ocupado !== null}
            className="sr-only"
            onChange={(e) => {
              const elegidos = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (elegidos.length) void adjuntar(elegidos);
            }}
          />
        </label>
      )}
      {error && (
        <p role="alert" className="text-xs text-folio-red">
          {error}
        </p>
      )}
    </div>
  );
}
