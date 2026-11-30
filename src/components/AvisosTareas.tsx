// Avisos de las tareas asignadas a quien tiene la sesión: ventana cuando
// llega una nueva, franja de pendientes y un botón siempre visible.
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AlarmClock, Bell, Paperclip, X } from "lucide-react";
import { useApp } from "../context/AppContext";
import type { ApiTarea } from "../lib/api";
import { diasEntreFechas, etiquetaTiempo, formatoFechaCorta } from "../lib/obligaciones";
import { PRIORIDAD_INFO, estaVencida, hoyISO, misPendientes, rutaMisTareas } from "../lib/tareas";
import { formatoNombre } from "../lib/texto";
import { ArchivosTarea } from "./ArchivosTarea";
import { CompletarTareaModal } from "./CompletarTareaModal";

const puedeAvisar = () => typeof window !== "undefined" && "Notification" in window;
const cuantas = (n: number) => `${n} tarea${n === 1 ? "" : "s"}`;

/** Franja superior: recuerda lo pendiente en cualquier pantalla. */
export function FranjaTareas() {
  const { usuarioActual, tareas } = useApp();
  const { pathname } = useLocation();
  if (!usuarioActual) return null;
  const pendientes = misPendientes(tareas, usuarioActual.dbId);
  const destino = rutaMisTareas(usuarioActual.rol);
  // En la pantalla donde ya están las tareas no hace falta repetirlo.
  if (!pendientes.length || pathname === destino.split("?")[0]) return null;
  const vencidas = pendientes.filter((t) => estaVencida(t, hoyISO())).length;
  return (
    <Link
      to={destino}
      className={`flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 py-2.5 text-center text-sm font-medium text-white ${
        vencidas ? "bg-folio-red" : "bg-ink"
      }`}
    >
      <AlarmClock size={15} />
      Tienes {cuantas(pendientes.length)} por hacer{vencidas > 0 && ` · ${vencidas} vencida${vencidas === 1 ? "" : "s"}`}
      <span className="underline underline-offset-4">Ir a mis tareas</span>
    </Link>
  );
}

export function AvisosTareas() {
  const { usuarioActual, tareas, actualizarTarea, marcarTareasVistas, impersonando } = useApp();
  const [panel, setPanel] = useState(false);
  /** Tareas nuevas cuyo aviso ya se cerró en esta sesión. */
  const [cerradas, setCerradas] = useState<Set<string>>(new Set());
  const [completando, setCompletando] = useState<ApiTarea | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [permiso, setPermiso] = useState(() => (puedeAvisar() ? Notification.permission : "denied"));
  const avisadas = useRef<Set<string>>(new Set());

  const pendientes = misPendientes(tareas, usuarioActual?.dbId);
  const nuevas = pendientes.filter((t) => !t.vistaEn);
  const porMostrar = nuevas.filter((t) => !cerradas.has(t.id));
  const hoy = hoyISO();

  // Contador en la pestaña del navegador.
  const total = pendientes.length;
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, "");
    document.title = total ? `(${total}) ${base}` : base;
    return () => {
      document.title = base;
    };
  }, [total]);

  // Aviso del sistema operativo si la pestaña no está a la vista.
  const claves = nuevas.map((t) => t.id).join(",");
  useEffect(() => {
    if (impersonando || permiso !== "granted" || !puedeAvisar()) return;
    for (const t of nuevas) {
      if (avisadas.current.has(t.id)) continue;
      avisadas.current.add(t.id);
      if (document.visibilityState === "visible") continue;
      try {
        new Notification("Tienes una tarea nueva en GCT", { body: `${t.titulo} · ${t.clienteNombre}`, tag: `tarea-${t.id}` });
      } catch {
        /* algunos celulares no permiten este tipo de aviso */
      }
    }
    // Solo cuando cambia el conjunto de tareas nuevas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claves, permiso, impersonando]);

  if (!usuarioActual || !pendientes.length) return null;

  /** Cierra el aviso y deja constancia de que la persona lo vio. */
  function entendido(lista: ApiTarea[]) {
    setCerradas((actual) => new Set([...actual, ...lista.map((t) => t.id)]));
    // Quien mira "como" otra persona no marca nada en su nombre.
    if (!impersonando) void marcarTareasVistas(lista.map((t) => t.id));
  }

  async function empezar(t: ApiTarea) {
    setError(null);
    const r = await actualizarTarea(t.id, { estado: "en_progreso" });
    if (!r.ok) setError(r.error ?? "No se pudo actualizar la tarea.");
  }

  const fila = (t: ApiTarea) => (
    <li key={t.id} className="rounded-xl border border-ink/10 bg-white p-3">
      <p className="text-xs font-medium text-magenta-deep">{t.clienteNombre}</p>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-ink">
        {t.titulo}
        <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide ${PRIORIDAD_INFO[t.prioridad].chip}`}>
          {PRIORIDAD_INFO[t.prioridad].label}
        </span>
      </p>
      {t.descripcion && <p className="mt-1 whitespace-pre-line text-xs text-ash">{t.descripcion}</p>}
      <p className={`mt-1 font-mono text-[11px] ${estaVencida(t, hoy) ? "text-folio-red" : "text-ash"}`}>
        {t.fechaLimite ? `${formatoFechaCorta(t.fechaLimite)} · ${etiquetaTiempo(diasEntreFechas(new Date(), t.fechaLimite))}` : "Sin fecha límite"}
        {t.creadoPorNombre && <span className="text-ash"> · Asignada por {formatoNombre(t.creadoPorNombre)}</span>}
      </p>
      {t.archivos.length > 0 && (
        <div className="mt-2">
          <p className="mb-1 flex items-center gap-1 text-[11px] text-ash">
            <Paperclip size={11} /> Archivos de la tarea
          </p>
          <ArchivosTarea tarea={t} />
        </div>
      )}
      <div className="mt-2.5 flex flex-wrap gap-2">
        {t.estado === "pendiente" ? (
          <button
            onClick={() => {
              entendido([t]);
              void empezar(t);
            }}
            className="rounded-full bg-magenta px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-magenta-deep"
          >
            Empezar ahora
          </button>
        ) : (
          <span className="rounded-full bg-folio-amber/15 px-3 py-1.5 text-xs font-medium text-folio-amber">En progreso</span>
        )}
        <button
          onClick={() => setCompletando(t)}
          className="rounded-full border border-ink/15 px-3.5 py-1.5 text-xs font-semibold text-ink hover:border-magenta/40"
        >
          Marcar hecha
        </button>
      </div>
    </li>
  );

  return (
    <>
      <button
        onClick={() => setPanel((v) => !v)}
        aria-expanded={panel}
        aria-label={`Mis tareas pendientes: ${pendientes.length}${nuevas.length ? `, ${nuevas.length} sin ver` : ""}`}
        className="fixed bottom-5 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-magenta text-white shadow-xl shadow-magenta/30 hover:bg-magenta-deep"
      >
        {nuevas.length > 0 && <span className="absolute inset-0 animate-ping rounded-full bg-magenta opacity-40" aria-hidden />}
        <Bell size={22} className="relative" />
        <span className="absolute -right-1 -top-1 flex h-6 min-w-6 items-center justify-center rounded-full bg-ink px-1.5 text-xs font-bold text-white">
          {pendientes.length}
        </span>
      </button>

      {panel && porMostrar.length === 0 && (
        <div
          role="dialog"
          aria-label="Mis tareas pendientes"
          className="fixed bottom-24 right-4 z-40 flex max-h-[70vh] w-[min(24rem,calc(100vw-2rem))] flex-col rounded-2xl border border-ink/10 bg-paper shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-ink/10 px-4 py-3">
            <p className="font-display text-base font-semibold text-ink">Tienes {cuantas(pendientes.length)} por hacer</p>
            <button onClick={() => setPanel(false)} aria-label="Cerrar" className="rounded p-1 text-ash hover:text-ink">
              <X size={16} />
            </button>
          </div>
          {error && <p className="px-4 pt-2 text-xs text-folio-red">{error}</p>}
          <ul className="flex flex-col gap-2 overflow-y-auto p-3">{pendientes.map(fila)}</ul>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 px-4 py-3 text-xs">
            <Link to={rutaMisTareas(usuarioActual.rol)} onClick={() => setPanel(false)} className="font-semibold text-magenta-deep underline underline-offset-4">
              Ver todas mis tareas
            </Link>
            {puedeAvisar() && permiso === "default" && !impersonando && (
              <button onClick={() => void Notification.requestPermission().then(setPermiso)} className="text-ash underline">
                Activar avisos en este equipo
              </button>
            )}
          </div>
        </div>
      )}

      {porMostrar.length > 0 && !completando && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4 backdrop-blur-sm">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="titulo-aviso-tarea"
            className="flex max-h-[85vh] w-full max-w-md flex-col rounded-2xl bg-paper shadow-2xl"
          >
            <div className="rounded-t-2xl bg-ink px-5 py-4 text-paper">
              <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-magenta-soft">
                <Bell size={13} /> {formatoNombre(usuarioActual.nombre).split(" ")[0]}, te necesitan
              </p>
              <h2 id="titulo-aviso-tarea" className="mt-1 font-display text-xl font-semibold text-white">
                {porMostrar.length === 1 ? "Tienes una tarea nueva" : `Tienes ${porMostrar.length} tareas nuevas`}
              </h2>
            </div>
            {error && <p className="px-5 pt-3 text-xs text-folio-red">{error}</p>}
            <ul className="flex flex-col gap-2 overflow-y-auto p-4">{porMostrar.map(fila)}</ul>
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-ink/10 px-5 py-4">
              <Link
                to={rutaMisTareas(usuarioActual.rol)}
                onClick={() => entendido(porMostrar)}
                className="text-sm font-semibold text-magenta-deep underline underline-offset-4"
              >
                Ver mis tareas
              </Link>
              <button
                autoFocus
                onClick={() => entendido(porMostrar)}
                className="rounded-full bg-ink px-5 py-2 text-sm font-semibold text-white hover:bg-magenta"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

      {completando && (
        <CompletarTareaModal
          tarea={completando}
          onCerrar={() => setCompletando(null)}
          onConfirmar={async (nota) => {
            const r = await actualizarTarea(completando.id, { estado: "completada", notaCierre: nota });
            if (r.ok) setCompletando(null);
            return r;
          }}
        />
      )}
    </>
  );
}
