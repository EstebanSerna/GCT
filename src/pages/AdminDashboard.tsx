import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { formatoNombre } from "../lib/texto";
import { Stamp } from "../components/Stamp";
import { MensajeDelDia } from "../components/MensajeDelDia";
import { MENSAJES_GERENTE, mensajeDelDia } from "../data/mensajes";
import { diasEntreFechas, etiquetaTiempo } from "../lib/obligaciones";
import { proximaPendiente, riesgoDe } from "../lib/riesgo";
import { ResumenDiario } from "../components/ResumenDiario";
import { estaAbierta, estaVencida, hoyISO } from "../lib/tareas";

export default function AdminDashboard() {
  const { clientes, tareas } = useApp();

  const hoyTexto = hoyISO();
  const abiertas = tareas.filter(estaAbierta);
  // Carga de trabajo: tareas abiertas por persona (las sin asignar quedan juntas).
  const cargaPorPersona = Array.from(
    abiertas
      .reduce((mapa, t) => {
        const clave = t.asignadoA ?? "sin-asignar";
        const actual = mapa.get(clave) ?? { nombre: t.asignadoNombre ? formatoNombre(t.asignadoNombre) : "Sin asignar", abiertas: 0, vencidas: 0 };
        actual.abiertas += 1;
        if (estaVencida(t, hoyTexto)) actual.vencidas += 1;
        return mapa.set(clave, actual);
      }, new Map<string, { nombre: string; abiertas: number; vencidas: number }>())
      .values()
  ).sort((a, b) => b.vencidas - a.vencidas || b.abiertas - a.abiertas);
  const maxAbiertas = Math.max(1, ...cargaPorPersona.map((p) => p.abiertas));

  const hoyDate = new Date();
  const conRiesgo = clientes.map((c) => ({ cliente: c, riesgo: riesgoDe(c, hoyDate) }));
  const rojos = conRiesgo.filter((x) => x.riesgo === "rojo");
  const ambar = conRiesgo.filter((x) => x.riesgo === "amber");
  const verdes = conRiesgo.filter((x) => x.riesgo === "verde");
  const sinCalendario = conRiesgo.filter((x) => x.riesgo === "sin");

  const hoy = hoyDate.toLocaleDateString("es-CO", { day: "numeric", month: "long" });

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 sm:px-8 sm:py-10">
      <p className="font-mono text-[11px] uppercase tracking-wider text-ash">Panel de gerencia · {hoy}</p>
      <h1 className="mt-1 font-display text-3xl font-semibold text-ink">Cómo va la firma hoy</h1>

      <div className="mt-6">
        <MensajeDelDia mensaje={mensajeDelDia(MENSAJES_GERENTE)} flor />
      </div>

      {/* Semáforo de riesgo */}
      <section className="mt-9">
        <h2 className="font-display text-lg font-semibold text-ink">Semáforo de riesgo por cliente</h2>
        <p className="mt-1 text-sm text-ash">
          Según los días que faltan para el próximo vencimiento pendiente.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          <div className="rounded-lg border border-folio-red/30 bg-folio-red/5 p-3 sm:p-4">
            <p className="font-mono text-xl font-semibold text-folio-red sm:text-2xl">{rojos.length}</p>
            <p className="text-xs text-folio-red">En riesgo</p>
          </div>
          <div className="rounded-lg border border-folio-amber/30 bg-folio-amber/5 p-3 sm:p-4">
            <p className="font-mono text-xl font-semibold text-folio-amber sm:text-2xl">{ambar.length}</p>
            <p className="text-xs text-folio-amber">Por revisar</p>
          </div>
          <div className="rounded-lg border border-folio-green/30 bg-folio-green/5 p-3 sm:p-4">
            <p className="font-mono text-xl font-semibold text-folio-green sm:text-2xl">{verdes.length}</p>
            <p className="text-xs text-folio-green">Al día</p>
          </div>
          <div className="rounded-lg border border-ash-light/50 bg-white/50 p-3 sm:p-4">
            <p className="font-mono text-xl font-semibold text-ash sm:text-2xl">{sinCalendario.length}</p>
            <p className="text-xs text-ash">Sin calendario</p>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-2">
          {clientes.length === 0 ? (
            <p className="rounded-lg border border-dashed border-ash-light px-5 py-6 text-center text-sm text-ash">
              Todavía no hay clientes cargados.
            </p>
          ) : (
            [...rojos, ...ambar, ...sinCalendario, ...verdes].map(({ cliente, riesgo }) => {
              const proxima = proximaPendiente(cliente);
              return (
                <Link
                  key={cliente.id}
                  to={`/clientes/${cliente.id}`}
                  className="flex items-center justify-between gap-3 rounded-lg border border-ink/10 bg-white/60 px-4 py-3 hover:border-magenta/40"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{cliente.nombre}</p>
                    <p className="truncate text-xs text-ash">
                      {proxima
                        ? `${proxima.tipo} · ${etiquetaTiempo(diasEntreFechas(hoyDate, proxima.vencimiento))}`
                        : "Sin vencimientos pendientes cargados"}
                    </p>
                  </div>
                  <Stamp estado={riesgo} compact />
                </Link>
              );
            })
          )}
        </div>
      </section>

      {/* Carga de trabajo */}
      <section className="mt-10">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-ink">Carga de trabajo del equipo</h2>
            <p className="mt-1 text-sm text-ash">Tareas abiertas por persona, para repartir el trabajo a tiempo.</p>
          </div>
          <Link to="/tareas" className="font-mono text-xs uppercase tracking-wide text-magenta-deep underline underline-offset-4">
            Asignar y auditar tareas →
          </Link>
        </div>
        <div className="mt-4 flex flex-col gap-2.5">
          {cargaPorPersona.length === 0 && (
            <p className="rounded-lg border border-dashed border-ash-light px-5 py-6 text-center text-sm text-ash">
              No hay tareas abiertas. Cuando asignes tareas al equipo, aquí verás cómo va la carga de cada quien.
            </p>
          )}
          {cargaPorPersona.map((p) => (
            <div key={p.nombre} className="rounded-lg border border-ink/10 bg-white/60 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
                <span className="font-medium text-ink">{p.nombre}</span>
                <span className="shrink-0 font-mono text-xs text-ash">
                  {p.abiertas} abierta{p.abiertas === 1 ? "" : "s"}
                  {p.vencidas > 0 && <span className="text-folio-red"> · {p.vencidas} vencida{p.vencidas === 1 ? "" : "s"}</span>}
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-ink/10">
                <div
                  className={`h-full rounded-full ${p.vencidas > 0 ? "bg-folio-red" : "bg-folio-green"}`}
                  style={{ width: `${Math.round((p.abiertas / maxAbiertas) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <ResumenDiario />
    </div>
  );
}
