// Agregar y corregir obligaciones de un cliente, y consultar las anuladas.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Plus, X } from "lucide-react";
import { useApp } from "../context/AppContext";
import type { Obligacion } from "../data/seed";
import { api } from "../lib/api";
import { formatoFechaCorta } from "../lib/obligaciones";
import { fechaHora } from "../lib/tareas";
import { formatoNombre } from "../lib/texto";
import { Aviso, Boton, Campo, entrada, tarjeta } from "../pages/contabilidad/ui";

const mensaje = (x: unknown, otro: string) => (x instanceof Error ? x.message : otro);

/** Nombres de obligaciones ya usados en la firma, para escribirlos siempre igual. */
function useTipos() {
  const { clientes } = useApp();
  return [...new Set(clientes.flatMap((c) => c.obligaciones.map((o) => o.tipo)))].sort((a, b) => a.localeCompare(b));
}

function ListaDeTipos({ id }: { id: string }) {
  const tipos = useTipos();
  return (
    <datalist id={id}>
      {tipos.map((t) => (
        <option key={t} value={t} />
      ))}
    </datalist>
  );
}

export function NuevaObligacion({ clienteId, onCerrar }: { clienteId: string; onCerrar: () => void }) {
  const { recargarClientes } = useApp();
  const [tipo, setTipo] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [fechas, setFechas] = useState([""]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setGuardando(true);
    try {
      await api.crearObligaciones(clienteId, { tipo, obligacion: descripcion, fechas: fechas.filter(Boolean) });
      await recargarClientes();
      onCerrar();
    } catch (x) {
      setError(mensaje(x, "No se pudo agregar."));
      setGuardando(false);
    }
  }

  return (
    <form onSubmit={guardar} className={`${tarjeta} flex flex-col gap-3 border-magenta/25 p-4`}>
      <p className="font-display text-base font-semibold text-ink">Agregar obligación</p>
      <Campo etiqueta="Obligación">
        <input className={entrada} list="tipos-nueva" value={tipo} onChange={(e) => setTipo(e.target.value)} required autoFocus maxLength={160} placeholder="Ej.: Retención en la fuente" />
      </Campo>
      <ListaDeTipos id="tipos-nueva" />
      <Campo etiqueta="Periodo o detalle (opcional)">
        <input className={entrada} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={400} placeholder="Ej.: Noviembre de 2026" />
      </Campo>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-mono text-[10px] uppercase tracking-wider text-ash">Fecha de vencimiento</legend>
        {fechas.map((f, i) => (
          <div key={i} className="flex items-center gap-2">
            <input
              type="date"
              className={`${entrada} max-w-52`}
              aria-label={`Fecha de vencimiento ${i + 1}`}
              value={f}
              onChange={(e) => setFechas(fechas.map((x, j) => (j === i ? e.target.value : x)))}
              required
            />
            {fechas.length > 1 && (
              <button type="button" aria-label={`Quitar fecha ${i + 1}`} className="rounded p-1.5 text-ash hover:text-folio-red" onClick={() => setFechas(fechas.filter((_, j) => j !== i))}>
                <X size={15} />
              </button>
            )}
          </div>
        ))}
        {fechas.length < 24 && (
          <button type="button" className="inline-flex items-center gap-1 self-start text-xs font-semibold text-magenta-deep hover:underline" onClick={() => setFechas([...fechas, ""])}>
            <Plus size={12} /> Otra fecha de la misma obligación
          </button>
        )}
      </fieldset>
      {error && <Aviso>{error}</Aviso>}
      <div className="flex justify-end gap-2">
        <Boton variante="secundario" onClick={onCerrar}>
          Cancelar
        </Boton>
        <Boton type="submit" ocupado={guardando}>
          Agregar
        </Boton>
      </div>
    </form>
  );
}

const pequeno = "text-[11px] font-semibold text-ash underline underline-offset-4 hover:text-magenta-deep";

/** Corregir, anular y ver el historial de una obligación. */
export function AccionesObligacion({ obligacion }: { obligacion: Obligacion }) {
  const { usuarioActual, recargarClientes } = useApp();
  const [panel, setPanel] = useState<"editar" | "anular" | "historial" | null>(null);
  const [tipo, setTipo] = useState(obligacion.tipo);
  const [descripcion, setDescripcion] = useState(obligacion.obligacion);
  const [vencimiento, setVencimiento] = useState(obligacion.vencimiento);
  const [motivo, setMotivo] = useState("");
  const [eventos, setEventos] = useState<Awaited<ReturnType<typeof api.historialObligacion>>["eventos"] | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const puedeAnular = usuarioActual?.rol !== "auxiliar";

  function abrir(cual: typeof panel) {
    setError(null);
    setMotivo("");
    setTipo(obligacion.tipo);
    setDescripcion(obligacion.obligacion);
    setVencimiento(obligacion.vencimiento);
    setPanel(panel === cual ? null : cual);
    if (cual === "historial" && panel !== cual) {
      setEventos(null);
      api
        .historialObligacion(obligacion.id)
        .then((r) => setEventos(r.eventos))
        .catch(() => setError("No se pudo cargar el historial."));
    }
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setGuardando(true);
    try {
      if (panel === "editar") await api.editarObligacion(obligacion.id, { tipo, obligacion: descripcion, vencimiento, motivo });
      else await api.anularObligacion(obligacion.id, motivo);
      await recargarClientes();
      setPanel(null);
    } catch (x) {
      setError(mensaje(x, "No se pudo guardar."));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="mt-2.5">
      <div className="flex flex-wrap gap-3">
        <button type="button" className={pequeno} aria-expanded={panel === "editar"} onClick={() => abrir("editar")}>
          Editar
        </button>
        {puedeAnular && (
          <button type="button" className={pequeno} aria-expanded={panel === "anular"} onClick={() => abrir("anular")}>
            Anular
          </button>
        )}
        <button type="button" className={pequeno} aria-expanded={panel === "historial"} onClick={() => abrir("historial")}>
          Historial
        </button>
      </div>
      {(panel === "editar" || panel === "anular") && (
        <form onSubmit={enviar} className="mt-2 flex flex-col gap-2 rounded-lg border border-ink/10 bg-white p-3">
          {panel === "editar" ? (
            <>
              <Campo etiqueta="Obligación">
                <input className={entrada} list={`tipos-${obligacion.id}`} value={tipo} onChange={(e) => setTipo(e.target.value)} required maxLength={160} />
              </Campo>
              <ListaDeTipos id={`tipos-${obligacion.id}`} />
              <Campo etiqueta="Periodo o detalle">
                <input className={entrada} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={400} />
              </Campo>
              <Campo etiqueta="Vencimiento" className="max-w-52">
                <input type="date" className={entrada} value={vencimiento} onChange={(e) => setVencimiento(e.target.value)} required />
              </Campo>
              <Campo etiqueta="Motivo del cambio (opcional)">
                <input className={entrada} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} placeholder="Ej.: la DIAN cambió el plazo" />
              </Campo>
            </>
          ) : (
            <Campo etiqueta="¿Por qué se anula?">
              <input className={entrada} value={motivo} onChange={(e) => setMotivo(e.target.value)} required autoFocus maxLength={500} placeholder="Ej.: este cliente no está obligado" />
            </Campo>
          )}
          <div className="flex justify-end gap-2">
            <Boton variante="secundario" className="px-3 py-1.5 text-xs" onClick={() => setPanel(null)}>
              Cancelar
            </Boton>
            <Boton
              type="submit"
              className="px-3 py-1.5 text-xs"
              variante={panel === "anular" ? "peligro" : "principal"}
              ocupado={guardando}
              disabled={panel === "anular" && motivo.trim().length < 5}
            >
              {panel === "anular" ? "Anular obligación" : "Guardar cambios"}
            </Boton>
          </div>
        </form>
      )}
      {panel === "historial" && (
        <ul className="mt-2 flex flex-col gap-1 text-xs text-ash">
          {!eventos ? (
            <li>Cargando…</li>
          ) : eventos.length === 0 ? (
            <li>Sin cambios registrados.</li>
          ) : (
            eventos.map((x) => (
              <li key={x.id} className="break-words">
                <span className="font-mono text-[10px]">{fechaHora(x.creadoEn)}</span> ·{" "}
                <strong className="text-ink">{x.persona ? formatoNombre(x.persona) : "Alguien del equipo"}</strong> · {x.accion}
                {x.detalle && `: ${x.detalle}`}
              </li>
            ))
          )}
        </ul>
      )}
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-folio-red">
          {error}
        </p>
      )}
    </div>
  );
}

export function ObligacionesAnuladas({ clienteId, cambios }: { clienteId: string; cambios: number }) {
  const { usuarioActual, recargarClientes } = useApp();
  const [abierto, setAbierto] = useState(false);
  const [lista, setLista] = useState<Awaited<ReturnType<typeof api.obligacionesAnuladas>>["obligaciones"] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(() => {
    api
      .obligacionesAnuladas(clienteId)
      .then((r) => setLista(r.obligaciones))
      .catch((x) => setError(mensaje(x, "No se pudo cargar.")));
  }, [clienteId]);

  // `cambios` cambia cuando se anula algo, para refrescar la lista abierta.
  useEffect(() => {
    if (abierto) cargar();
  }, [abierto, cargar, cambios]);

  async function restaurar(id: string) {
    setError(null);
    try {
      await api.restaurarObligacion(id);
      await recargarClientes();
      cargar();
    } catch (x) {
      setError(mensaje(x, "No se pudo restaurar."));
    }
  }

  return (
    <div className="mt-6">
      <button type="button" className={pequeno} aria-expanded={abierto} onClick={() => setAbierto((v) => !v)}>
        {abierto ? "Ocultar anuladas" : "Ver anuladas"}
      </button>
      {abierto && (
        <ul className="mt-3 flex flex-col gap-2">
          {lista?.length === 0 && <li className="text-xs text-ash">No hay obligaciones anuladas.</li>}
          {lista?.map((o) => (
            <li key={o.id} className="rounded-lg border border-ink/10 bg-ink/5 p-3 text-xs text-ash">
              <p className="font-semibold text-ink">
                {o.tipo} · {formatoFechaCorta(o.vencimiento)}
              </p>
              <p className="mt-0.5">
                Anulada{o.anulada.por ? ` por ${formatoNombre(o.anulada.por)}` : ""} el {fechaHora(o.anulada.en)}: {o.anulada.motivo}
              </p>
              {usuarioActual?.rol !== "auxiliar" && (
                <button type="button" className={`${pequeno} mt-1.5`} onClick={() => void restaurar(o.id)}>
                  Restaurar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-1.5 text-xs text-folio-red">{error}</p>}
    </div>
  );
}
