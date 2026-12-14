// Los campos que se repiten al iniciar, registrar, terminar y corregir una actividad de la bitácora.
import type { DatosBloque, OpcionesBitacora } from "../lib/api";
import { entrada, Campo } from "../pages/contabilidad/ui";
import { hoyLocal } from "../lib/bitacora";

export interface ValoresDestino {
  /** "c:<clienteId>" para un cliente, "k:<categoria>" para trabajo interno. */
  destino: string;
  tipo: string;
  tareaId: string;
}

export interface ValoresCierre {
  descripcion: string;
  resultado: "terminado" | "pendiente";
  pendienteDetalle: string;
  pendienteFecha: string;
  finalizarTarea: boolean;
}

export const destinoVacio: ValoresDestino = { destino: "", tipo: "", tareaId: "" };
export const cierreVacio: ValoresCierre = { descripcion: "", resultado: "terminado", pendienteDetalle: "", pendienteFecha: "", finalizarTarea: false };

export function destinoADatos(v: ValoresDestino): DatosBloque {
  const datos: DatosBloque = { tipo: v.tipo };
  if (v.tareaId) datos.tareaId = v.tareaId;
  else if (v.destino.startsWith("c:")) datos.clienteId = v.destino.slice(2);
  else if (v.destino.startsWith("k:")) datos.categoria = v.destino.slice(2);
  return datos;
}

/** Lo que le falta al cierre para poder guardarse, dicho en palabras (o null si está completo). */
export function faltaEnCierre(v: ValoresCierre): string | null {
  if (v.descripcion.trim().length < 3) return "Escribe qué hiciste para poder terminar.";
  if (v.resultado === "pendiente" && v.pendienteDetalle.trim().length < 3) return "Escribe qué quedó pendiente.";
  return null;
}

export function cierreADatos(v: ValoresCierre): DatosBloque {
  return {
    descripcion: v.descripcion,
    resultado: v.resultado,
    ...(v.resultado === "pendiente" ? { pendienteDetalle: v.pendienteDetalle, ...(v.pendienteFecha ? { pendienteFecha: v.pendienteFecha } : {}) } : {}),
    ...(v.finalizarTarea && v.resultado === "terminado" ? { finalizarTarea: true } : {}),
  };
}

export function CamposDestino({
  opciones,
  valor,
  onChange,
  conTarea = true,
  bloqueado = false,
}: {
  opciones: OpcionesBitacora;
  valor: ValoresDestino;
  onChange: (v: ValoresDestino) => void;
  conTarea?: boolean;
  /** El bloque está vinculado a una tarea: la empresa la fija la tarea. */
  bloqueado?: boolean;
}) {
  const tarea = opciones.tareas.find((t) => t.id === valor.tareaId);
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {conTarea && opciones.tareas.length > 0 && (
        <Campo etiqueta="Tarea asignada (opcional)" className="sm:col-span-2">
          <select
            className={entrada}
            value={valor.tareaId}
            onChange={(e) => {
              const t = opciones.tareas.find((x) => x.id === e.target.value);
              onChange({ ...valor, tareaId: e.target.value, destino: t ? `c:${t.clienteId}` : valor.destino });
            }}
          >
            <option value="">No es una tarea asignada</option>
            {opciones.tareas.map((t) => (
              <option key={t.id} value={t.id}>
                {t.titulo} — {t.clienteNombre}
              </option>
            ))}
          </select>
        </Campo>
      )}
      <Campo etiqueta="Empresa">
        <select
          className={entrada}
          value={tarea ? `c:${tarea.clienteId}` : valor.destino}
          disabled={!!tarea || bloqueado}
          onChange={(e) => onChange({ ...valor, destino: e.target.value })}
        >
          <option value="">Elige la empresa…</option>
          <optgroup label="Trabajo de GCT">
            {opciones.categorias.map((c) => (
              <option key={c.id} value={`k:${c.id}`}>
                {c.nombre}
              </option>
            ))}
          </optgroup>
          <optgroup label="Clientes">
            {opciones.clientes.map((c) => (
              <option key={c.id} value={`c:${c.id}`}>
                {c.nombre}
              </option>
            ))}
          </optgroup>
        </select>
      </Campo>
      <Campo etiqueta="Tipo de trabajo">
        <select className={entrada} value={valor.tipo} onChange={(e) => onChange({ ...valor, tipo: e.target.value })}>
          <option value="">Elige el tipo…</option>
          {opciones.tipos.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nombre}
            </option>
          ))}
        </select>
      </Campo>
    </div>
  );
}

export function CamposCierre({
  valor,
  onChange,
  hayTarea,
  esCliente,
}: {
  valor: ValoresCierre;
  onChange: (v: ValoresCierre) => void;
  /** La actividad está vinculada a una tarea asignada. */
  hayTarea: boolean;
  /** Es de un cliente: lo pendiente se convierte en una tarea. */
  esCliente: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      <Campo etiqueta="Qué hiciste">
        <textarea
          className={`${entrada} min-h-[4.5rem] resize-y`}
          maxLength={1000}
          placeholder="Ej.: Planilla de seguridad social de noviembre y envío al cliente"
          value={valor.descripcion}
          onChange={(e) => onChange({ ...valor, descripcion: e.target.value })}
        />
      </Campo>
      <fieldset className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink">
        <legend className="mb-1 font-mono text-[10px] uppercase tracking-wider text-ash">Cómo quedó</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="resultado" checked={valor.resultado === "terminado"} onChange={() => onChange({ ...valor, resultado: "terminado" })} />
          Todo terminado
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="resultado" checked={valor.resultado === "pendiente"} onChange={() => onChange({ ...valor, resultado: "pendiente", finalizarTarea: false })} />
          Queda algo pendiente
        </label>
      </fieldset>
      {valor.resultado === "pendiente" && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_11rem]">
          <Campo etiqueta="Qué queda pendiente">
            <input
              className={entrada}
              maxLength={500}
              placeholder="Ej.: Falta la foto de la nómina"
              value={valor.pendienteDetalle}
              onChange={(e) => onChange({ ...valor, pendienteDetalle: e.target.value })}
            />
          </Campo>
          <Campo etiqueta="Para cuándo (opcional)">
            <input type="date" className={entrada} min={hoyLocal()} value={valor.pendienteFecha} onChange={(e) => onChange({ ...valor, pendienteFecha: e.target.value })} />
          </Campo>
          <p className="text-xs text-ash sm:col-span-2">
            {esCliente ? "Queda como una tarea tuya en «Mis tareas», con el cliente de esta actividad." : "Como es trabajo interno, el pendiente queda anotado en la bitácora."}
          </p>
        </div>
      )}
      {hayTarea && valor.resultado === "terminado" && (
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={valor.finalizarTarea} onChange={(e) => onChange({ ...valor, finalizarTarea: e.target.checked })} />
          Con esto queda finalizada la tarea asignada
        </label>
      )}
    </div>
  );
}
