// El recorrido de una tarea para quien la ejecuta: Recibida → En proceso →
// Finalizada (con retroalimentación), y los comentarios de ida y vuelta.
import { useState } from "react";
import { Check, Loader2, MessageSquare, Send } from "lucide-react";
import { useApp } from "../context/AppContext";
import type { ApiTarea, EstadoTarea } from "../lib/api";
import { fechaHora, pasosDe } from "../lib/tareas";
import { formatoNombre } from "../lib/texto";
import { CompletarTareaModal } from "./CompletarTareaModal";

const principal = "rounded-full bg-magenta px-4 py-1.5 text-xs font-semibold text-white hover:bg-magenta-deep disabled:opacity-60";
const secundario = "rounded-full border border-ink/15 bg-white px-4 py-1.5 text-xs font-semibold text-ink hover:border-magenta/40 disabled:opacity-60";

export function PasosTarea({ tarea }: { tarea: ApiTarea }) {
  const { usuarioActual, actualizarTarea, impersonando } = useApp();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finalizando, setFinalizando] = useState(false);
  const esMia = usuarioActual?.dbId !== undefined && tarea.asignadoA === String(usuarioActual.dbId);

  if (tarea.estado === "cancelada") return null;

  async function pasar(estado: EstadoTarea) {
    setError(null);
    setOcupado(true);
    const r = await actualizarTarea(tarea.id, { estado });
    setOcupado(false);
    if (!r.ok) setError(r.error ?? "No se pudo actualizar la tarea.");
  }

  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1" aria-label="Avance de la tarea">
        {pasosDe(tarea).map((p, i) => (
          <li key={p.titulo} className="flex items-center gap-1.5">
            {i > 0 && <span className={`h-px w-4 ${p.hecho ? "bg-folio-green" : "bg-ink/15"}`} aria-hidden />}
            <span
              className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                p.hecho ? "bg-folio-green/15 text-folio-green" : "bg-ink/5 text-ash"
              }`}
              title={p.cuando ? fechaHora(p.cuando) : undefined}
            >
              {p.hecho && <Check size={11} />}
              {p.titulo}
              <span className="sr-only">{p.hecho ? " (hecho)" : " (pendiente)"}</span>
            </span>
          </li>
        ))}
      </ol>

      {tarea.estado === "completada" && tarea.notaCierre && (
        <p className="rounded-lg border border-folio-green/20 bg-folio-green/5 px-3 py-2 text-xs text-ink/80">
          <span className="font-semibold">Retroalimentación:</span> {tarea.notaCierre}
        </p>
      )}

      {esMia && tarea.estado !== "completada" && (
        <div className="flex flex-wrap items-center gap-2">
          {tarea.estado === "pendiente" && (
            <button type="button" disabled={ocupado} onClick={() => pasar("recibida")} className={principal}>
              Tarea recibida
            </button>
          )}
          {(tarea.estado === "pendiente" || tarea.estado === "recibida") && (
            <button type="button" disabled={ocupado} onClick={() => pasar("en_progreso")} className={tarea.estado === "recibida" ? principal : secundario}>
              En proceso
            </button>
          )}
          <button type="button" disabled={ocupado} onClick={() => setFinalizando(true)} className={tarea.estado === "en_progreso" ? principal : secundario}>
            Finalizar tarea
          </button>
          {ocupado && <Loader2 size={13} className="animate-spin text-ash" />}
          {impersonando && <span className="text-[11px] text-folio-amber">Estás viendo como otra persona: los cambios quedan a su nombre.</span>}
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-folio-red">
          {error}
        </p>
      )}

      <ComentariosTarea tarea={tarea} />

      {finalizando && (
        <CompletarTareaModal
          tarea={tarea}
          onCerrar={() => setFinalizando(false)}
          onConfirmar={async (nota) => {
            const r = await actualizarTarea(tarea.id, { estado: "completada", notaCierre: nota });
            if (r.ok) setFinalizando(false);
            return r;
          }}
        />
      )}
    </div>
  );
}

export function ComentariosTarea({ tarea }: { tarea: ApiTarea }) {
  const { comentarTarea } = useApp();
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function enviar() {
    if (texto.trim().length < 2) return;
    setError(null);
    setEnviando(true);
    const r = await comentarTarea(tarea.id, texto.trim());
    setEnviando(false);
    if (r.ok) setTexto("");
    else setError(r.error ?? "No se pudo enviar el comentario.");
  }

  const n = tarea.comentarios.length;
  return (
    <div>
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        className="flex items-center gap-1.5 text-xs font-medium text-magenta-deep hover:underline"
      >
        <MessageSquare size={12} /> {n ? `Comentarios y avances (${n})` : "Escribir un comentario o avance"}
      </button>
      {abierto && (
        <div className="mt-2 flex flex-col gap-2">
          {tarea.comentarios.map((c) => (
            <div key={c.id} className="rounded-lg bg-ink/5 px-3 py-2 text-xs">
              <p className="whitespace-pre-line text-ink">{c.texto}</p>
              <p className="mt-0.5 font-mono text-[10px] text-ash">
                {c.autor ? formatoNombre(c.autor) : "Cuenta eliminada"} · {fechaHora(c.creadoEn)}
              </p>
            </div>
          ))}
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              maxLength={1000}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              aria-label={`Comentario sobre ${tarea.titulo}`}
              placeholder="Cuenta cómo va, pregunta o responde"
              className="min-w-0 flex-1 resize-none rounded-lg border border-ash-light/50 bg-white px-3 py-2 text-xs text-ink outline-none focus:border-magenta"
            />
            <button
              type="button"
              onClick={enviar}
              disabled={enviando || texto.trim().length < 2}
              aria-label="Enviar comentario"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-white hover:bg-magenta disabled:opacity-40"
            >
              {enviando ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
            </button>
          </div>
          {error && <p className="text-xs text-folio-red">{error}</p>}
        </div>
      )}
    </div>
  );
}
