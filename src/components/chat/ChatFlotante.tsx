import { useEffect, useMemo, useState } from "react";
import { Maximize2, MessageCircle, MessageSquarePlus, Minimize2, X } from "lucide-react";
import { useApp } from "../../context/AppContext";
import { chatAbierto, chatSoloLectura, refrescarChat, useChat } from "../../lib/chat";
import type { AvisoChat } from "../../lib/chat";
import { Avatar } from "./Avatar";
import { Hilo } from "./Hilo";
import { ListaChats } from "./ListaChats";
import { NuevoChat } from "./Modales";

// Se recuerda al cambiar de pantalla (el menú se vuelve a montar en cada una).
const ventana = { abierto: false, grande: false, activaId: null as number | null, irA: null as number | null };

interface Toast extends AvisoChat {
  clave: number;
}
let contadorToast = 0;

/** Burbuja flotante del chat: avisos en tiempo real, ventana pequeña y pantalla completa. */
export function ChatFlotante() {
  const { usuarioActual, impersonando } = useApp();
  const chat = useChat();
  const [abierto, setAbierto] = useState(ventana.abierto);
  const [grande, setGrande] = useState(ventana.grande);
  const [activaId, setActivaId] = useState<number | null>(ventana.activaId);
  const [irA, setIrA] = useState<number | null>(ventana.irA);
  const [nuevo, setNuevo] = useState(false);
  const [avisos, setAvisos] = useState<Toast[]>([]);

  const yoId = usuarioActual!.dbId!;
  const personas = useMemo(() => new Map(chat.personas.map((p) => [p.id, p])), [chat.personas]);
  const activa = chat.conversaciones.find((c) => c.id === activaId) ?? null;
  const puedeGrupo = ["gerente", "super_admin", "lider_equipo"].includes(usuarioActual!.rol);

  useEffect(() => {
    chatSoloLectura(impersonando);
  }, [impersonando]);

  useEffect(() => {
    Object.assign(ventana, { abierto, grande, activaId, irA });
  }, [abierto, grande, activaId, irA]);

  // La consulta se acelera mientras la ventana está abierta.
  useEffect(() => {
    chatAbierto(abierto, abierto ? activaId : null);
    return () => chatAbierto(false, null);
  }, [abierto, activaId]);

  useEffect(() => {
    if (abierto && activaId !== null && chat.listo && !activa) void refrescarChat();
  }, [abierto, activaId, chat.listo, activa]);

  function abrir(id: number | null, saltoA: number | null = null) {
    setActivaId(id);
    setIrA(saltoA);
    setAbierto(true);
    setAvisos((a) => a.filter((x) => x.conversacionId !== id));
  }

  // Un aviso del sistema operativo lleva a la conversación; los mensajes nuevos asoman sobre la burbuja.
  useEffect(() => {
    const alAbrir = (e: Event) => abrir((e as CustomEvent<number>).detail);
    const alLlegar = (e: Event) => {
      const aviso = (e as CustomEvent<AvisoChat>).detail;
      const clave = ++contadorToast;
      setAvisos((a) => [...a.filter((x) => x.conversacionId !== aviso.conversacionId), { ...aviso, clave }].slice(-3));
      window.setTimeout(() => setAvisos((a) => a.filter((x) => x.clave !== clave)), 8000);
    };
    window.addEventListener("gct-abrir-chat", alAbrir);
    window.addEventListener("gct-chat-nuevo", alLlegar);
    return () => {
      window.removeEventListener("gct-abrir-chat", alAbrir);
      window.removeEventListener("gct-chat-nuevo", alLlegar);
    };
  }, []);

  const botones = (
    <>
      <button type="button" onClick={() => setGrande((g) => !g)} className="hidden rounded-full p-2 text-ash hover:bg-paper hover:text-ink sm:block" aria-label={grande ? "Reducir el chat" : "Ver el chat en pantalla completa"} title={grande ? "Reducir" : "Pantalla completa"}>
        {grande ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
      </button>
      <button type="button" onClick={() => { setAbierto(false); setGrande(false); }} className="rounded-full p-2 text-ash hover:bg-paper hover:text-ink" aria-label="Cerrar el chat" title="Cerrar">
        <X size={18} />
      </button>
    </>
  );

  const lista = (
    <ListaChats
      conversaciones={chat.conversaciones}
      personas={personas}
      enLinea={chat.enLinea}
      yoId={yoId}
      activaId={activaId}
      cargando={!chat.listo}
      alElegir={(id) => abrir(id)}
      alNuevo={() => setNuevo(true)}
      alIrAMensaje={abrir}
      soloLectura={impersonando}
      acciones={botones}
    />
  );

  const hilo = activa ? (
    <Hilo key={`${activa.id}-${irA ?? 0}`} conv={activa} personas={chat.personas} enLinea={chat.enLinea} irA={irA} alVolver={() => setActivaId(null)} compacto={!grande} acciones={botones} />
  ) : null;

  return (
    <>
      {abierto ? (
        <div
          className={`fixed z-[55] flex overflow-hidden bg-white shadow-2xl ring-1 ring-ink/10 max-sm:inset-0 max-sm:w-full max-sm:rounded-none ${impersonando ? "max-sm:top-9 max-sm:h-[calc(100dvh-2.25rem)]" : "max-sm:h-dvh"} ${
            grande ? "inset-0 md:inset-5 md:rounded-2xl" : "bottom-5 right-5 h-[min(36rem,calc(100dvh-2.5rem))] w-96 rounded-2xl"
          }`}
          style={grande && impersonando ? { top: 44 } : undefined}
          role="dialog"
          aria-label="Chat del equipo"
        >
          {grande ? (
            <>
              <aside className={`${activaId !== null ? "hidden md:flex" : "flex"} h-full w-full shrink-0 flex-col border-r border-ink/10 md:w-[22rem]`}>{lista}</aside>
              <section className={`${activaId !== null ? "flex" : "hidden md:flex"} h-full min-w-0 flex-1 flex-col`}>
                {hilo ?? (
                  <div className="relative flex h-full flex-col items-center justify-center gap-4 bg-paper-dim/60 px-8 text-center">
                    <span className="flex h-20 w-20 items-center justify-center rounded-full bg-magenta/10 text-magenta"><MessageCircle size={38} /></span>
                    <div>
                      <h2 className="font-display text-xl font-semibold text-ink">Chat del equipo GCT</h2>
                      <p className="mx-auto mt-1 max-w-sm text-sm text-ash">Habla con todo el equipo, en grupos o en privado. Comparte tareas y clientes, y convierte un mensaje en una tarea con un clic.</p>
                    </div>
                    <button type="button" onClick={() => setNuevo(true)} className="flex items-center gap-2 rounded-full bg-magenta px-5 py-2.5 text-sm font-semibold text-white shadow hover:bg-magenta-deep">
                      <MessageSquarePlus size={16} /> Nuevo mensaje
                    </button>
                  </div>
                )}
              </section>
            </>
          ) : (
            <div className="h-full min-w-0 flex-1">
              {activaId !== null ? hilo ?? <div className="flex h-full items-center justify-center text-sm text-ash">Cargando…</div> : lista}
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="pointer-events-none fixed bottom-44 right-5 z-[55] flex w-[min(20rem,calc(100vw-2.5rem))] flex-col items-end gap-2">
            {avisos.map((a) => (
              <div key={a.clave} className="pointer-events-auto flex w-full items-start gap-1 rounded-2xl border border-ink/10 bg-white shadow-xl">
                <button type="button" onClick={() => abrir(a.conversacionId)} className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left">
                  <Avatar persona={a.autorId !== null ? personas.get(a.autorId) : undefined} tam={36} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-ink">{a.titulo}</span>
                    <span className="line-clamp-2 text-xs text-ash">{a.quien ? `${a.quien}: ` : ""}{a.texto}</span>
                  </span>
                </button>
                <button type="button" onClick={() => setAvisos((x) => x.filter((t) => t.clave !== a.clave))} className="p-2 text-ash hover:text-ink" aria-label="Descartar aviso"><X size={14} /></button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => { setAbierto(true); void refrescarChat(); }}
            className="fixed bottom-5 right-5 z-[55] flex h-14 w-14 items-center justify-center rounded-full bg-magenta text-white shadow-xl shadow-magenta/30 transition-transform hover:scale-105 hover:bg-magenta-deep"
            aria-label={`Abrir el chat del equipo${chat.noLeidos ? `, ${chat.noLeidos} mensajes sin leer` : ""}`}
          >
            {chat.noLeidos > 0 && <span className="absolute inset-0 animate-ping rounded-full bg-magenta opacity-30" aria-hidden />}
            <MessageCircle size={26} className="relative" />
            {chat.noLeidos > 0 && (
              <span className="absolute -right-1 -top-1 flex h-6 min-w-6 items-center justify-center rounded-full bg-ink px-1.5 text-xs font-bold text-white">{chat.noLeidos > 99 ? "99+" : chat.noLeidos}</span>
            )}
          </button>
        </>
      )}

      {nuevo && (
        <NuevoChat
          personas={chat.personas}
          yoId={yoId}
          puedeGrupo={puedeGrupo}
          enLinea={chat.enLinea}
          alCerrar={() => setNuevo(false)}
          alAbrir={async (id) => {
            setNuevo(false);
            await refrescarChat();
            abrir(id);
          }}
        />
      )}
    </>
  );
}
