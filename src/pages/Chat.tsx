import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Loader2, MessageCircle, MessageSquarePlus } from "lucide-react";
import { useApp } from "../context/AppContext";
import { chatAbierto, refrescarChat, useChat } from "../lib/chat";
import { Hilo } from "../components/chat/Hilo";
import { ListaChats } from "../components/chat/ListaChats";
import { NuevoChat } from "../components/chat/Modales";

/** Chat interno: conversación de todo el equipo, grupos y mensajes directos. */
export default function Chat() {
  const { usuarioActual, impersonando } = useApp();
  const chat = useChat(!impersonando);
  const navegar = useNavigate();
  const { id } = useParams();
  const { state } = useLocation() as { state: { irA?: number } | null };
  const [nuevo, setNuevo] = useState(false);
  const activaId = id && Number.isInteger(Number(id)) ? Number(id) : null;
  const yoId = usuarioActual!.dbId!;
  const personas = useMemo(() => new Map(chat.personas.map((p) => [p.id, p])), [chat.personas]);
  const activa = chat.conversaciones.find((c) => c.id === activaId) ?? null;
  const puedeGrupo = usuarioActual!.rol === "gerente" || usuarioActual!.rol === "super_admin" || usuarioActual!.rol === "lider_equipo";

  useEffect(() => {
    chatAbierto(true, activaId);
    return () => chatAbierto(false, null);
  }, [activaId]);

  // Una conversación recién creada puede no estar todavía en la lista.
  useEffect(() => {
    if (activaId !== null && chat.listo && !activa) void refrescarChat();
  }, [activaId, chat.listo, activa]);

  if (impersonando) {
    return (
      <div className="flex h-full items-center justify-center bg-paper px-8 text-center">
        <p className="max-w-sm text-sm text-ash">El chat es privado: no está disponible al entrar como otra persona. Vuelve a tu cuenta para usarlo.</p>
      </div>
    );
  }

  const abrir = (conversacionId: number, irA?: number) => navegar(`/chat/${conversacionId}`, { state: irA ? { irA } : null });

  return (
    <div className="flex h-full min-h-0 bg-white">
      <aside className={`${activaId !== null ? "hidden md:flex" : "flex"} h-full w-full shrink-0 flex-col border-r border-ink/10 md:w-[22rem]`}>
        <ListaChats
          conversaciones={chat.conversaciones}
          personas={personas}
          enLinea={chat.enLinea}
          yoId={yoId}
          activaId={activaId}
          cargando={!chat.listo}
          alElegir={(c) => abrir(c)}
          alNuevo={() => setNuevo(true)}
          alIrAMensaje={abrir}
        />
      </aside>

      <section className={`${activaId !== null ? "flex" : "hidden md:flex"} h-full min-w-0 flex-1 flex-col`}>
        {activa ? (
          <Hilo key={`${activa.id}-${state?.irA ?? 0}`} conv={activa} personas={chat.personas} enLinea={chat.enLinea} irA={state?.irA ?? null} alVolver={() => navegar("/chat")} />
        ) : activaId !== null ? (
          <div className="flex h-full items-center justify-center text-ash"><Loader2 className="animate-spin" /></div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-4 bg-paper-dim/60 px-8 text-center">
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-magenta/10 text-magenta"><MessageCircle size={38} /></span>
            <div>
              <h2 className="font-display text-xl font-semibold text-ink">Chat del equipo GCT</h2>
              <p className="mx-auto mt-1 max-w-sm text-sm text-ash">
                Habla con todo el equipo, en grupos o en privado. Comparte tareas y clientes, y convierte un mensaje en una tarea con un clic.
              </p>
            </div>
            <button type="button" onClick={() => setNuevo(true)} className="flex items-center gap-2 rounded-full bg-magenta px-5 py-2.5 text-sm font-semibold text-white shadow hover:bg-magenta-deep">
              <MessageSquarePlus size={16} /> Nuevo mensaje
            </button>
          </div>
        )}
      </section>

      {nuevo && (
        <NuevoChat
          personas={chat.personas}
          yoId={yoId}
          puedeGrupo={puedeGrupo}
          enLinea={chat.enLinea}
          alCerrar={() => setNuevo(false)}
          alAbrir={async (conversacionId) => {
            setNuevo(false);
            await refrescarChat();
            abrir(conversacionId);
          }}
        />
      )}
    </div>
  );
}
