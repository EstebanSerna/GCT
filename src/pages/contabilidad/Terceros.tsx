// Terceros del cliente: proveedores, clientes y empleados.
import { useState, type FormEvent } from "react";
import { Pencil, Plus } from "lucide-react";
import { contabilidad, descargarTabla, type Tercero, mensajeDe } from "../../lib/contabilidad";
import type { DatosContables } from "./Empresa";
import { Aviso, Boton, Campo, Vacio, entrada, tarjeta } from "./ui";

const MAXIMO_VISIBLE = 300;

export default function Terceros({ empresaId, terceros, recargar }: DatosContables) {
  const [busqueda, setBusqueda] = useState("");
  const [abierto, setAbierto] = useState<Tercero | "nuevo" | null>(null);

  const q = busqueda.trim().toLowerCase();
  const filtrados = q ? terceros.filter((t) => t.documento.toLowerCase().includes(q) || t.nombre.toLowerCase().includes(q)) : terceros;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          className={`${entrada} max-w-xs`}
          placeholder="Buscar por documento o nombre"
          aria-label="Buscar tercero"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />
        <span className="mr-auto text-xs text-ash">{terceros.length} terceros</span>
        {terceros.length > 0 && (
          <Boton
            variante="secundario"
            onClick={() =>
              descargarTabla(
                ["Tipo documento", "NIT", "DV", "Razón social", "Dirección", "Ciudad", "Correo", "Teléfono"],
                terceros.map((t) => [t.tipoDocumento, t.documento, t.dv, t.nombre, t.direccion, t.ciudad, t.correo, t.telefono]),
                "terceros.csv"
              )
            }
          >
            Descargar
          </Boton>
        )}
        <Boton onClick={() => setAbierto("nuevo")}>
          <Plus size={14} /> Nuevo tercero
        </Boton>
      </div>

      {abierto && (
        <Formulario
          key={abierto === "nuevo" ? "nuevo" : abierto.id}
          empresaId={empresaId}
          tercero={abierto === "nuevo" ? null : abierto}
          onCerrar={() => setAbierto(null)}
          onGuardado={async () => {
            await recargar();
            setAbierto(null);
          }}
        />
      )}

      {terceros.length === 0 && <Vacio>Todavía no hay terceros. Impórtalos o créalos aquí.</Vacio>}
      <ul className={terceros.length ? `${tarjeta} divide-y divide-ink/5` : ""}>
        {filtrados.slice(0, MAXIMO_VISIBLE).map((t) => (
          <li key={t.id} className="flex items-center gap-3 px-4 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-ink">{t.nombre}</p>
              <p className="truncate text-xs text-ash">
                {t.tipoDocumento} {t.documento}
                {t.dv && `-${t.dv}`}
                {t.ciudad && ` · ${t.ciudad}`}
              </p>
            </div>
            <button onClick={() => setAbierto(t)} aria-label={`Editar ${t.nombre}`} className="shrink-0 rounded p-1.5 text-ash hover:text-magenta-deep">
              <Pencil size={13} />
            </button>
          </li>
        ))}
      </ul>
      {filtrados.length > MAXIMO_VISIBLE && <p className="text-center text-xs text-ash">Se muestran {MAXIMO_VISIBLE} de {filtrados.length}. Usa el buscador.</p>}
    </div>
  );
}

function Formulario({
  empresaId,
  tercero,
  onCerrar,
  onGuardado,
}: {
  empresaId: string;
  tercero: Tercero | null;
  onCerrar: () => void;
  onGuardado: () => Promise<void>;
}) {
  const [datos, setDatos] = useState({
    tipoDocumento: tercero?.tipoDocumento ?? "NIT",
    documento: tercero?.documento ?? "",
    nombre: tercero?.nombre ?? "",
    direccion: tercero?.direccion ?? "",
    ciudad: tercero?.ciudad ?? "",
    correo: tercero?.correo ?? "",
    telefono: tercero?.telefono ?? "",
  });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setOcupado(true);
    try {
      if (tercero) await contabilidad.actualizarTercero(empresaId, tercero.id, datos);
      else await contabilidad.crearTercero(empresaId, datos);
      await onGuardado();
    } catch (err) {
      setError(mensajeDe(err));
      setOcupado(false);
    }
  }

  const campo = (id: keyof typeof datos, etiqueta: string, requerido = false) => (
    <Campo etiqueta={etiqueta}>
      <input className={entrada} required={requerido} value={datos[id]} onChange={(e) => setDatos({ ...datos, [id]: e.target.value })} />
    </Campo>
  );

  return (
    <form onSubmit={guardar} className={`${tarjeta} grid gap-3 p-4 sm:grid-cols-3`}>
      <Campo etiqueta="Tipo de documento">
        <select className={entrada} value={datos.tipoDocumento} onChange={(e) => setDatos({ ...datos, tipoDocumento: e.target.value })}>
          {["NIT", "CC", "CE", "PAS", "TI", "OTRO"].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </Campo>
      {campo("documento", "Documento (sin dígito de verificación)", true)}
      {campo("nombre", "Nombre o razón social", true)}
      {campo("direccion", "Dirección")}
      {campo("ciudad", "Ciudad")}
      {campo("correo", "Correo")}
      {campo("telefono", "Teléfono")}
      <div className="flex items-end justify-end gap-2 sm:col-span-2">
        <Boton variante="secundario" onClick={onCerrar}>
          Cancelar
        </Boton>
        <Boton type="submit" ocupado={ocupado}>
          {tercero ? "Guardar cambios" : "Crear tercero"}
        </Boton>
      </div>
      {error && (
        <div className="sm:col-span-3">
          <Aviso>{error}</Aviso>
        </div>
      )}
    </form>
  );
}
