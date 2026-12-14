// Mi bitácora: lo que hice hoy, en qué empresa y cuánto tiempo. La ven solo la
// propia persona y la gerencia (la líder de equipo no ve la de nadie).
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronLeft, ChevronRight, Clock, Pencil, Play, Plus, Square, Trash2 } from "lucide-react";
import { useApp } from "../context/AppContext";
import { api, ApiError, type ApiBloque, type OpcionesBitacora, type ResumenJornada } from "../lib/api";
import { duracion, fechaLarga, hoyLocal } from "../lib/bitacora";
import { sumarDiasLocal } from "../lib/fechasLocal";
import { rutaMisTareas } from "../lib/tareas";
import { Aviso, Boton, Campo, Cargando, entrada, tarjeta, Vacio } from "./contabilidad/ui";
import {
  CamposCierre,
  CamposDestino,
  cierreADatos,
  cierreVacio,
  destinoADatos,
  destinoVacio,
  faltaEnCierre,
  type ValoresCierre,
  type ValoresDestino,
} from "../components/CamposBitacora";

const mensaje = (e: unknown, defecto: string) => (e instanceof ApiError || e instanceof Error ? e.message : defecto);

/** Un rato de la bitácora, con sus acciones si todavía se puede corregir. */
export function TarjetaBloque({
  b,
  opciones,
  puedeCorregir,
  alCambiar,
  alError,
  persona,
}: {
  persona?: string;
  b: ApiBloque;
  opciones: OpcionesBitacora;
  puedeCorregir: boolean;
  alCambiar: () => void;
  alError: (m: string) => void;
}) {
  const [editando, setEditando] = useState(false);
  const [anulando, setAnulando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [destino, setDestino] = useState<ValoresDestino>({
    destino: b.clienteId ? `c:${b.clienteId}` : `k:${b.categoria}`,
    tipo: b.tipo,
    tareaId: b.tareaId ?? "",
  });
  const [cierre, setCierre] = useState<ValoresCierre>({
    descripcion: b.descripcion,
    resultado: b.resultado,
    pendienteDetalle: b.pendienteDetalle,
    pendienteFecha: "",
    finalizarTarea: false,
  });
  const [horas, setHoras] = useState({ inicio: b.horaInicio, fin: b.horaFin ?? "" });

  async function guardar() {
    setGuardando(true);
    try {
      const datos = { ...destinoADatos(destino), ...cierreADatos(cierre), horaInicio: horas.inicio, horaFin: horas.fin };
      // La tarea vinculada fija la empresa; no se reenvía para no cambiarla por accidente.
      delete datos.finalizarTarea;
      if (b.tareaId) {
        delete datos.clienteId;
        delete datos.categoria;
        datos.tareaId = b.tareaId;
      }
      await api.corregirActividad(b.id, datos);
      setEditando(false);
      alCambiar();
    } catch (e) {
      alError(mensaje(e, "No se pudo guardar el cambio."));
    } finally {
      setGuardando(false);
    }
  }

  async function anular() {
    setGuardando(true);
    try {
      await api.anularActividad(b.id, motivo);
      setAnulando(false);
      alCambiar();
    } catch (e) {
      alError(mensaje(e, "No se pudo anular."));
    } finally {
      setGuardando(false);
    }
  }

  if (editando) {
    return (
      <div className={`${tarjeta} flex flex-col gap-4 p-4`}>
        <div className="grid grid-cols-2 gap-3 sm:w-72">
          <Campo etiqueta="Hora de inicio">
            <input type="time" className={entrada} value={horas.inicio} onChange={(e) => setHoras({ ...horas, inicio: e.target.value })} />
          </Campo>
          <Campo etiqueta="Hora final">
            <input type="time" className={entrada} value={horas.fin} onChange={(e) => setHoras({ ...horas, fin: e.target.value })} />
          </Campo>
        </div>
        <CamposDestino opciones={opciones} valor={destino} onChange={setDestino} conTarea={false} bloqueado={!!b.tareaId} />
        {b.tareaId && <p className="text-xs text-ash">Vinculada a la tarea «{b.tareaTitulo}»: la empresa la fija esa tarea.</p>}
        <CamposCierre valor={cierre} onChange={setCierre} hayTarea={false} esCliente={destino.destino.startsWith("c:") || !!b.tareaId} />
        <div className="flex gap-2">
          <Boton ocupado={guardando} onClick={guardar}>
            Guardar cambios
          </Boton>
          <Boton variante="secundario" onClick={() => setEditando(false)}>
            Cancelar
          </Boton>
        </div>
      </div>
    );
  }

  return (
    <div className={`${tarjeta} p-4`}>
      {persona && <p className="mb-1 text-xs font-semibold text-magenta-deep">{persona}</p>}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <p className="font-mono text-sm font-semibold text-ink">
          {b.horaInicio} – {b.horaFin}
          <span className="ml-2 font-normal text-ash">{duracion(b.minutos)}</span>
        </p>
        <p className="min-w-0 text-sm font-semibold text-ink">{b.destino}</p>
      </div>
      <p className="mt-0.5 font-mono text-[11px] uppercase tracking-wide text-ash">
        {b.tipoNombre}
        {b.editada && " · corregida"}
      </p>
      <p className="mt-2 whitespace-pre-line text-sm text-ink/90">{b.descripcion}</p>
      {b.tareaTitulo && <p className="mt-1 text-xs text-ash">Tarea: {b.tareaTitulo}</p>}
      {b.resultado === "pendiente" && (
        <p className="mt-2 rounded-md border border-folio-amber/40 bg-folio-amber/10 px-3 py-1.5 text-xs text-ink">
          <strong>Pendiente:</strong> {b.pendienteDetalle}
          {b.pendienteTareaId && <span className="text-ash"> · quedó en tus tareas</span>}
        </p>
      )}
      {puedeCorregir && !anulando && (
        <div className="mt-3 flex gap-3 text-xs">
          <button type="button" onClick={() => setEditando(true)} className="flex items-center gap-1 font-semibold text-ash hover:text-ink">
            <Pencil size={12} /> Corregir
          </button>
          <button type="button" onClick={() => setAnulando(true)} className="flex items-center gap-1 font-semibold text-ash hover:text-folio-red">
            <Trash2 size={12} /> Anular
          </button>
        </div>
      )}
      {anulando && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Campo etiqueta="Motivo" className="min-w-[14rem] flex-1">
            <input className={entrada} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Ej.: Lo registré dos veces" />
          </Campo>
          <Boton variante="peligro" ocupado={guardando} onClick={anular}>
            Anular
          </Boton>
          <Boton variante="secundario" onClick={() => setAnulando(false)}>
            Cancelar
          </Boton>
        </div>
      )}
    </div>
  );
}

/** La jornada del día contra lo que se ha registrado. */
function Jornada({ dia, esHoy, minutosHueco }: { dia: ResumenJornada; esHoy: boolean; minutosHueco: number }) {
  return (
    <div className={`${tarjeta} p-4`}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Entrada", dia.entrada ?? "—"],
          ["Salida", dia.salida ?? (esHoy && dia.entrada ? "en curso" : "—")],
          ["Jornada", dia.jornadaMin !== null ? duracion(dia.jornadaMin) : "—"],
          ["Registrado", duracion(dia.registradoMin)],
        ].map(([t, v]) => (
          <div key={t}>
            <p className="font-mono text-[10px] uppercase tracking-wider text-ash">{t}</p>
            <p className="font-mono text-lg font-semibold text-ink">{v}</p>
          </div>
        ))}
      </div>
      {dia.huecos.length > 0 && (
        <div className="mt-3 rounded-lg border border-folio-amber/40 bg-folio-amber/10 px-3 py-2.5 text-sm text-ink">
          <p className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle size={14} className="text-folio-amber" /> Te faltan {duracion(dia.sinRegistrarMin)} por registrar
          </p>
          <ul className="mt-1 text-xs text-ash">
            {dia.huecos.map((h) => (
              <li key={h.desde}>
                De {h.desde} a {h.hasta} ({duracion(h.minutos)}) sin registrar
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-ash">Se marca cuando pasan {minutosHueco} minutos o más sin actividad. Usa «Registrar un rato que ya pasó».</p>
        </div>
      )}
      {dia.entrada === null && esHoy && <p className="mt-3 text-xs text-ash">Aún no marcas tu entrada de hoy. Puedes hacerlo en «Marcar asistencia».</p>}
    </div>
  );
}

export default function Bitacora() {
  const { usuarioActual } = useApp();
  const hoy = hoyLocal();
  const [fecha, setFecha] = useState(hoy);
  const [opciones, setOpciones] = useState<OpcionesBitacora | null>(null);
  const [datos, setDatos] = useState<Awaited<ReturnType<typeof api.miBitacora>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [ahora, setAhora] = useState(() => Date.now());

  // Iniciar
  const [destino, setDestino] = useState<ValoresDestino>(destinoVacio);
  // Terminar la actividad en curso
  const [cierre, setCierre] = useState<ValoresCierre>(cierreVacio);
  const [horaFinManual, setHoraFinManual] = useState("");
  // Registrar un rato que ya pasó
  const [manualAbierto, setManualAbierto] = useState(false);
  const [manual, setManual] = useState({ inicio: "", fin: "" });
  const [destinoManual, setDestinoManual] = useState<ValoresDestino>(destinoVacio);
  const [cierreManual, setCierreManual] = useState<ValoresCierre>(cierreVacio);

  const cargar = useCallback(
    () =>
      api
        .miBitacora(fecha === hoy ? undefined : fecha)
        .then(setDatos)
        .catch((e) => setError(mensaje(e, "No se pudo cargar tu bitácora."))),
    [fecha, hoy]
  );

  useEffect(() => {
    api.opcionesBitacora().then(setOpciones).catch((e) => setError(mensaje(e, "No se pudieron cargar las opciones.")));
  }, []);
  useEffect(() => {
    void cargar();
  }, [cargar]);
  // El reloj de la actividad en curso y el aviso de huecos se mueven cada medio minuto.
  useEffect(() => {
    const t = window.setInterval(() => {
      setAhora(Date.now());
      if (fecha === hoy) void cargar();
    }, 30_000);
    return () => window.clearInterval(t);
  }, [cargar, fecha, hoy]);

  const enCurso = datos?.enCurso ?? null;
  const esHoy = fecha === hoy;
  const transcurrido = enCurso ? Math.max(0, Math.round((ahora - new Date(enCurso.inicio).getTime()) / 60_000)) : 0;
  const quedoAbierta = !!enCurso && enCurso.fecha !== hoy;
  // Por qué el botón está apagado, dicho en palabras (null si ya se puede guardar).
  const faltaTerminar = !enCurso
    ? null
    : quedoAbierta && !horaFinManual
      ? "Escribe a qué hora terminaste ese día (con a. m. o p. m.)."
      : quedoAbierta && horaFinManual <= enCurso.horaInicio
        ? `La hora en que terminaste va después de las ${enCurso.horaInicio}.`
        : faltaEnCierre(cierre);
  const faltaManual =
    !manual.inicio || !manual.fin
      ? "Escribe la hora de inicio y la hora final (con a. m. o p. m.)."
      : manual.fin <= manual.inicio
        ? "La hora final va después de la de inicio."
        : !destinoManual.tipo || (!destinoManual.destino && !destinoManual.tareaId)
          ? "Elige la empresa y el tipo de trabajo."
          : faltaEnCierre(cierreManual);
  const ultimoFin = useMemo(() => [...(datos?.bloques ?? [])].reverse().find((b) => b.horaFin)?.horaFin ?? "", [datos]);

  const avisar = (m: string) => {
    setAviso(m);
    window.setTimeout(() => setAviso(null), 4000);
  };

  async function accion(fn: () => Promise<unknown>, ok: string, despues?: () => void) {
    setError(null);
    setOcupado(true);
    try {
      await fn();
      despues?.();
      avisar(ok);
      await cargar();
    } catch (e) {
      setError(mensaje(e, "No se pudo guardar."));
      // El aviso de error sale arriba; si la persona estaba abajo, no lo vería.
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setOcupado(false);
    }
  }

  const iniciar = () =>
    accion(() => api.iniciarActividad(destinoADatos(destino)), "Actividad iniciada. El reloj ya corre.", () => setDestino(destinoVacio));

  const terminar = () =>
    accion(
      () => api.terminarActividad(enCurso!.id, { ...cierreADatos(cierre), ...(horaFinManual ? { horaFin: horaFinManual } : {}) }),
      "Actividad guardada.",
      () => {
        setCierre(cierreVacio);
        setHoraFinManual("");
      }
    );

  const registrarManual = () =>
    accion(
      () => api.registrarActividad({ ...destinoADatos(destinoManual), ...cierreADatos(cierreManual), horaInicio: manual.inicio, horaFin: manual.fin }),
      "Actividad registrada.",
      () => {
        setDestinoManual(destinoVacio);
        setCierreManual(cierreVacio);
        setManual({ inicio: "", fin: "" });
        setManualAbierto(false);
      }
    );

  if (!usuarioActual) return null;
  const horaActual = datos?.ahora ?? "";

  return (
    <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-10">
      <h1 className="font-display text-3xl font-semibold text-ink">Mi bitácora</h1>
      <p className="mt-2 text-sm text-ash">Anota qué hiciste, en qué empresa y cuánto tiempo.</p>

      <div className="mt-5 flex items-center gap-2">
        <button type="button" aria-label="Día anterior" className="rounded-full border border-ink/15 p-2 text-ash hover:text-ink" onClick={() => setFecha(sumarDiasLocal(fecha, -1))}>
          <ChevronLeft size={16} />
        </button>
        <p className="min-w-40 text-center font-semibold text-ink">{esHoy ? "Hoy · " : ""}{fechaLarga(fecha)}</p>
        <button
          type="button"
          aria-label="Día siguiente"
          disabled={esHoy}
          className="rounded-full border border-ink/15 p-2 text-ash hover:text-ink disabled:opacity-30"
          onClick={() => setFecha(sumarDiasLocal(fecha, 1))}
        >
          <ChevronRight size={16} />
        </button>
        {!esHoy && (
          <button type="button" className="text-xs font-semibold text-magenta-deep hover:underline" onClick={() => setFecha(hoy)}>
            Volver a hoy
          </button>
        )}
      </div>

      {error && (
        <div className="mt-4">
          <Aviso>{error}</Aviso>
        </div>
      )}
      {aviso && (
        <div className="mt-4">
          <Aviso tipo="ok">{aviso}</Aviso>
        </div>
      )}

      {!datos || !opciones ? (
        <Cargando />
      ) : (
        <>
          <div className="mt-5">
            <Jornada dia={datos.dia} esHoy={esHoy} minutosHueco={opciones.minutosHueco} />
          </div>

          {esHoy && enCurso && (
            <section className="mt-6 rounded-xl border-2 border-magenta/40 bg-magenta/5 p-4">
              <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-magenta-deep">
                <Clock size={12} /> En curso desde las {enCurso.horaInicio}
                {quedoAbierta ? ` del ${fechaLarga(enCurso.fecha)}` : ` · ${duracion(transcurrido)}`}
              </p>
              <p className="mt-1 font-semibold text-ink">
                {enCurso.destino} <span className="font-normal text-ash">· {enCurso.tipoNombre}</span>
              </p>
              {enCurso.tareaTitulo && <p className="text-xs text-ash">Tarea: {enCurso.tareaTitulo}</p>}
              {quedoAbierta && (
                <div className="mt-3">
                  <Aviso tipo="nota">Esta actividad quedó abierta desde otro día. Escribe a qué hora terminaste.</Aviso>
                </div>
              )}
              <div className="mt-4 flex flex-col gap-4">
                {quedoAbierta && (
                  <Campo etiqueta="Hora a la que terminaste" className="w-40">
                    <input type="time" className={entrada} value={horaFinManual} onChange={(e) => setHoraFinManual(e.target.value)} />
                  </Campo>
                )}
                <CamposCierre valor={cierre} onChange={setCierre} hayTarea={!!enCurso.tareaId} esCliente={!!enCurso.clienteId} />
                <div>
                  <Boton ocupado={ocupado} onClick={terminar} disabled={!!faltaTerminar}>
                    <Square size={13} /> Terminar actividad
                  </Boton>
                  {faltaTerminar && <p className="mt-2 text-xs text-ash">{faltaTerminar}</p>}
                </div>
              </div>
            </section>
          )}

          {esHoy && !enCurso && (
            <section className={`${tarjeta} mt-6 p-4`}>
              <h2 className="font-display text-lg font-semibold text-ink">¿En qué vas a trabajar ahora?</h2>
              <div className="mt-3 flex flex-col gap-4">
                <CamposDestino opciones={opciones} valor={destino} onChange={setDestino} />
                <div>
                  <Boton ocupado={ocupado} onClick={iniciar} disabled={!destino.tipo || (!destino.destino && !destino.tareaId)}>
                    <Play size={13} /> Iniciar actividad
                  </Boton>
                </div>
              </div>
            </section>
          )}

          {esHoy && (
            <section className="mt-4">
              {!manualAbierto ? (
                <button
                  type="button"
                  className="flex items-center gap-1.5 text-sm font-semibold text-magenta-deep hover:underline"
                  onClick={() => {
                    setManual({ inicio: ultimoFin, fin: horaActual });
                    setManualAbierto(true);
                  }}
                >
                  <Plus size={14} /> Registrar un rato que ya pasó
                </button>
              ) : (
                <div className={`${tarjeta} flex flex-col gap-4 p-4`}>
                  <h2 className="font-display text-lg font-semibold text-ink">Registrar un rato que ya pasó</h2>
                  <div className="grid grid-cols-2 gap-3 sm:w-72">
                    <Campo etiqueta="Hora de inicio">
                      <input type="time" className={entrada} value={manual.inicio} onChange={(e) => setManual({ ...manual, inicio: e.target.value })} />
                    </Campo>
                    <Campo etiqueta="Hora final">
                      <input type="time" className={entrada} value={manual.fin} onChange={(e) => setManual({ ...manual, fin: e.target.value })} />
                    </Campo>
                  </div>
                  <CamposDestino opciones={opciones} valor={destinoManual} onChange={setDestinoManual} />
                  <CamposCierre valor={cierreManual} onChange={setCierreManual} hayTarea={!!destinoManual.tareaId} esCliente={destinoManual.destino.startsWith("c:") || !!destinoManual.tareaId} />
                  <div className="flex gap-2">
                    <Boton
                      ocupado={ocupado}
                      onClick={registrarManual}
                      disabled={!!faltaManual}
                    >
                      Guardar
                    </Boton>
                    <Boton variante="secundario" onClick={() => setManualAbierto(false)}>
                      Cancelar
                    </Boton>
                  </div>
                  {faltaManual && <p className="-mt-2 text-xs text-ash">{faltaManual}</p>}
                </div>
              )}
            </section>
          )}

          <section className="mt-8">
            <h2 className="font-display text-lg font-semibold text-ink">
              {esHoy ? "Lo de hoy" : "Lo de ese día"} <span className="font-sans text-sm font-normal text-ash">
                · {datos.bloques.filter((b) => !b.enCurso).length} actividad{datos.bloques.filter((b) => !b.enCurso).length === 1 ? "" : "es"}
              </span>
            </h2>
            <div className="mt-3 flex flex-col gap-2.5">
              {datos.bloques.filter((b) => !b.enCurso).length === 0 ? (
                <Vacio>{esHoy ? "Todavía no has registrado actividades hoy." : "No registraste actividades ese día."}</Vacio>
              ) : (
                [...datos.bloques]
                  .filter((b) => !b.enCurso)
                  .reverse()
                  .map((b) => <TarjetaBloque key={b.id} b={b} opciones={opciones} puedeCorregir={esHoy} alCambiar={cargar} alError={setError} />)
              )}
            </div>
            {!esHoy && <p className="mt-3 text-xs text-ash">Lo de días anteriores ya no se cambia. Si hay un error, pídele a la gerencia que lo corrija.</p>}
          </section>

          <p className="mt-8 text-xs text-ash">
            Lo que queda pendiente aparece en <Link to={rutaMisTareas(usuarioActual.rol)} className="font-semibold text-magenta-deep hover:underline">tus tareas</Link>.
          </p>
        </>
      )}
    </div>
  );
}
