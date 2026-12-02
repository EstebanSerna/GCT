import { useEffect, useMemo, useRef, useState } from "react";
import type { ClipboardEvent, DragEvent, KeyboardEvent } from "react";
import { Building2, ClipboardList, FileText, ListPlus, Paperclip, Pencil, Plus, Reply, Send, Smile, X } from "lucide-react";
import { nombreCorto } from "../../lib/chat";
import type { ApiMensajeChat, ApiPersonaChat } from "../../lib/chat";
import { ARCHIVOS_ACEPTADOS, MAX_BYTES_ARCHIVO } from "../../lib/tareas";
import { formatoNombre } from "../../lib/texto";
import { SelectorEmoji } from "./SelectorEmoji";

// Lo que cada conversación tenía escrito al cambiar de chat.
const borradores = new Map<number, string>();

const esCelular = () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

interface Props {
  conversacionId: number;
  esGrupo: boolean;
  miembros: ApiPersonaChat[];
  yoId: number;
  respondiendo: ApiMensajeChat | null;
  editando: ApiMensajeChat | null;
  puedeCrearTareas: boolean;
  compacto?: boolean;
  alCancelar: () => void;
  alEnviar: (texto: string, menciones: number[]) => void;
  alEnviarArchivos: (archivos: File[], texto: string) => void;
  alGuardarEdicion: (texto: string) => void;
  alEscribir: () => void;
  alCompartirTarea: () => void;
  alCompartirCliente: () => void;
  alNuevaTarea: () => void;
}

export function Composer(p: Props) {
  const [texto, setTexto] = useState(() => borradores.get(p.conversacionId) ?? "");
  const [emojis, setEmojis] = useState(false);
  const [adjuntos, setAdjuntos] = useState(false);
  const [archivos, setArchivos] = useState<File[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [mencion, setMencion] = useState<{ desde: number; consulta: string } | null>(null);
  const [opcion, setOpcion] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const entrada = useRef<HTMLInputElement>(null);
  const ultimoAviso = useRef(0);

  // Al editar, el cuadro se llena con el mensaje; al terminar, vuelve al borrador.
  const editandoId = p.editando?.id;
  useEffect(() => {
    if (p.editando) {
      setTexto(p.editando.texto);
      area.current?.focus();
    } else if (editandoId !== undefined) {
      setTexto(borradores.get(p.conversacionId) ?? "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editandoId]);

  useEffect(() => {
    if (p.respondiendo) area.current?.focus();
  }, [p.respondiendo]);

  useEffect(() => {
    const a = area.current;
    if (!a) return;
    a.style.height = "auto";
    // +2 por el borde: sin eso aparecería una barra de desplazamiento de más.
    a.style.height = `${Math.min(a.scrollHeight + 2, 140)}px`;
  }, [texto]);

  const candidatos = useMemo(() => {
    if (!mencion) return [];
    const q = mencion.consulta.toLowerCase();
    const personas = p.miembros
      .filter((x) => x.id !== p.yoId)
      .filter((x) => !q || formatoNombre(x.nombre).toLowerCase().split(" ").some((w) => w.startsWith(q)))
      .slice(0, 6)
      .map((x) => ({ id: x.id, nombre: formatoNombre(x.nombre), persona: x as ApiPersonaChat | null }));
    return p.esGrupo && "todos".startsWith(q) ? [...personas.slice(0, 5), { id: 0, nombre: "todos", persona: null }] : personas;
  }, [mencion, p.miembros, p.yoId, p.esGrupo]);

  function cambiar(valor: string, cursor: number) {
    setTexto(valor);
    if (!p.editando) borradores.set(p.conversacionId, valor);
    const m = /(^|\s)@([^\s@]{0,30})$/u.exec(valor.slice(0, cursor));
    setMencion(m ? { desde: cursor - m[2].length - 1, consulta: m[2] } : null);
    setOpcion(0);
    if (valor.trim() && !p.editando && Date.now() - ultimoAviso.current > 3000) {
      ultimoAviso.current = Date.now();
      p.alEscribir();
    }
  }

  function insertar(fragmento: string) {
    const a = area.current;
    const i = a?.selectionStart ?? texto.length;
    const f = a?.selectionEnd ?? texto.length;
    const nuevo = texto.slice(0, i) + fragmento + texto.slice(f);
    cambiar(nuevo, i + fragmento.length);
    window.setTimeout(() => {
      a?.focus();
      a?.setSelectionRange(i + fragmento.length, i + fragmento.length);
    }, 0);
  }

  function elegirMencion(nombre: string) {
    if (!mencion) return;
    const a = area.current;
    const fin = a?.selectionStart ?? texto.length;
    const nuevo = `${texto.slice(0, mencion.desde)}@${nombre} ${texto.slice(fin)}`;
    const cursor = mencion.desde + nombre.length + 2;
    setMencion(null);
    cambiar(nuevo, cursor);
    window.setTimeout(() => {
      a?.focus();
      a?.setSelectionRange(cursor, cursor);
    }, 0);
  }

  function mencionadas(t: string): number[] {
    if (/(^|\s)@todos(\s|$)/iu.test(t)) return p.miembros.filter((x) => x.id !== p.yoId).map((x) => x.id);
    return p.miembros.filter((x) => x.id !== p.yoId && t.includes(`@${formatoNombre(x.nombre)}`)).map((x) => x.id);
  }

  function agregar(lista: FileList | File[] | null) {
    if (!lista) return;
    const nuevos: File[] = [];
    for (const f of Array.from(lista)) {
      if (f.size > MAX_BYTES_ARCHIVO) {
        setAviso(`“${f.name}” pesa más de 50 MB.`);
        continue;
      }
      nuevos.push(f);
    }
    if (nuevos.length) {
      setAviso(null);
      setArchivos((a) => [...a, ...nuevos].slice(0, 10));
    }
  }

  function enviar() {
    const limpio = texto.trim();
    if (p.editando) {
      if (limpio) p.alGuardarEdicion(limpio);
      return;
    }
    if (archivos.length) {
      p.alEnviarArchivos(archivos, limpio);
      setArchivos([]);
    } else if (limpio) {
      p.alEnviar(limpio, mencionadas(limpio));
    } else return;
    setTexto("");
    borradores.delete(p.conversacionId);
    setMencion(null);
  }

  function alTeclear(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (mencion && candidatos.length) {
      if (e.key === "ArrowDown") { e.preventDefault(); setOpcion((o) => (o + 1) % candidatos.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setOpcion((o) => (o - 1 + candidatos.length) % candidatos.length); return; }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); elegirMencion(candidatos[opcion].nombre); return; }
      if (e.key === "Escape") { setMencion(null); return; }
    }
    if (e.key === "Escape" && (p.respondiendo || p.editando)) { p.alCancelar(); setTexto(borradores.get(p.conversacionId) ?? ""); return; }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !esCelular()) {
      e.preventDefault();
      enviar();
    }
  }

  function alPegar(e: ClipboardEvent<HTMLTextAreaElement>) {
    const imagenes = Array.from(e.clipboardData.files);
    if (imagenes.length) {
      e.preventDefault();
      agregar(imagenes);
    }
  }

  function alSoltar(e: DragEvent) {
    e.preventDefault();
    setArrastrando(false);
    agregar(e.dataTransfer.files);
  }

  const hayAlgo = texto.trim().length > 0 || archivos.length > 0;

  return (
    <div
      className={`relative border-t border-ink/10 bg-paper-dim/60 px-3 pb-3 pt-2 ${arrastrando ? "ring-2 ring-inset ring-magenta" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setArrastrando(true); }}
      onDragLeave={() => setArrastrando(false)}
      onDrop={alSoltar}
    >
      {(p.respondiendo || p.editando) && (
        <div className="mb-2 flex items-start gap-2 rounded-lg border-l-4 border-magenta bg-white px-3 py-1.5">
          {p.editando ? <Pencil size={14} className="mt-0.5 text-magenta-deep" /> : <Reply size={14} className="mt-0.5 text-magenta-deep" />}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-magenta-deep">
              {p.editando ? "Editando mensaje" : `Respondiendo a ${p.respondiendo!.autorId === p.yoId ? "ti" : nombreCorto(p.respondiendo!.autorNombre)}`}
            </p>
            {p.respondiendo && <p className="truncate text-xs text-ash">{p.respondiendo.texto || p.respondiendo.archivo?.nombre || (p.respondiendo.tarea ? "Tarea" : p.respondiendo.cliente ? "Cliente" : "")}</p>}
          </div>
          <button type="button" onClick={() => { p.alCancelar(); if (p.editando) setTexto(borradores.get(p.conversacionId) ?? ""); }} className="rounded p-0.5 text-ash hover:bg-paper" aria-label="Cancelar"><X size={15} /></button>
        </div>
      )}

      {archivos.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {archivos.map((f, i) => (
            <div key={`${f.name}-${i}`} className="flex max-w-[14rem] items-center gap-2 rounded-lg border border-ink/10 bg-white py-1 pl-1 pr-2">
              {f.type.startsWith("image/") ? <MiniImagen archivo={f} /> : <span className="flex h-9 w-9 items-center justify-center rounded bg-magenta/10 text-magenta-deep"><FileText size={16} /></span>}
              <span className="truncate text-xs text-ink">{f.name}</span>
              <button type="button" onClick={() => setArchivos((a) => a.filter((_, j) => j !== i))} className="text-ash hover:text-ink" aria-label={`Quitar ${f.name}`}><X size={14} /></button>
            </div>
          ))}
        </div>
      )}
      {aviso && <p className="mb-1 text-xs text-folio-red">{aviso}</p>}

      {mencion && candidatos.length > 0 && (
        <ul className="absolute bottom-full left-3 z-30 mb-1 w-64 overflow-hidden rounded-xl border border-ink/10 bg-white py-1 shadow-2xl" role="listbox">
          {candidatos.map((c, i) => (
            <li key={c.id}>
              <button
                type="button"
                role="option"
                aria-selected={i === opcion}
                onMouseDown={(e) => { e.preventDefault(); elegirMencion(c.nombre); }}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm ${i === opcion ? "bg-magenta/10" : "hover:bg-paper"}`}
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-magenta/15 text-[10px] font-semibold text-magenta-deep">{c.persona ? c.persona.iniciales : "@"}</span>
                {c.persona ? c.nombre : "todos (avisar a todo el grupo)"}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-end gap-1.5">
        <div className="relative">
          <button type="button" onClick={() => { setAdjuntos((v) => !v); setEmojis(false); }} className="flex h-10 w-10 items-center justify-center rounded-full text-ash hover:bg-white hover:text-ink" aria-label="Adjuntar o compartir" title="Adjuntar o compartir">
            <Plus size={22} className={`transition-transform ${adjuntos ? "rotate-45" : ""}`} />
          </button>
          {adjuntos && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setAdjuntos(false)} aria-hidden />
              <div className="absolute bottom-12 left-0 z-30 w-60 overflow-hidden rounded-xl border border-ink/10 bg-white py-1 text-sm shadow-2xl">
                <Opcion icono={<Paperclip size={16} />} color="text-[#7A4FB5]" texto="Archivo o foto" onClick={() => { setAdjuntos(false); entrada.current?.click(); }} />
                {p.puedeCrearTareas && <Opcion icono={<ListPlus size={16} />} color="text-magenta-deep" texto="Nueva tarea" onClick={() => { setAdjuntos(false); p.alNuevaTarea(); }} />}
                <Opcion icono={<ClipboardList size={16} />} color="text-folio-amber" texto="Compartir una tarea" onClick={() => { setAdjuntos(false); p.alCompartirTarea(); }} />
                <Opcion icono={<Building2 size={16} />} color="text-folio-green" texto="Compartir un cliente" onClick={() => { setAdjuntos(false); p.alCompartirCliente(); }} />
              </div>
            </>
          )}
          <input ref={entrada} type="file" multiple accept={`${ARCHIVOS_ACEPTADOS},.gif`} className="sr-only" tabIndex={-1} onChange={(e) => { agregar(e.target.files); e.target.value = ""; }} />
        </div>

        <div className="relative">
          <button type="button" onClick={() => { setEmojis((v) => !v); setAdjuntos(false); }} className="flex h-10 w-10 items-center justify-center rounded-full text-ash hover:bg-white hover:text-ink" aria-label="Emojis" title="Emojis">
            <Smile size={22} />
          </button>
          {emojis && (
            <div className="absolute bottom-12 left-0 z-30">
              <SelectorEmoji alElegir={(e) => insertar(e)} alCerrar={() => setEmojis(false)} />
            </div>
          )}
        </div>

        <textarea
          ref={area}
          value={texto}
          rows={1}
          maxLength={4000}
          onChange={(e) => cambiar(e.target.value, e.target.selectionStart)}
          onKeyDown={alTeclear}
          onPaste={alPegar}
          onClick={(e) => cambiar(texto, e.currentTarget.selectionStart)}
          placeholder={archivos.length ? "Añade un mensaje (opcional)…" : p.editando ? "Edita tu mensaje…" : "Escribe un mensaje…"}
          className="max-h-36 min-h-10 flex-1 resize-none rounded-2xl border border-ink/10 bg-white px-4 py-2 text-[15px] leading-snug outline-none focus:border-magenta/50 focus:ring-2 focus:ring-magenta/15"
          aria-label="Mensaje"
        />

        <button
          type="button"
          onClick={enviar}
          disabled={!hayAlgo}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-magenta text-white shadow transition-colors hover:bg-magenta-deep disabled:bg-ink/20 disabled:shadow-none"
          aria-label={p.editando ? "Guardar cambios" : "Enviar"}
          title={p.editando ? "Guardar cambios" : "Enviar"}
        >
          <Send size={18} className="translate-x-px" />
        </button>
      </div>
      {!p.compacto && <p className="mt-1 hidden px-2 text-[10px] text-ash md:block">Enter envía · Shift + Enter hace un salto de línea · @ menciona a alguien · arrastra o pega archivos e imágenes</p>}
    </div>
  );
}

function Opcion({ icono, color, texto, onClick }: { icono: React.ReactNode; color: string; texto: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-ink hover:bg-paper">
      <span className={color}>{icono}</span> {texto}
    </button>
  );
}

function MiniImagen({ archivo }: { archivo: File }) {
  const [url] = useState(() => URL.createObjectURL(archivo));
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return <img src={url} alt="" className="h-9 w-9 rounded object-cover" />;
}
