import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Paperclip, Loader2 } from "lucide-react";
import { useApp } from "../context/AppContext";
import { CompletarTareaModal } from "../components/CompletarTareaModal";
import { ArchivosTarea } from "../components/ArchivosTarea";
import { MensajeDelDia } from "../components/MensajeDelDia";
import { MENSAJES_CONTADOR, MENSAJES_AUXILIAR, mensajeDelDia } from "../data/mensajes";
import type { Cliente } from "../data/seed";
import type { ApiTarea } from "../lib/api";
import { diasEntreFechas, etiquetaTiempo, formatoFechaCorta, iconoObligacion } from "../lib/obligaciones";
import { ESTADO_TAREA_LABEL, PRIORIDAD_INFO, estaAbierta, estaVencida, hoyISO } from "../lib/tareas";

// Las tareas sin fecha límite van al final de la lista.
const SIN_FECHA = "9999-12-31";

interface ItemPendiente {
  fecha: string; // ISO
  origen: "obligacion" | "tarea";
  clienteNombre: string;
  clienteId?: string;
  obligacionId?: string;
  titulo: string;
  tarea?: ApiTarea;
}

function riesgoDe(c: Cliente, hoy: Date): "verde" | "amber" | "rojo" {
  const pendientes = c.obligaciones.filter((o) => o.estado === "pendiente").sort((a, b) => a.vencimiento.localeCompare(b.vencimiento));
  const proxima = pendientes[0];
  if (!proxima) return "verde";
  const dias = diasEntreFechas(hoy, proxima.vencimiento);
  if (dias <= 3) return "rojo";
  if (dias <= 7) return "amber";
  return "verde";
}

export default function ContadorDashboard() {
  const { usuarioActual, tareas, clientes, actualizarTarea, subirSoporteObligacion } = useApp();
  const [tareaActiva, setTareaActiva] = useState<ApiTarea | null>(null);
  const [guardando, setGuardando] = useState<Set<string>>(new Set());
  const [errorSoporte, setErrorSoporte] = useState<string | null>(null);
  const obligacionParaSubir = useRef<string | null>(null);
  const inputArchivo = useRef<HTMLInputElement>(null);

  function pedirSoporte(obligacionId: string) {
    obligacionParaSubir.current = obligacionId;
    inputArchivo.current?.click();
  }

  async function archivoElegido(e: React.ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0] ?? null;
    e.target.value = "";
    const obligacionId = obligacionParaSubir.current;
    obligacionParaSubir.current = null;
    if (!archivo || !obligacionId) return;
    setErrorSoporte(null);
    setGuardando((prev) => new Set(prev).add(obligacionId));
    const resultado = await subirSoporteObligacion(obligacionId, "presentado", archivo);
    setGuardando((prev) => {
      const next = new Set(prev);
      next.delete(obligacionId);
      return next;
    });
    if (!resultado.ok) setErrorSoporte(resultado.error ?? "No se pudo subir el soporte.");
  }

  async function cambiarEstadoTarea(tareaId: string, estado: "en_progreso") {
    const clave = `t-${tareaId}`;
    setErrorSoporte(null);
    setGuardando((prev) => new Set(prev).add(clave));
    const resultado = await actualizarTarea(tareaId, { estado });
    setGuardando((prev) => {
      const next = new Set(prev);
      next.delete(clave);
      return next;
    });
    if (!resultado.ok) setErrorSoporte(resultado.error ?? "No se pudo actualizar la tarea.");
  }

  const hoy = useMemo(() => new Date(), []);
  const mensajes = usuarioActual?.rol === "auxiliar" ? MENSAJES_AUXILIAR : MENSAJES_CONTADOR;

  const misClientes = useMemo(
    () => clientes.filter((c) => c.responsableId === String(usuarioActual?.dbId)),
    [clientes, usuarioActual]
  );

  const conRiesgo = useMemo(() => misClientes.map((c) => riesgoDe(c, hoy)), [misClientes, hoy]);
  const enRiesgo = conRiesgo.filter((r) => r === "rojo").length;
  const porRevisar = conRiesgo.filter((r) => r === "amber").length;

  // El contexto trae también las tareas del equipo si eres líder, así que
  // acá se recortan a las que tienes asignadas tú.
  const misTareas = useMemo(
    () => tareas.filter((t) => t.asignadoA === String(usuarioActual?.dbId)),
    [tareas, usuarioActual]
  );
  const tareasCompletadas = misTareas
    .filter((t) => t.estado === "completada")
    .sort((a, b) => (b.completadaEn ?? "").localeCompare(a.completadaEn ?? ""))
    .slice(0, 8);
  const hoyTexto = hoyISO();

  // Obligaciones tributarias pendientes + tareas asignadas por gerencia,
  // fusionadas en una sola lista ordenada por fecha — así no hay que mirar
  // dos pantallas distintas para saber qué toca hoy.
  const pendientes: ItemPendiente[] = useMemo(() => {
    const deObligaciones: ItemPendiente[] = misClientes.flatMap((c) =>
      c.obligaciones
        .filter((o) => o.estado === "pendiente")
        .map((o) => ({ fecha: o.vencimiento, origen: "obligacion" as const, clienteNombre: c.nombre, clienteId: c.id, obligacionId: o.id, titulo: o.tipo }))
    );
    const deTareas: ItemPendiente[] = misTareas
      .filter(estaAbierta)
      .map((t) => ({ fecha: t.fechaLimite || SIN_FECHA, origen: "tarea" as const, clienteNombre: t.clienteNombre, clienteId: t.clienteId, titulo: t.titulo, tarea: t }));
    return [...deObligaciones, ...deTareas].sort((a, b) => a.fecha.localeCompare(b.fecha));
  }, [misClientes, misTareas]);

  return (
    <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-10">
      <input
        ref={inputArchivo}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/*"
        className="hidden"
        onChange={archivoElegido}
      />
      <p className="font-mono text-[11px] uppercase tracking-wider text-ash">
        {new Date().toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" })}
      </p>
      <h1 className="mt-1 font-display text-3xl font-semibold text-ink">Mis pendientes</h1>
      <p className="mt-2 text-sm text-ash">
        {misClientes.length} clientes a tu cargo · {pendientes.length} pendientes en total
      </p>
      {errorSoporte && <p className="mt-2 text-xs text-folio-red">{errorSoporte}</p>}

      <div className="mt-6">
        <MensajeDelDia mensaje={mensajeDelDia(mensajes)} />
      </div>

      {misClientes.length > 0 && (
        <div className="mt-6 grid grid-cols-3 gap-2 sm:gap-3">
          <div className="rounded-lg border border-folio-red/30 bg-folio-red/5 p-3 sm:p-4">
            <p className="font-mono text-xl font-semibold text-folio-red sm:text-2xl">{enRiesgo}</p>
            <p className="text-xs text-folio-red">En riesgo</p>
          </div>
          <div className="rounded-lg border border-folio-amber/30 bg-folio-amber/5 p-3 sm:p-4">
            <p className="font-mono text-xl font-semibold text-folio-amber sm:text-2xl">{porRevisar}</p>
            <p className="text-xs text-folio-amber">Por revisar</p>
          </div>
          <div className="rounded-lg border border-folio-green/30 bg-folio-green/5 p-3 sm:p-4">
            <p className="font-mono text-xl font-semibold text-folio-green sm:text-2xl">{misClientes.length - enRiesgo - porRevisar}</p>
            <p className="text-xs text-folio-green">Al día</p>
          </div>
        </div>
      )}

      <div className="mt-8 flex flex-col gap-2.5">
        {pendientes.length === 0 ? (
          <p className="rounded-lg border border-dashed border-ash-light px-5 py-6 text-center text-sm text-ash">
            No tienes pendientes por ahora.
          </p>
        ) : (
          pendientes.map((item) => {
            if (item.origen === "tarea" && item.tarea) {
              const t = item.tarea;
              const vencida = estaVencida(t, hoyTexto);
              const ocupada = guardando.has(`t-${t.id}`);
              return (
                <div
                  key={`t-${t.id}`}
                  className={`flex flex-col gap-3 rounded-lg border bg-white/60 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 ${
                    vencida ? "border-folio-red/40" : "border-ink/10"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-magenta-deep">
                      <Link to={`/clientes/${t.clienteId}`} className="hover:underline">
                        {item.clienteNombre}
                      </Link>
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-medium text-ink">
                      {t.titulo}
                      <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide ${PRIORIDAD_INFO[t.prioridad].chip}`}>
                        {PRIORIDAD_INFO[t.prioridad].label}
                      </span>
                    </p>
                    {t.descripcion && <p className="mt-1 whitespace-pre-line text-xs text-ash">{t.descripcion}</p>}
                    <p className={`mt-1 font-mono text-[11px] ${vencida ? "text-folio-red" : "text-ash"}`}>
                      {t.fechaLimite
                        ? `${formatoFechaCorta(t.fechaLimite)} · ${etiquetaTiempo(diasEntreFechas(hoy, t.fechaLimite))}`
                        : "Sin fecha límite"}
                      {t.creadoPorNombre && <span className="text-ash"> · Asignada por {t.creadoPorNombre}</span>}
                      {t.estado === "en_progreso" && <span className="text-ash"> · {ESTADO_TAREA_LABEL.en_progreso}</span>}
                    </p>
                    <div className="mt-2">
                      <ArchivosTarea tarea={t} />
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {t.estado === "pendiente" && (
                      <button
                        disabled={ocupada}
                        onClick={() => cambiarEstadoTarea(t.id, "en_progreso")}
                        className="rounded-md border border-ink/15 px-3 py-2 text-xs font-medium text-ink transition-colors hover:border-magenta/40 hover:text-magenta-deep disabled:opacity-60"
                      >
                        Empezar
                      </button>
                    )}
                    <button
                      disabled={ocupada}
                      onClick={() => setTareaActiva(t)}
                      className="rounded-md bg-ink px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-magenta disabled:opacity-60"
                    >
                      Marcar hecha
                    </button>
                  </div>
                </div>
              );
            }

            const Icono = iconoObligacion(item.titulo);
            const dias = diasEntreFechas(hoy, item.fecha);
            const obligacionId = item.obligacionId!;
            const seEstaGuardando = guardando.has(obligacionId);
            return (
              <div
                key={`o-${obligacionId}`}
                className="flex items-center gap-3 rounded-lg border border-ink/10 bg-white/60 px-4 py-4 sm:px-5"
              >
                <Link to={`/clientes/${item.clienteId}`} className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-magenta/10 text-magenta-deep">
                    <Icono size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-magenta-deep">{item.clienteNombre}</p>
                    <p className="mt-0.5 truncate font-medium text-ink">{item.titulo}</p>
                    <p className="mt-1 font-mono text-[11px] text-ash">
                      {formatoFechaCorta(item.fecha)} · {etiquetaTiempo(dias)}
                    </p>
                  </div>
                </Link>
                <button
                  disabled={seEstaGuardando}
                  onClick={() => pedirSoporte(obligacionId)}
                  className="flex shrink-0 items-center gap-1.5 rounded-md bg-ink px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-magenta disabled:opacity-60"
                >
                  {seEstaGuardando ? <Loader2 size={13} className="animate-spin" /> : <Paperclip size={13} />}
                  Presentado
                </button>
              </div>
            );
          })
        )}
      </div>

      {tareasCompletadas.length > 0 && (
        <>
          <p className="mb-2 mt-9 font-mono text-[11px] uppercase tracking-wider text-ash">Tareas completadas recientemente</p>
          <div className="flex flex-col gap-2.5">
            {tareasCompletadas.map((t) => (
              <div
                key={t.id}
                className="rounded-lg border border-folio-green/20 bg-folio-green/5 px-4 py-4 sm:px-5"
              >
                <p className="text-xs font-medium text-ash">{t.clienteNombre}</p>
                <p className="mt-0.5 font-medium text-ink">{t.titulo}</p>
                <p className="mt-1 font-mono text-[11px] text-ash">
                  Completada {t.completadaEn ? formatoFechaCorta(t.completadaEn.slice(0, 10)) : ""}
                  {t.notaCierre && <span> · {t.notaCierre}</span>}
                </p>
                {t.archivos.length > 0 && (
                  <div className="mt-2">
                    <ArchivosTarea tarea={t} />
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      <Link
        to="/clientes"
        className="mt-10 inline-block font-mono text-xs uppercase tracking-wide text-magenta-deep underline underline-offset-4"
      >
        Ver mis clientes →
      </Link>

      {tareaActiva && (
        <CompletarTareaModal
          tarea={tareaActiva}
          onCerrar={() => setTareaActiva(null)}
          onConfirmar={async (nota) => {
            const resultado = await actualizarTarea(tareaActiva.id, { estado: "completada", notaCierre: nota });
            if (resultado.ok) setTareaActiva(null);
            return resultado;
          }}
        />
      )}
    </div>
  );
}
