// Seguimiento de lo pendiente del equipo: tareas asignadas, atrasos y clientes
// sin asignar. Es lo que la líder de equipo usa para que todo se cumpla a tiempo.
// Aquí NO aparece la bitácora de nadie.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, UserCog } from "lucide-react";
import { useApp } from "../context/AppContext";
import { api, type ApiEmpleado, type ApiTarea } from "../lib/api";
import { ESTADO_TAREA_LABEL, PRIORIDAD_INFO, estaAbierta, estaVencida, hoyISO } from "../lib/tareas";
import { formatoNombre } from "../lib/texto";
import { Cargando, tarjeta, Vacio } from "./contabilidad/ui";

type Filtro = "todas" | "vencidas" | "hoy" | "sin-recibir";

const diasDeAtraso = (limite: string, hoy: string) => Math.round((new Date(`${hoy}T12:00:00`).getTime() - new Date(`${limite}T12:00:00`).getTime()) / 86_400_000);

export default function Seguimiento() {
  const { usuarioActual, tareas, clientes } = useApp();
  const [equipo, setEquipo] = useState<ApiEmpleado[] | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const hoy = hoyISO();

  useEffect(() => {
    api.equipo().then((r) => setEquipo(r.employees)).catch(() => setEquipo([]));
  }, []);

  const abiertas = useMemo(() => tareas.filter(estaAbierta), [tareas]);
  const cumple = (t: ApiTarea) =>
    filtro === "todas" ? true : filtro === "vencidas" ? estaVencida(t, hoy) : filtro === "hoy" ? t.fechaLimite === hoy : t.estado === "pendiente";

  const personas = useMemo(() => {
    const mapa = new Map<string, { id: string; nombre: string; tareas: ApiTarea[] }>();
    for (const e of equipo ?? []) if (e.activo && e.rol !== "super_admin") mapa.set(String(e.id), { id: String(e.id), nombre: e.nombre, tareas: [] });
    for (const t of abiertas) {
      const id = t.asignadoA ?? "sin";
      const p = mapa.get(id) ?? { id, nombre: t.asignadoNombre ?? "Sin asignar", tareas: [] };
      p.tareas.push(t);
      mapa.set(id, p);
    }
    return [...mapa.values()]
      .map((p) => ({
        ...p,
        vencidas: p.tareas.filter((t) => estaVencida(t, hoy)).length,
        hoy: p.tareas.filter((t) => t.fechaLimite === hoy).length,
        sinRecibir: p.tareas.filter((t) => t.estado === "pendiente").length,
        enProceso: p.tareas.filter((t) => t.estado === "en_progreso").length,
        visibles: p.tareas
          .filter(cumple)
          .sort((a, b) => (a.fechaLimite || "9999").localeCompare(b.fechaLimite || "9999")),
      }))
      // Primero quienes tienen más atrasos.
      .sort((a, b) => b.vencidas - a.vencidas || b.sinRecibir - a.sinRecibir || b.tareas.length - a.tareas.length || a.nombre.localeCompare(b.nombre));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [equipo, abiertas, filtro, hoy]);

  const total = {
    abiertas: abiertas.length,
    vencidas: abiertas.filter((t) => estaVencida(t, hoy)).length,
    hoy: abiertas.filter((t) => t.fechaLimite === hoy).length,
    sinRecibir: abiertas.filter((t) => t.estado === "pendiente").length,
  };
  const sinResponsable = clientes.filter((c) => !c.responsableId).length;
  const sinRevisor = clientes.filter((c) => !c.revisorId).length;

  const FILTROS: { id: Filtro; titulo: string; n: number }[] = [
    { id: "todas", titulo: "Todas las abiertas", n: total.abiertas },
    { id: "vencidas", titulo: "Vencidas", n: total.vencidas },
    { id: "hoy", titulo: "Vencen hoy", n: total.hoy },
    { id: "sin-recibir", titulo: "Sin recibir", n: total.sinRecibir },
  ];

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 sm:px-8 sm:py-10">
      <p className="font-mono text-[11px] uppercase tracking-wider text-ash">{usuarioActual?.rol === "lider_equipo" ? "Líder de equipo" : "Gerencia"}</p>
      <h1 className="mt-1 font-display text-3xl font-semibold text-ink">Seguimiento del equipo</h1>
      <p className="mt-2 text-sm text-ash">Lo pendiente de cada persona, para que se cumpla a tiempo y sin que nada se quede olvidado.</p>

      <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        {FILTROS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filtro === f.id}
            onClick={() => setFiltro(f.id)}
            className={`rounded-lg border p-3 text-left transition-colors sm:p-4 ${
              filtro === f.id ? "border-ink bg-ink text-white" : f.id === "vencidas" && f.n > 0 ? "border-folio-red/30 bg-folio-red/5" : "border-ink/10 bg-white/60 hover:border-ink/30"
            }`}
          >
            <p className={`font-mono text-2xl font-semibold ${filtro === f.id ? "text-white" : f.id === "vencidas" && f.n > 0 ? "text-folio-red" : "text-ink"}`}>{f.n}</p>
            <p className={`text-xs ${filtro === f.id ? "text-white/80" : "text-ash"}`}>{f.titulo}</p>
          </button>
        ))}
      </div>

      {(sinResponsable > 0 || sinRevisor > 0) && (
        <Link to="/asignaciones" className="mt-4 flex items-center gap-2 rounded-lg border border-folio-amber/40 bg-folio-amber/10 px-4 py-3 text-sm text-ink hover:bg-folio-amber/15">
          <UserCog size={15} className="shrink-0 text-folio-amber" />
          <span>
            Asignaciones de clientes pendientes: <strong>{sinResponsable}</strong> sin responsable y <strong>{sinRevisor}</strong> sin revisor. <span className="font-semibold text-magenta-deep">Asignar ahora</span>
          </span>
        </Link>
      )}

      <div className="mt-6 flex flex-col gap-4">
        {equipo === null ? (
          <Cargando />
        ) : personas.length === 0 ? (
          <Vacio>Todavía no hay personas a tu cargo. Pide que te indiquen como coordinadora en «Cuentas y accesos».</Vacio>
        ) : (
          personas.map((p) => (
            <section key={p.id} className={`${tarjeta} p-4`}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 className="font-display text-lg font-semibold text-ink">{formatoNombre(p.nombre)}</h2>
                <p className="font-mono text-xs text-ash">
                  {p.tareas.length} abierta{p.tareas.length === 1 ? "" : "s"} · {p.enProceso} en proceso
                  {p.sinRecibir > 0 && <span className="text-folio-amber"> · {p.sinRecibir} sin recibir</span>}
                  {p.vencidas > 0 && <span className="font-semibold text-folio-red"> · {p.vencidas} vencida{p.vencidas === 1 ? "" : "s"}</span>}
                </p>
              </div>
              {p.visibles.length === 0 ? (
                <p className="mt-2 text-sm text-ash">{p.tareas.length === 0 ? "Sin tareas abiertas. Quizás tiene espacio para más." : "Nada en este filtro."}</p>
              ) : (
                <ul className="mt-3 flex flex-col divide-y divide-ink/5">
                  {p.visibles.map((t) => {
                    const vencida = estaVencida(t, hoy);
                    return (
                      <li key={t.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2.5">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-ink">{t.titulo}</p>
                          <p className="text-xs text-ash">
                            {t.clienteNombre} · {ESTADO_TAREA_LABEL[t.estado]}
                            {t.estado === "pendiente" && !t.vistaEn && " · aún no la ha visto"}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 text-xs">
                          <span className={`rounded-full border px-2 py-0.5 ${PRIORIDAD_INFO[t.prioridad].chip}`}>{PRIORIDAD_INFO[t.prioridad].label}</span>
                          {t.fechaLimite ? (
                            <span className={`flex items-center gap-1 font-mono ${vencida ? "font-semibold text-folio-red" : t.fechaLimite === hoy ? "font-semibold text-folio-amber" : "text-ash"}`}>
                              {vencida && <AlertTriangle size={12} />}
                              {vencida ? `vencida hace ${diasDeAtraso(t.fechaLimite, hoy)} d` : t.fechaLimite === hoy ? "vence hoy" : t.fechaLimite}
                            </span>
                          ) : (
                            <span className="font-mono text-ash">sin fecha</span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ))
        )}
      </div>
      <p className="mt-6 text-xs text-ash">
        Para cambiar fechas, reasignar o escribir un comentario, entra a <Link to="/tareas" className="font-semibold text-magenta-deep hover:underline">Asignar tareas</Link>.
      </p>
    </div>
  );
}
