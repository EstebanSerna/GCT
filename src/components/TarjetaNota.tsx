// Una nota de un cliente y lo que se puede hacer con ella.
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Archive, ArchiveRestore, Bell, Check, History, Mail, Pencil, Pin, RotateCcw } from "lucide-react";
import { useApp } from "../context/AppContext";
import { ACCION_EVENTO, apiNotas, cuandoEs, enlaceCorreo, ESTADO_ALERTA, REPETICIONES, TEMAS, type AccionNota, type EventoNota, type Nota } from "../lib/notas";
import { formatoFechaCorta } from "../lib/obligaciones";
import { fechaHora, MINIMO_RETROALIMENTACION } from "../lib/tareas";
import { formatoNombre } from "../lib/texto";
import { Boton, entrada } from "../pages/contabilidad/ui";
import { FormularioNota } from "./FormularioNota";

const chip = "rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide";
const boton =
  "inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-white/80 px-3 py-1 text-xs font-semibold text-ink/80 hover:border-magenta/40 hover:text-magenta-deep disabled:opacity-50";

export function TarjetaNota({ nota, mostrarCliente = false, onCambio }: { nota: Nota; mostrarCliente?: boolean; onCambio?: () => void }) {
  const { accionNota, correoAutomatico } = useApp();
  const [editando, setEditando] = useState(false);
  const [atendiendo, setAtendiendo] = useState(false);
  const [comentario, setComentario] = useState("");
  const [ocupado, setOcupado] = useState<AccionNota | null>(null);
  const [mensaje, setMensaje] = useState<{ texto: string; error: boolean } | null>(null);
  const [eventos, setEventos] = useState<EventoNota[] | null>(null);
  const a = nota.alerta;

  async function hacer(accion: AccionNota, extra?: { comentario?: string; fecha?: string }, exito?: string) {
    setMensaje(null);
    setOcupado(accion);
    const r = await accionNota(nota.id, accion, extra);
    setOcupado(null);
    if (!r.ok) {
      setMensaje({ texto: r.error ?? "No se pudo completar.", error: true });
      return false;
    }
    if (exito) setMensaje({ texto: exito, error: false });
    setEventos(null);
    onCambio?.();
    return true;
  }

  async function atender(e: FormEvent) {
    e.preventDefault();
    if (!a) return;
    const siguiente = a.repite === "no" ? undefined : "Atendida. Quedó programada la del siguiente periodo.";
    if (await hacer("atender", { comentario, fecha: a.fecha }, siguiente)) {
      setAtendiendo(false);
      setComentario("");
    }
  }

  async function verHistorial() {
    if (eventos) return setEventos(null);
    try {
      setEventos((await apiNotas.historial(nota.id)).eventos);
    } catch {
      setMensaje({ texto: "No se pudo cargar el historial.", error: true });
    }
  }

  if (editando) {
    return (
      <FormularioNota
        clienteId={nota.clienteId}
        nota={nota}
        onCerrar={() => {
          setEditando(false);
          setEventos(null);
        }}
      />
    );
  }

  const vencida = a?.estado === "vencida" && !nota.archivada;
  return (
    <article
      className={`rounded-xl border p-4 ${vencida ? "border-folio-red/40 bg-folio-red/5" : nota.destacada ? "border-magenta/30 bg-magenta/5" : "border-ink/10 bg-white/60"}`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {a && !nota.archivada && <span className={`${chip} ${ESTADO_ALERTA[a.estado].chip}`}>{ESTADO_ALERTA[a.estado].label}</span>}
        {nota.destacada && (
          <span className={`${chip} inline-flex items-center gap-1 border-magenta/30 bg-white/60 text-magenta-deep`}>
            <Pin size={9} /> Tener presente
          </span>
        )}
        <span className={`${chip} border-ink/10 text-ash`}>{TEMAS[nota.tema] ?? nota.tema}</span>
        {nota.archivada && <span className={`${chip} border-ink/15 bg-ink/5 text-ash`}>Archivada</span>}
      </div>
      {mostrarCliente && (
        <Link to={`/contabilidad/${nota.clienteId}/notas`} className="mt-2 block text-xs font-medium text-magenta-deep hover:underline">
          {nota.clienteNombre}
        </Link>
      )}
      <h3 className="mt-1.5 break-words font-display text-base font-semibold text-ink">{nota.titulo}</h3>
      {nota.detalle && <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-ink/80">{nota.detalle}</p>}

      {a && (
        <div className="mt-2.5 text-xs text-ash">
          <p className="flex items-start gap-1.5">
            <Bell size={12} className="mt-0.5 shrink-0" />
            <span>
              <strong className={vencida ? "text-folio-red" : "text-ink"}>{formatoFechaCorta(a.fecha)}</strong>
              {a.estado !== "atendida" && <> · {cuandoEs(a.fecha)}</>}
              {a.repite !== "no" && <> · {REPETICIONES[a.repite].toLowerCase()}</>}
              {a.avisarA.length > 0 ? <> · Avisa a {a.avisarA.map((p) => p.nombre).join(", ")}</> : <> · Sin personas activas: el aviso va a gerencia</>}
            </span>
          </p>
          {a.ultimoAviso && <p className="ml-[18px] mt-0.5">Último correo enviado: {fechaHora(a.ultimoAviso)}</p>}
        </div>
      )}
      {nota.ultimaAtencion && (
        <p className="mt-2 rounded-lg bg-folio-green/5 px-3 py-2 text-xs text-ink/80">
          <strong className="text-folio-green">Atendida</strong>
          {nota.ultimaAtencion.fecha && <> la del {formatoFechaCorta(nota.ultimaAtencion.fecha)}</>}
          {nota.ultimaAtencion.por && <> por {nota.ultimaAtencion.por}</>} ({fechaHora(nota.ultimaAtencion.en)}): {nota.ultimaAtencion.detalle}
        </p>
      )}
      <p className="mt-2 text-[11px] text-ash-light">
        {nota.creadaPor ? `Escrita por ${nota.creadaPor}` : "Escrita"} · {fechaHora(nota.creadaEn)}
      </p>

      {atendiendo && a && (
        <form onSubmit={atender} className="mt-3 flex flex-col gap-2 rounded-lg border border-folio-green/30 bg-white p-3">
          <label className="text-xs font-semibold text-ink" htmlFor={`atender-${nota.id}`}>
            ¿Qué se hizo?
          </label>
          <textarea
            id={`atender-${nota.id}`}
            className={`${entrada} min-h-16`}
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
            maxLength={1000}
            autoFocus
          />
          {a.repite !== "no" && <p className="text-xs text-ash">Al guardar queda programada la alerta del siguiente periodo.</p>}
          <div className="flex justify-end gap-2">
            <Boton variante="secundario" className="px-3 py-1.5 text-xs" onClick={() => setAtendiendo(false)}>
              Cancelar
            </Boton>
            <Boton type="submit" className="px-3 py-1.5 text-xs" ocupado={ocupado === "atender"} disabled={comentario.trim().length < MINIMO_RETROALIMENTACION}>
              Guardar
            </Boton>
          </div>
        </form>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {!nota.archivada && a && a.estado !== "atendida" && !atendiendo && (
          <button type="button" className={boton} onClick={() => setAtendiendo(true)}>
            <Check size={12} /> Marcar atendida
          </button>
        )}
        {!nota.archivada && a?.estado === "atendida" && (
          <button type="button" className={boton} disabled={ocupado !== null} onClick={() => void hacer("reabrir")}>
            <RotateCcw size={12} /> Reabrir
          </button>
        )}
        {!nota.archivada && a?.estado !== "atendida" &&
          (correoAutomatico && a ? (
            <button type="button" className={boton} disabled={ocupado !== null} onClick={() => void hacer("enviar", undefined, "Correo enviado.")}>
              <Mail size={12} /> {ocupado === "enviar" ? "Enviando…" : "Enviar aviso ahora"}
            </button>
          ) : (
            <a className={boton} href={enlaceCorreo(nota)}>
              <Mail size={12} /> Enviar por correo
            </a>
          ))}
        {!nota.archivada && (
          <button type="button" className={boton} onClick={() => setEditando(true)}>
            <Pencil size={12} /> Editar
          </button>
        )}
        {nota.puedeArchivar && (
          <button type="button" className={boton} disabled={ocupado !== null} onClick={() => void hacer(nota.archivada ? "restaurar" : "archivar")}>
            {nota.archivada ? <ArchiveRestore size={12} /> : <Archive size={12} />} {nota.archivada ? "Restaurar" : "Archivar"}
          </button>
        )}
        <button type="button" className={boton} aria-expanded={eventos !== null} onClick={() => void verHistorial()}>
          <History size={12} /> Historial
        </button>
      </div>
      {mensaje && (
        <p role={mensaje.error ? "alert" : "status"} className={`mt-2 text-xs ${mensaje.error ? "text-folio-red" : "text-folio-green"}`}>
          {mensaje.texto}
        </p>
      )}
      {eventos && (
        <ul className="mt-3 flex flex-col gap-1.5 border-t border-ink/10 pt-3 text-xs text-ash">
          {eventos.map((e) => (
            <li key={e.id} className="break-words">
              <span className="font-mono text-[10px]">{fechaHora(e.creadoEn)}</span> ·{" "}
              <strong className="text-ink">{e.persona ? formatoNombre(e.persona) : "Alguien del equipo"}</strong> · {ACCION_EVENTO[e.accion] ?? e.accion}
              {e.detalle && e.accion !== "creada" && <>: {e.detalle}</>}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
