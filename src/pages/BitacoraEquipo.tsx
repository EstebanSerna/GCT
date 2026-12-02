// Bitácora del equipo: SOLO gerencia. Lo que hace cada persona, el tiempo por
// cliente y lo que rinde cada uno. La líder de equipo no entra aquí.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Download, Lock, Upload } from "lucide-react";
import { api, ApiError, type AnalisisBitacora, type ApiBloque, type DiaBitacora, type OpcionesBitacora } from "../lib/api";
import { descargarExcel } from "../lib/excel";
import { duracion, fechaLarga, hojaBitacora, hoyLocal, nombreMes } from "../lib/bitacora";
import { sumarDiasLocal } from "../lib/fechasLocal";
import { formatoNombre } from "../lib/texto";
import { Aviso, Boton, Cargando, entrada, tarjeta, Vacio } from "./contabilidad/ui";
import { TarjetaBloque } from "./Bitacora";

type Pestana = "dias" | "clientes" | "resumen";
const PESTANAS: { id: Pestana; titulo: string }[] = [
  { id: "dias", titulo: "Día a día" },
  { id: "clientes", titulo: "Por cliente" },
  { id: "resumen", titulo: "Por tipo y persona" },
];

const mensaje = (e: unknown, defecto: string) => (e instanceof ApiError || e instanceof Error ? e.message : defecto);
const pesos = (n: number) => n.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });

/** Barra proporcional para comparar tiempos de un vistazo. */
function Barra({ valor, maximo }: { valor: number; maximo: number }) {
  return (
    <div className="h-1.5 w-full rounded-full bg-ink/5" aria-hidden>
      <div className="h-1.5 rounded-full bg-magenta/70" style={{ width: `${maximo ? Math.max(2, (valor / maximo) * 100) : 0}%` }} />
    </div>
  );
}

function DiaADia() {
  const hoy = hoyLocal();
  const [desde, setDesde] = useState(hoy);
  const [hasta, setHasta] = useState(hoy);
  const [persona, setPersona] = useState("");
  const [cliente, setCliente] = useState("");
  const [datos, setDatos] = useState<Awaited<ReturnType<typeof api.bitacoraEquipo>> | null>(null);
  const [opciones, setOpciones] = useState<OpcionesBitacora | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [corrigiendo, setCorrigiendo] = useState<string | null>(null);

  const cargar = useCallback(() => {
    setError(null);
    return api
      .bitacoraEquipo(desde, hasta, persona, cliente)
      .then(setDatos)
      .catch((e) => setError(mensaje(e, "No se pudo cargar la bitácora.")));
  }, [desde, hasta, persona, cliente]);

  useEffect(() => {
    void cargar();
  }, [cargar]);
  useEffect(() => {
    api.opcionesBitacora().then(setOpciones).catch(() => undefined);
  }, []);

  const rapido = (d: string, h: string) => {
    setDesde(d);
    setHasta(h);
  };
  const porFecha = useMemo(() => {
    const mapa = new Map<string, { dias: DiaBitacora[]; bloques: ApiBloque[] }>();
    for (const d of datos?.dias ?? []) mapa.set(d.fecha, { dias: [...(mapa.get(d.fecha)?.dias ?? []), d], bloques: mapa.get(d.fecha)?.bloques ?? [] });
    for (const b of datos?.bloques ?? []) mapa.set(b.fecha, { dias: mapa.get(b.fecha)?.dias ?? [], bloques: [...(mapa.get(b.fecha)?.bloques ?? []), b] });
    return [...mapa.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [datos]);

  async function exportar() {
    if (!datos) return;
    const titulo = desde === hasta ? fechaLarga(desde) : `${desde} a ${hasta}`;
    await descargarExcel(hojaBitacora(datos.bloques, titulo), `bitacora-gct-${desde}${desde === hasta ? "" : `-a-${hasta}`}.xlsx`);
  }

  return (
    <>
      <div className="mt-5 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-ash">
          Desde
          <input type="date" className={entrada} max={hoy} value={desde} onChange={(e) => setDesde(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-ash">
          Hasta
          <input type="date" className={entrada} max={hoy} min={desde} value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-ash">
          Persona
          <select className={entrada} value={persona} onChange={(e) => setPersona(e.target.value)}>
            <option value="">Todas</option>
            {datos?.personas.map((p) => (
              <option key={p.id} value={p.id}>
                {formatoNombre(p.nombre)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-ash">
          Empresa
          <select className={entrada} value={cliente} onChange={(e) => setCliente(e.target.value)}>
            <option value="">Todas</option>
            {opciones?.clientes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        {[
          ["Hoy", hoy, hoy],
          ["Ayer", sumarDiasLocal(hoy, -1), sumarDiasLocal(hoy, -1)],
          ["Últimos 7 días", sumarDiasLocal(hoy, -6), hoy],
          ["Este mes", `${hoy.slice(0, 8)}01`, hoy],
        ].map(([t, d, h]) => (
          <button key={t} type="button" onClick={() => rapido(d, h)} className="rounded-full border border-ink/15 bg-white/70 px-3 py-1.5 font-semibold text-ash hover:text-ink">
            {t}
          </button>
        ))}
        <Boton variante="secundario" className="ml-auto !px-3 !py-1.5 !text-xs" onClick={exportar} disabled={!datos || datos.bloques.length === 0}>
          <Download size={13} /> Exportar a Excel
        </Boton>
      </div>

      {error && (
        <div className="mt-4">
          <Aviso>{error}</Aviso>
        </div>
      )}
      {!datos ? (
        <Cargando />
      ) : porFecha.length === 0 ? (
        <div className="mt-6">
          <Vacio>No hay registros en ese rango.</Vacio>
        </div>
      ) : (
        porFecha.map(([fecha, { dias, bloques }]) => (
          <section key={fecha} className="mt-8">
            <h2 className="font-display text-lg font-semibold text-ink">{fechaLarga(fecha)}</h2>
            {dias.length > 0 && (
              <div className={`${tarjeta} mt-3 overflow-x-auto`}>
                <table className="w-full min-w-[34rem] text-left text-sm">
                  <thead className="font-mono text-[10px] uppercase tracking-wider text-ash">
                    <tr>
                      <th className="px-4 py-2">Persona</th>
                      <th className="px-2 py-2">Jornada</th>
                      <th className="px-2 py-2">Registrado</th>
                      <th className="px-2 py-2">Sin registrar</th>
                      <th className="px-2 py-2">Pendientes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dias.map((d) => (
                      <tr key={d.empleadoId} className="border-t border-ink/5">
                        <td className="px-4 py-2 font-medium text-ink">{formatoNombre(d.empleadoNombre)}</td>
                        <td className="px-2 py-2 font-mono text-xs text-ash">
                          {d.entrada ? `${d.entrada} – ${d.salida ?? "…"}` : "sin marcar"}
                          {d.jornadaMin !== null && <span className="text-ink"> · {duracion(d.jornadaMin)}</span>}
                        </td>
                        <td className={`px-2 py-2 font-mono text-xs ${d.bloques === 0 ? "text-folio-red" : "text-ink"}`}>
                          {d.bloques === 0 ? "nada registrado" : duracion(d.registradoMin)}
                        </td>
                        <td className="px-2 py-2 font-mono text-xs">
                          {d.sinRegistrarMin > 0 ? (
                            <span className="inline-flex items-center gap-1 text-folio-amber" title={d.huecos.map((h) => `${h.desde}–${h.hasta}`).join(", ")}>
                              <AlertTriangle size={12} /> {duracion(d.sinRegistrarMin)}
                            </span>
                          ) : (
                            <span className="text-ash">—</span>
                          )}
                        </td>
                        <td className="px-2 py-2 font-mono text-xs text-ink">{d.pendientes || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {bloques.length > 0 && (
              <div className={`${tarjeta} mt-3 overflow-x-auto`}>
                <table className="w-full min-w-[46rem] text-left text-sm">
                  <thead className="font-mono text-[10px] uppercase tracking-wider text-ash">
                    <tr>
                      <th className="px-4 py-2">Hora</th>
                      <th className="px-2 py-2">Colaborador</th>
                      <th className="px-2 py-2">Empresa</th>
                      <th className="px-2 py-2">Tareas realizadas</th>
                      <th className="px-2 py-2">Pendientes</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {bloques.map((b) => (
                      <tr key={b.id} className={`border-t border-ink/5 align-top ${b.anulada ? "text-ash line-through decoration-ash/50" : ""}`}>
                        <td className="whitespace-nowrap px-4 py-2 font-mono text-xs">
                          {b.horaInicio} – {b.horaFin ?? "en curso"}
                          <span className="block text-ash">{duracion(b.minutos)}</span>
                        </td>
                        <td className="px-2 py-2">{formatoNombre(b.empleadoNombre).split(" ").slice(0, 2).join(" ")}</td>
                        <td className="px-2 py-2">
                          {b.destino}
                          <span className="block font-mono text-[10px] uppercase text-ash">{b.tipoNombre}</span>
                        </td>
                        <td className="px-2 py-2">
                          {b.descripcion || <span className="text-ash">(sin descripción)</span>}
                          {b.anulada && <span className="block text-xs not-italic">Anulada: {b.anuladaMotivo}</span>}
                        </td>
                        <td className="px-2 py-2">{b.resultado === "pendiente" ? <span className="text-folio-amber">{b.pendienteDetalle}</span> : <span className="text-folio-green">ok</span>}</td>
                        <td className="px-2 py-2">
                          {!b.anulada && !b.enCurso && opciones && (
                            <button type="button" className="text-xs font-semibold text-magenta-deep hover:underline" onClick={() => setCorrigiendo(corrigiendo === b.id ? null : b.id)}>
                              Corregir
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {opciones &&
              bloques
                .filter((b) => b.id === corrigiendo)
                .map((b) => (
                  <div key={b.id} className="mt-3">
                    <TarjetaBloque
                      b={b}
                      persona={`Corrigiendo lo de ${formatoNombre(b.empleadoNombre)}`}
                      opciones={opciones}
                      puedeCorregir
                      alCambiar={() => {
                        setCorrigiendo(null);
                        void cargar();
                      }}
                      alError={setError}
                    />
                  </div>
                ))}
          </section>
        ))
      )}
      <p className="mt-6 text-xs text-ash">
        Se marca «sin registrar» cuando pasan {datos?.minutosHueco ?? 30} minutos o más dentro de la jornada marcada sin ninguna actividad anotada. Lo anulado no suma.
      </p>
    </>
  );
}

function Analisis({ vista }: { vista: "clientes" | "resumen" }) {
  const [mes, setMes] = useState(hoyLocal().slice(0, 7));
  const [datos, setDatos] = useState<AnalisisBitacora | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [orden, setOrden] = useState<"horas" | "menor" | "mayor">("horas");

  useEffect(() => {
    setDatos(null);
    api.analisisBitacora(mes).then(setDatos).catch((e) => setError(mensaje(e, "No se pudo cargar el análisis.")));
  }, [mes]);

  const clientes = useMemo(() => {
    const lista = [...(datos?.porCliente ?? [])];
    if (orden === "menor") lista.sort((a, b) => (a.valorHora ?? Infinity) - (b.valorHora ?? Infinity));
    if (orden === "mayor") lista.sort((a, b) => (b.valorHora ?? -1) - (a.valorHora ?? -1));
    return lista;
  }, [datos, orden]);

  return (
    <>
      <div className="mt-5 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-ash">
          Mes
          <input type="month" className={entrada} max={hoyLocal().slice(0, 7)} value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
        </label>
        {vista === "clientes" && (
          <label className="flex flex-col gap-1 text-xs text-ash">
            Ordenar por
            <select className={entrada} value={orden} onChange={(e) => setOrden(e.target.value as typeof orden)}>
              <option value="horas">Más horas dedicadas</option>
              <option value="menor">Menos rinde por hora</option>
              <option value="mayor">Más rinde por hora</option>
            </select>
          </label>
        )}
      </div>
      {error && (
        <div className="mt-4">
          <Aviso>{error}</Aviso>
        </div>
      )}
      {!datos ? (
        <Cargando />
      ) : datos.totalMin === 0 ? (
        <div className="mt-6">
          <Vacio>No hay actividades registradas en {nombreMes(mes)}.</Vacio>
        </div>
      ) : vista === "clientes" ? (
        <>
          <p className="mt-4 text-sm text-ash">
            {nombreMes(mes)}: <strong className="text-ink">{duracion(datos.totalMin)}</strong> registradas, de las cuales {duracion(datos.internosMin)} fueron trabajo interno de GCT.
          </p>
          {datos.sinHonorarios > 0 && (
            <div className="mt-3">
              <Aviso tipo="nota">{datos.sinHonorarios} cliente{datos.sinHonorarios === 1 ? "" : "s"} sin honorarios cargados: no se puede calcular lo que rinde su hora. Cárgalos en la ficha del cliente.</Aviso>
            </div>
          )}
          <div className="mt-4 flex flex-col gap-2.5">
            {clientes.map((c) => (
              <div key={c.clienteId} className={`${tarjeta} px-4 py-3`}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <p className="min-w-0 font-semibold text-ink">{c.nombre}</p>
                  <p className="font-mono text-sm text-ink">{duracion(c.minutos)}</p>
                </div>
                <div className="mt-1.5">
                  <Barra valor={c.minutos} maximo={datos.porCliente[0]?.minutos ?? 0} />
                </div>
                <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-ash">
                  <span>Honorarios: {c.honorarios ? pesos(c.honorarios) : "sin cargar"}</span>
                  <span>
                    Hora que rinde: <strong className={c.valorHora ? "text-ink" : ""}>{c.valorHora ? pesos(c.valorHora) : "—"}</strong>
                  </span>
                  <span>{c.personas.map((p) => `${formatoNombre(p.nombre).split(" ")[0]} ${duracion(p.minutos)}`).join(" · ")}</span>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-5 text-xs text-ash">
            «Hora que rinde» = honorarios mensuales ÷ horas dedicadas ese mes. Es lo que la firma recibe por cada hora que le dedica a ese cliente; no descuenta el costo del equipo.
          </p>
        </>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-2">
          <section>
            <h2 className="font-display text-lg font-semibold text-ink">Por tipo de trabajo</h2>
            <div className="mt-3 flex flex-col gap-2.5">
              {datos.porTipo.map((t) => (
                <div key={t.id}>
                  <div className="flex justify-between text-sm">
                    <span className="text-ink">{t.nombre}</span>
                    <span className="font-mono text-xs text-ash">
                      {duracion(t.minutos)} · {Math.round((t.minutos / datos.totalMin) * 100)}%
                    </span>
                  </div>
                  <Barra valor={t.minutos} maximo={datos.porTipo[0].minutos} />
                </div>
              ))}
            </div>
          </section>
          <section>
            <h2 className="font-display text-lg font-semibold text-ink">Por persona</h2>
            <div className="mt-3 flex flex-col gap-2.5">
              {datos.porPersona.map((p) => (
                <div key={p.nombre}>
                  <div className="flex justify-between text-sm">
                    <span className="text-ink">{formatoNombre(p.nombre)}</span>
                    <span className="font-mono text-xs text-ash">
                      {duracion(p.minutos)} · {p.dias} día{p.dias === 1 ? "" : "s"}
                    </span>
                  </div>
                  <Barra valor={p.minutos} maximo={datos.porPersona[0].minutos} />
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </>
  );
}

export default function BitacoraEquipo() {
  const [pestana, setPestana] = useState<Pestana>("dias");
  return (
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-10">
      <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-ash">
        <Lock size={11} /> Solo gerencia
      </p>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold text-ink">Bitácora del equipo</h1>
        <Link to="/bitacora-equipo/importar" className="flex items-center gap-1.5 rounded-full border border-ink/15 bg-white/80 px-3.5 py-1.5 text-xs font-semibold text-ink/80 hover:border-magenta/40 hover:text-magenta-deep">
          <Upload size={13} /> Importar historial del Excel
        </Link>
      </div>
      <p className="mt-2 text-sm text-ash">Qué hace cada persona, cuánto tiempo le dedica a cada cliente y lo que rinde cada uno.</p>
      <div className="mt-5 flex flex-wrap gap-2 border-b border-ink/10 pb-3">
        {PESTANAS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={pestana === p.id}
            onClick={() => setPestana(p.id)}
            className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${pestana === p.id ? "border-ink bg-ink text-white" : "border-ink/15 bg-white/70 text-ash hover:text-ink"}`}
          >
            {p.titulo}
          </button>
        ))}
      </div>
      {pestana === "dias" ? <DiaADia /> : <Analisis key={pestana} vista={pestana} />}
    </div>
  );
}
