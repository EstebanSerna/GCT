import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Bell, BellOff, BellRing, Loader2, MessageSquarePlus, Search, Volume2, VolumeX, X } from "lucide-react";
import { chatApi, etiquetaLista, guardarSonido, nombreCorto, sonidoActivo, tituloDe } from "../../lib/chat";
import type { ApiConversacion, ApiPersonaChat, ResultadoBusqueda } from "../../lib/chat";
import { Avatar, AvatarGrupo } from "./Avatar";

type Filtro = "todos" | "sin-leer" | "grupos" | "directos";
const FILTROS: [Filtro, string][] = [["todos", "Todos"], ["sin-leer", "Sin leer"], ["grupos", "Grupos"], ["directos", "Directos"]];

const sinTildes = (t: string) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

interface Props {
  conversaciones: ApiConversacion[];
  personas: Map<number, ApiPersonaChat>;
  enLinea: number[];
  yoId: number;
  activaId: number | null;
  cargando: boolean;
  alElegir: (id: number) => void;
  alNuevo: () => void;
  alIrAMensaje: (conversacionId: number, mensajeId: number) => void;
  acciones?: ReactNode;
  /** Modo auditoría: no se inician chats nuevos. */
  soloLectura?: boolean;
}

export function ListaChats({ conversaciones, personas, enLinea, yoId, activaId, cargando, alElegir, alNuevo, alIrAMensaje, acciones, soloLectura = false }: Props) {
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [encontrados, setEncontrados] = useState<ResultadoBusqueda[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [sonido, setSonido] = useState(sonidoActivo());
  const [permiso, setPermiso] = useState(typeof Notification === "undefined" ? "denied" : Notification.permission);

  useEffect(() => {
    if (q.trim().length < 2) return;
    let vivo = true;
    const t = window.setTimeout(() => {
      setBuscando(true);
      chatApi
        .buscar(q.trim())
        .then((r) => vivo && setEncontrados(r.resultados))
        .catch(() => vivo && setEncontrados([]))
        .finally(() => vivo && setBuscando(false));
    }, 300);
    return () => {
      vivo = false;
      window.clearTimeout(t);
    };
  }, [q]);

  const visibles = useMemo(() => {
    const ordenadas = [...conversaciones].sort((a, b) => (a.tipo === "general" ? -1 : b.tipo === "general" ? 1 : b.actividad.localeCompare(a.actividad)));
    return ordenadas.filter((c) => {
      if (filtro === "sin-leer" && c.noLeidos === 0) return false;
      if (filtro === "grupos" && c.tipo === "directa") return false;
      if (filtro === "directos" && c.tipo !== "directa") return false;
      return !q.trim() || sinTildes(tituloDe(c, personas, yoId)).includes(sinTildes(q.trim()));
    });
  }, [conversaciones, filtro, q, personas, yoId]);

  const porId = useMemo(() => new Map(conversaciones.map((c) => [c.id, c])), [conversaciones]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="shrink-0 space-y-3 border-b border-ink/10 px-4 pb-3 pt-4">
        <div className="flex items-center justify-between gap-2">
          <h1 className="min-w-0 truncate font-display text-lg font-semibold text-ink">Chat del equipo</h1>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => { guardarSonido(!sonido); setSonido(!sonido); }}
              className="rounded-full p-2 text-ash hover:bg-paper hover:text-ink"
              aria-label={sonido ? "Silenciar el sonido de los mensajes" : "Activar el sonido de los mensajes"}
              title={sonido ? "Sonido de mensajes: activado" : "Sonido de mensajes: apagado"}
            >
              {sonido ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </button>
            {!soloLectura && <button type="button" onClick={alNuevo} className="flex items-center gap-1.5 rounded-full bg-magenta p-2 text-white shadow hover:bg-magenta-deep" title="Nuevo mensaje o grupo" aria-label="Nuevo mensaje o grupo">
              <MessageSquarePlus size={18} />
            </button>}
            {acciones}
          </div>
        </div>
        <label className="relative block">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ash" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar chats o mensajes…"
            className="w-full rounded-full border border-ink/10 bg-paper py-2 pl-9 pr-8 text-sm outline-none focus:border-magenta/50 focus:bg-white focus:ring-2 focus:ring-magenta/15"
            aria-label="Buscar chats o mensajes"
          />
          {q && <button type="button" onClick={() => setQ("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ash hover:text-ink" aria-label="Borrar búsqueda"><X size={14} /></button>}
        </label>
        <div className="flex gap-1.5 overflow-x-auto">
          {FILTROS.map(([id, texto]) => (
            <button key={id} type="button" onClick={() => setFiltro(id)} className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${filtro === id ? "bg-ink text-white" : "bg-paper text-ash hover:text-ink"}`}>
              {texto}
            </button>
          ))}
        </div>
        {permiso === "default" && (
          <button
            type="button"
            onClick={() => Notification.requestPermission().then(setPermiso)}
            className="flex w-full items-center gap-2 rounded-lg bg-magenta/10 px-3 py-2 text-left text-xs font-medium text-magenta-deep hover:bg-magenta/15"
          >
            <BellRing size={15} className="shrink-0" /> Activa los avisos para enterarte de los mensajes aunque estés en otra pestaña.
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {cargando && <div className="flex justify-center py-10"><Loader2 className="animate-spin text-ash" /></div>}
        <ul>
          {visibles.map((c) => {
            const u = c.ultimoMensaje;
            const otra = c.tipo === "directa" ? personas.get(c.otraPersonaId ?? yoId) : undefined;
            const escribiendo = c.escribiendo.length > 0;
            const prefijo = !u || u.tipo === "sistema" ? "" : u.autorId === yoId ? "Tú: " : c.tipo !== "directa" ? `${nombreCorto(u.autorNombre)}: ` : "";
            const activa = c.id === activaId;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => alElegir(c.id)}
                  className={`flex w-full items-center gap-3 border-b border-ink/5 px-4 py-3 text-left transition-colors ${activa ? "bg-magenta/10" : "hover:bg-paper"}`}
                  aria-current={activa ? "true" : undefined}
                >
                  {c.tipo === "directa" ? <Avatar persona={otra} tam={46} enLinea={!!otra && otra.id !== yoId && enLinea.includes(otra.id)} /> : <AvatarGrupo tam={46} general={c.tipo === "general"} />}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={`truncate text-[15px] ${c.noLeidos ? "font-semibold text-ink" : "font-medium text-ink"}`}>{tituloDe(c, personas, yoId)}</span>
                      {u && <span className={`shrink-0 text-[11px] ${c.noLeidos && !c.silenciada ? "font-semibold text-magenta-deep" : "text-ash"}`}>{etiquetaLista(u.creadoEn)}</span>}
                    </span>
                    <span className="mt-0.5 flex items-center justify-between gap-2">
                      <span className={`truncate text-[13px] ${escribiendo ? "font-medium text-magenta-deep" : c.noLeidos ? "text-ink" : "text-ash"}`}>
                        {escribiendo ? "escribiendo…" : u ? `${prefijo}${u.texto}` : "Sin mensajes todavía"}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        {c.silenciada && <BellOff size={12} className="text-ash" />}
                        {c.menciones > 0 && <span className="flex h-5 w-5 items-center justify-center rounded-full bg-magenta text-[11px] font-bold text-white" title="Te mencionaron">@</span>}
                        {c.noLeidos > 0 && (
                          <span className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white ${c.silenciada ? "bg-ash" : "bg-magenta"}`}>
                            {c.noLeidos > 99 ? "99+" : c.noLeidos}
                            <span className="sr-only"> mensajes sin leer</span>
                          </span>
                        )}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {!cargando && visibles.length === 0 && !q && <p className="px-6 py-10 text-center text-sm text-ash">{filtro === "sin-leer" ? "No tienes mensajes sin leer. 🎉" : "No hay conversaciones en esta vista."}</p>}

        {q.trim().length >= 2 && (
          <div className="border-t border-ink/10">
            <p className="flex items-center gap-2 bg-paper px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-ash">
              Mensajes {buscando && <Loader2 size={12} className="animate-spin" />}
            </p>
            {encontrados?.length === 0 && !buscando && <p className="px-4 py-4 text-sm text-ash">No encontré mensajes con «{q.trim()}».</p>}
            <ul>
              {(encontrados ?? []).map((r) => {
                const c = porId.get(r.conversacionId);
                return (
                  <li key={r.mensajeId}>
                    <button type="button" onClick={() => alIrAMensaje(r.conversacionId, r.mensajeId)} className="block w-full border-b border-ink/5 px-4 py-2.5 text-left hover:bg-paper">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-medium text-ink">{c ? tituloDe(c, personas, yoId) : "Chat"}</span>
                        <span className="shrink-0 text-[11px] text-ash">{etiquetaLista(r.creadoEn)}</span>
                      </span>
                      <span className="line-clamp-2 text-[13px] text-ash"><span className="font-medium text-ink/70">{nombreCorto(r.autorNombre)}:</span> {r.texto}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
      {permiso === "denied" && typeof Notification !== "undefined" && (
        <p className="flex shrink-0 items-center gap-1.5 border-t border-ink/10 px-4 py-2 text-[11px] text-ash"><Bell size={12} /> Los avisos del navegador están bloqueados.</p>
      )}
    </div>
  );
}
