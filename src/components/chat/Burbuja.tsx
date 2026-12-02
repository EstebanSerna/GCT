import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Building2, Check, CheckCheck, ChevronDown, ClipboardList, Copy, Download, FileText, Loader2, Pencil, Reply, SmilePlus, Trash2, ListPlus, AlertCircle } from "lucide-react";
import { useApp } from "../../context/AppContext";
import { chatApi, colorDeAutor, horaCorta, nombreCorto, tamanoArchivo, trocear } from "../../lib/chat";
import type { ApiConversacion, ApiMensajeChat, ApiPersonaChat, TarjetaCliente, TarjetaTarea } from "../../lib/chat";
import { REACCIONES_RAPIDAS } from "../../lib/emojis";
import { ESTADO_TAREA_LABEL, PRIORIDAD_INFO, hoyISO, rutaMisTareas } from "../../lib/tareas";
import { formatoFechaCorta } from "../../lib/obligaciones";
import { formatoNombre } from "../../lib/texto";
import { Avatar } from "./Avatar";
import { SelectorEmoji } from "./SelectorEmoji";

export interface MensajeLocal extends ApiMensajeChat {
  /** Mensaje que todavía se está enviando, o que no se pudo enviar. */
  local?: "enviando" | "error";
}

const ESTADO_CHIP: Record<string, string> = {
  pendiente: "bg-ink/10 text-ink",
  recibida: "bg-[#1F6FB2]/15 text-[#1F6FB2]",
  en_progreso: "bg-folio-amber/20 text-folio-amber",
  completada: "bg-folio-green/15 text-folio-green",
  cancelada: "bg-folio-red/10 text-folio-red",
};

// Las imágenes ya vistas se guardan para no pedirlas otra vez.
const imagenes = new Map<number, string>();

function ImagenChat({ id, nombre, alAbrir }: { id: number; nombre: string; alAbrir: (url: string, nombre: string) => void }) {
  const [url, setUrl] = useState<string | null>(imagenes.get(id) ?? null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (url) return;
    let vivo = true;
    chatApi
      .imagen(id)
      .then((blob) => {
        const u = URL.createObjectURL(blob);
        imagenes.set(id, u);
        if (vivo) setUrl(u);
      })
      .catch(() => vivo && setError(true));
    return () => {
      vivo = false;
    };
  }, [id, url]);
  if (error) return <p className="flex items-center gap-1.5 text-xs text-ash"><AlertCircle size={13} /> No se pudo mostrar la imagen.</p>;
  if (!url) return <div className="flex h-40 w-56 items-center justify-center rounded-lg bg-ink/5"><Loader2 size={18} className="animate-spin text-ash" /></div>;
  return (
    <button type="button" onClick={() => alAbrir(url, nombre)} className="block overflow-hidden rounded-lg">
      <img src={url} alt={nombre} className="max-h-64 max-w-full rounded-lg object-cover" style={{ minWidth: 120 }} />
    </button>
  );
}

function ArchivoChat({ m }: { m: ApiMensajeChat }) {
  const [bajando, setBajando] = useState(false);
  const a = m.archivo!;
  async function descargar() {
    setBajando(true);
    try {
      const { url } = await chatApi.urlArchivo(m.id);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      window.alert("No se pudo abrir el archivo. Intenta de nuevo.");
    } finally {
      setBajando(false);
    }
  }
  return (
    <button type="button" onClick={descargar} className="flex w-60 max-w-full items-center gap-3 rounded-lg border border-ink/10 bg-white/70 p-2.5 text-left hover:bg-white">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-magenta/10 text-magenta-deep"><FileText size={20} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-ink">{a.nombre}</span>
        <span className="block text-[11px] text-ash">{tamanoArchivo(a.bytes)}</span>
      </span>
      {bajando ? <Loader2 size={16} className="animate-spin text-ash" /> : <Download size={16} className="text-ash" />}
    </button>
  );
}

function TarjetaDeTarea({ t, yoId }: { t: TarjetaTarea; yoId: number }) {
  const { tareas, actualizarTarea, usuarioActual, impersonando } = useApp();
  const [ocupada, setOcupada] = useState(false);
  // Si la tarea está entre las que ya se cargaron, se muestra su estado más reciente.
  const viva = t.id !== null ? tareas.find((x) => x.id === String(t.id)) : undefined;
  const estado = viva?.estado ?? t.estado;
  const titulo = viva?.titulo ?? t.titulo;
  const fecha = viva ? viva.fechaLimite : t.fechaLimite;
  const prioridad = viva?.prioridad ?? t.prioridad;
  const esMia = t.asignadoId === yoId;
  const vencida = !!fecha && estado !== "completada" && estado !== "cancelada" && fecha < hoyISO();
  const abrir = viva || t.puedeAbrir ? (usuarioActual?.rol ? (esMia ? rutaMisTareas(usuarioActual.rol) : "/tareas") : "/tareas") : null;
  const siguiente = !impersonando && esMia && t.id !== null ? (estado === "pendiente" ? { a: "recibida" as const, texto: "Recibí la tarea" } : estado === "recibida" ? { a: "en_progreso" as const, texto: "Empezar" } : null) : null;

  async function avanzar() {
    if (!siguiente || t.id === null) return;
    setOcupada(true);
    const r = await actualizarTarea(String(t.id), { estado: siguiente.a });
    setOcupada(false);
    if (!r.ok) window.alert(r.error ?? "No se pudo actualizar la tarea.");
  }

  return (
    <div className="w-72 max-w-full overflow-hidden rounded-xl border border-ink/10 bg-white text-ink shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-ink/5 bg-paper/70 px-3 py-1.5">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-magenta-deep"><ClipboardList size={13} /> Tarea</span>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${ESTADO_CHIP[estado] ?? ESTADO_CHIP.pendiente}`}>{ESTADO_TAREA_LABEL[estado]}</span>
      </div>
      <div className="space-y-1 px-3 py-2.5">
        <p className="text-sm font-semibold leading-snug">{titulo}</p>
        {t.clienteNombre && <p className="text-xs text-magenta-deep">{formatoNombre(t.clienteNombre)}</p>}
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[11px] text-ash">
          {t.asignadoNombre && <span>Para {nombreCorto(t.asignadoNombre)}</span>}
          <span className={`rounded-full border px-1.5 py-px font-mono text-[9px] uppercase ${PRIORIDAD_INFO[prioridad].chip}`}>{PRIORIDAD_INFO[prioridad].label}</span>
          {fecha && <span className={vencida ? "font-semibold text-folio-red" : ""}>{vencida ? "Venció " : "Para el "}{formatoFechaCorta(fecha)}</span>}
        </p>
      </div>
      {(siguiente || abrir) && (
        <div className="flex gap-2 border-t border-ink/5 px-3 py-2">
          {siguiente && (
            <button type="button" onClick={avanzar} disabled={ocupada} className="rounded-md bg-magenta px-2.5 py-1 text-xs font-semibold text-white hover:bg-magenta-deep disabled:opacity-60">
              {siguiente.texto}
            </button>
          )}
          {abrir && <Link to={abrir} className="rounded-md border border-ink/15 px-2.5 py-1 text-xs font-medium text-ink hover:bg-paper">{esMia ? "Ver mis tareas" : "Ir a las tareas"}</Link>}
        </div>
      )}
    </div>
  );
}

function TarjetaDeCliente({ c }: { c: TarjetaCliente }) {
  return (
    <div className="w-72 max-w-full overflow-hidden rounded-xl border border-ink/10 bg-white text-ink shadow-sm">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-ink text-paper"><Building2 size={18} /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{formatoNombre(c.nombre)}</span>
          {c.nit && <span className="block font-mono text-[11px] text-ash">NIT {c.nit}</span>}
        </span>
      </div>
      {c.puedeAbrir && c.id !== null && (
        <div className="border-t border-ink/5 px-3 py-2">
          <Link to={`/clientes/${c.id}`} className="rounded-md border border-ink/15 px-2.5 py-1 text-xs font-medium text-ink hover:bg-paper">Abrir cliente</Link>
        </div>
      )}
    </div>
  );
}

export interface PropsBurbuja {
  m: MensajeLocal;
  yoId: number;
  esGerencia: boolean;
  conv: ApiConversacion;
  personas: Map<number, ApiPersonaChat>;
  nombres: string[];
  primero: boolean;
  /** Quiénes más leyeron hasta este mensaje. */
  leidoPor: number;
  resaltado: boolean;
  puedeCrearTareas: boolean;
  alResponder: (m: ApiMensajeChat) => void;
  alReaccionar: (m: ApiMensajeChat, emoji: string) => void;
  alEditar: (m: ApiMensajeChat) => void;
  alEliminar: (m: ApiMensajeChat) => void;
  alCrearTarea: (m: ApiMensajeChat) => void;
  alIrA: (id: number) => void;
  alAbrirImagen: (url: string, nombre: string) => void;
  alReintentar: (m: MensajeLocal) => void;
}

export function Burbuja(p: PropsBurbuja) {
  const { m, yoId, conv, personas } = p;
  const { impersonando } = useApp();
  const [menu, setMenu] = useState(false);
  const [montadoEn] = useState(() => Date.now());
  const [reaccionando, setReaccionando] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const mio = m.autorId === yoId;
  const autor = m.autorId !== null ? personas.get(m.autorId) : undefined;
  const nombreAutor = autor?.nombre ?? m.autorNombre;

  useEffect(() => {
    if (!menu) return;
    const fuera = (e: MouseEvent) => !caja.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", fuera);
    return () => document.removeEventListener("mousedown", fuera);
  }, [menu]);

  if (m.tipo === "sistema") {
    return (
      <div data-mensaje={m.id} className="my-2 flex justify-center">
        <span className="rounded-full bg-ink/5 px-3 py-1 text-center text-[11px] text-ash">{m.texto}</span>
      </div>
    );
  }

  const puedeEditar = mio && !m.eliminado && (m.tipo === "texto" || m.tipo === "archivo") && !m.local && montadoEn - new Date(m.creadoEn).getTime() < 24 * 3600_000;
  const puedeEliminar = !m.local && !m.eliminado && (mio || (p.esGerencia && conv.tipo !== "directa"));
  const mostrarNombre = p.primero && !mio && conv.tipo !== "directa";
  const mostrarAvatar = conv.tipo !== "directa" && !mio;

  const cuerpo = (() => {
    if (m.eliminado) return <p className="flex items-center gap-1.5 text-sm italic text-ash">🚫 Se eliminó este mensaje</p>;
    return (
      <>
        {m.respuestaA && (
          <button
            type="button"
            onClick={() => p.alIrA(m.respuestaA!.id)}
            className="mb-1.5 block w-full overflow-hidden rounded-lg border-l-4 bg-black/5 px-2.5 py-1.5 text-left"
            style={{ borderColor: colorDeAutor(m.respuestaA.autorId) }}
          >
            <span className="block text-xs font-semibold" style={{ color: colorDeAutor(m.respuestaA.autorId) }}>
              {m.respuestaA.autorId === yoId ? "Tú" : nombreCorto(m.respuestaA.autorNombre)}
            </span>
            <span className="line-clamp-2 break-words text-xs text-ink/70">{m.respuestaA.texto}</span>
          </button>
        )}
        {m.tipo === "tarea" && m.tarea && <div className="mb-1"><TarjetaDeTarea t={m.tarea} yoId={yoId} /></div>}
        {m.tipo === "cliente" && m.cliente && <div className="mb-1"><TarjetaDeCliente c={m.cliente} /></div>}
        {m.tipo === "archivo" && m.archivo && (
          <div className="mb-1">
            {m.archivo.esImagen ? <ImagenChat id={m.id} nombre={m.archivo.nombre} alAbrir={p.alAbrirImagen} /> : <ArchivoChat m={m} />}
          </div>
        )}
        {m.texto && (
          <p className="whitespace-pre-wrap break-words text-[14.5px] leading-snug">
            {trocear(m.texto, p.nombres).map((t, i) =>
              t.tipo === "enlace" ? (
                <a key={i} href={t.href} target="_blank" rel="noopener noreferrer" className="break-all text-[#1F6FB2] underline underline-offset-2">{t.texto}</a>
              ) : t.tipo === "mencion" ? (
                <span key={i} className="rounded bg-magenta/10 px-0.5 font-medium text-magenta-deep">{t.texto}</span>
              ) : (
                <span key={i}>{t.texto}</span>
              )
            )}
          </p>
        )}
      </>
    );
  })();

  const todosLeyeron = leido(p);

  return (
    <div data-mensaje={m.id} className={`group relative flex items-end gap-2 ${mio ? "flex-row-reverse" : ""} ${p.primero ? "mt-2.5" : "mt-0.5"}`}>
      {conv.tipo !== "directa" && !mio && (mostrarAvatar && p.primero ? <Avatar persona={autor} tam={32} /> : <span className="w-8 shrink-0" />)}
      <div ref={caja} className={`relative flex max-w-[82%] flex-col sm:max-w-[72%] ${mio ? "items-end" : "items-start"}`}>
        <div
          className={`relative rounded-2xl px-3 py-1.5 shadow-sm transition-shadow ${mio ? "rounded-br-md bg-[#FADCEA] text-ink" : "rounded-bl-md border border-ink/10 bg-white text-ink"} ${
            p.resaltado ? "ring-2 ring-magenta ring-offset-2" : ""
          } ${m.local === "enviando" ? "opacity-70" : ""}`}
        >
          {mostrarNombre && (
            <p className="mb-0.5 text-xs font-semibold" style={{ color: colorDeAutor(m.autorId) }}>
              {nombreAutor ? formatoNombre(nombreAutor) : "Alguien"}
            </p>
          )}
          {cuerpo}
          <p className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] leading-none ${m.local === "error" ? "text-folio-red" : "text-ash"}`}>
            {m.editado && <span>editado</span>}
            <span>{horaCorta(m.creadoEn)}</span>
            {mio && !m.eliminado &&
              (m.local === "enviando" ? <Loader2 size={11} className="animate-spin" /> : m.local === "error" ? <AlertCircle size={11} /> : todosLeyeron ? <CheckCheck size={13} className="text-[#1F6FB2]" /> : <Check size={13} />)}
          </p>

          {!m.eliminado && !m.local && !impersonando && (
            <div className={`absolute -top-3 z-10 flex items-center gap-0.5 rounded-full border border-ink/10 bg-white px-1 py-0.5 text-ash opacity-0 shadow-md transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${mio ? "left-2" : "right-2"}`}>
              <button type="button" onClick={() => setReaccionando((v) => !v)} className="rounded-full p-1 hover:bg-paper hover:text-ink" aria-label="Reaccionar" title="Reaccionar"><SmilePlus size={14} /></button>
              <button type="button" onClick={() => p.alResponder(m)} className="rounded-full p-1 hover:bg-paper hover:text-ink" aria-label="Responder" title="Responder"><Reply size={14} /></button>
              <button type="button" onClick={() => setMenu((v) => !v)} className="rounded-full p-1 hover:bg-paper hover:text-ink" aria-label="Más opciones" title="Más"><ChevronDown size={14} /></button>
            </div>
          )}
        </div>

        {m.local === "error" && (
          <button type="button" onClick={() => p.alReintentar(m)} className="mt-0.5 text-[11px] font-medium text-folio-red underline">No se envió. Toca para reintentar</button>
        )}

        {m.reacciones.length > 0 && (
          <div className={`-mt-1.5 flex flex-wrap gap-1 ${mio ? "justify-end pr-2" : "pl-2"}`}>
            {m.reacciones.map((r) => {
              const mia = r.personas.includes(yoId);
              const quienes = r.personas.map((id) => (id === yoId ? "Tú" : nombreCorto(personas.get(id)?.nombre))).join(", ");
              return (
                <button
                  key={r.emoji}
                  type="button"
                  disabled={impersonando}
                  onClick={() => p.alReaccionar(m, r.emoji)}
                  title={quienes}
                  className={`flex items-center gap-1 rounded-full border px-1.5 py-px text-xs shadow-sm ${mia ? "border-magenta/40 bg-magenta/10" : "border-ink/10 bg-white hover:bg-paper"}`}
                >
                  <span>{r.emoji}</span>
                  {r.personas.length > 1 && <span className="font-medium text-ink/70">{r.personas.length}</span>}
                </button>
              );
            })}
          </div>
        )}

        {reaccionando && (
          <div className={`absolute top-full z-30 mt-1 ${mio ? "right-0" : "left-0"}`}>
            <div className="mb-1 flex gap-0.5 rounded-full border border-ink/10 bg-white px-1.5 py-1 shadow-xl">
              {REACCIONES_RAPIDAS.map((e) => (
                <button key={e} type="button" onClick={() => { setReaccionando(false); p.alReaccionar(m, e); }} className="rounded-full px-1 text-xl transition-transform hover:scale-125">{e}</button>
              ))}
              <button type="button" onClick={() => setReaccionando(false)} className="px-1 text-xs text-ash">✕</button>
            </div>
            <Mas alElegir={(e) => { setReaccionando(false); p.alReaccionar(m, e); }} />
          </div>
        )}

        {menu && (
          <div className={`absolute top-6 z-30 w-52 overflow-hidden rounded-xl border border-ink/10 bg-white py-1 text-sm shadow-2xl ${mio ? "right-0" : "left-0"}`}>
            {m.texto && (
              <ItemMenu icono={<Copy size={14} />} texto="Copiar texto" onClick={() => { void navigator.clipboard?.writeText(m.texto); setMenu(false); }} />
            )}
            {p.puedeCrearTareas && !m.eliminado && (m.texto || m.tipo === "archivo") && (
              <ItemMenu icono={<ListPlus size={14} />} texto="Crear tarea con esto" onClick={() => { setMenu(false); p.alCrearTarea(m); }} />
            )}
            {puedeEditar && <ItemMenu icono={<Pencil size={14} />} texto="Editar" onClick={() => { setMenu(false); p.alEditar(m); }} />}
            {puedeEliminar && <ItemMenu icono={<Trash2 size={14} />} texto="Eliminar" peligro onClick={() => { setMenu(false); p.alEliminar(m); }} />}
          </div>
        )}
      </div>
    </div>
  );
}

function leido(p: PropsBurbuja) {
  return p.m.autorId === p.yoId && p.leidoPor > 0 && p.conv.tipo !== "general" && p.leidoPor >= p.conv.miembros.length - 1;
}

function Mas({ alElegir }: { alElegir: (e: string) => void }) {
  const [abierto, setAbierto] = useState(false);
  return abierto ? (
    <SelectorEmoji alElegir={alElegir} alCerrar={() => setAbierto(false)} />
  ) : (
    <button type="button" onClick={() => setAbierto(true)} className="rounded-full border border-ink/10 bg-white px-3 py-1 text-xs text-ash shadow-xl hover:text-ink">Más emojis…</button>
  );
}

function ItemMenu({ icono, texto, onClick, peligro }: { icono: React.ReactNode; texto: string; onClick: () => void; peligro?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-paper ${peligro ? "text-folio-red" : "text-ink"}`}>
      {icono} {texto}
    </button>
  );
}
