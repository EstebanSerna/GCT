// Plan de cuentas del cliente.
import { useState, type FormEvent } from "react";
import { Pencil, Plus } from "lucide-react";
import { contabilidad, descargarTabla, type Cuenta, type Naturaleza, mensajeDe } from "../../lib/contabilidad";
import type { DatosContables } from "./Empresa";
import { Aviso, Boton, Campo, Vacio, entrada, tarjeta } from "./ui";

const MAXIMO_VISIBLE = 400;

export default function Cuentas({ empresaId, cuentas, puedeAprobar, setCuentas }: DatosContables) {
  const [busqueda, setBusqueda] = useState("");
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);

  const q = busqueda.trim().toLowerCase();
  const filtradas = q ? cuentas.filter((c) => c.codigo.startsWith(q) || c.nombre.toLowerCase().includes(q)) : cuentas;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          className={`${entrada} max-w-xs`}
          placeholder="Buscar por código o nombre"
          aria-label="Buscar cuenta"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />
        <span className="mr-auto text-xs text-ash">{cuentas.length} cuentas</span>
        {cuentas.length > 0 && (
          <Boton
            variante="secundario"
            onClick={() =>
              descargarTabla(
                ["Código", "Nombre", "Naturaleza", "Exige tercero"],
                cuentas.map((c) => [c.codigo, c.nombre, c.naturaleza === "debito" ? "Débito" : "Crédito", c.exigeTercero ? "Sí" : "No"]),
                "plan-de-cuentas.csv"
              )
            }
          >
            Descargar
          </Boton>
        )}
        {puedeAprobar && (
          <Boton onClick={() => setCreando((v) => !v)}>
            <Plus size={14} /> Nueva cuenta
          </Boton>
        )}
      </div>

      {creando && (
        <NuevaCuenta
          empresaId={empresaId}
          onCreada={(lista) => {
            setCuentas(lista);
            setCreando(false);
          }}
        />
      )}

      {cuentas.length === 0 && <Vacio>Todavía no hay plan de cuentas. Impórtalo en la pestaña “Importar” o crea las cuentas una a una.</Vacio>}

      <ul className={cuentas.length ? `${tarjeta} divide-y divide-ink/5` : ""}>
        {filtradas.slice(0, MAXIMO_VISIBLE).map((c) =>
          editando === c.id ? (
            <li key={c.id} className="p-3">
              <EditarCuenta
                empresaId={empresaId}
                cuenta={c}
                onListo={(lista) => {
                  if (lista) setCuentas(lista);
                  setEditando(null);
                }}
              />
            </li>
          ) : (
            <li key={c.id} className={`flex items-center gap-3 px-4 py-2 ${c.activa ? "" : "opacity-50"}`}>
              <span className="w-28 shrink-0 font-mono text-sm text-ink">{c.codigo}</span>
              <span
                className={`min-w-0 flex-1 truncate text-sm ${c.esMovimiento ? "text-ink" : "font-semibold text-ink"}`}
                style={{ paddingLeft: Math.min(c.codigo.length, 10) * 3 }}
              >
                {c.nombre}
              </span>
              <span className="hidden shrink-0 font-mono text-[10px] uppercase text-ash sm:inline">
                {c.naturaleza === "debito" ? "Débito" : "Crédito"}
                {c.exigeTercero && " · tercero"}
                {!c.activa && " · inactiva"}
              </span>
              {puedeAprobar && (
                <button onClick={() => setEditando(c.id)} aria-label={`Editar cuenta ${c.codigo}`} className="shrink-0 rounded p-1.5 text-ash hover:text-magenta-deep">
                  <Pencil size={13} />
                </button>
              )}
            </li>
          )
        )}
      </ul>
      {filtradas.length > MAXIMO_VISIBLE && <p className="text-center text-xs text-ash">Se muestran {MAXIMO_VISIBLE} de {filtradas.length}. Usa el buscador.</p>}
    </div>
  );
}

function NuevaCuenta({ empresaId, onCreada }: { empresaId: string; onCreada: (cuentas: Cuenta[]) => void }) {
  const [codigo, setCodigo] = useState("");
  const [nombre, setNombre] = useState("");
  const [naturaleza, setNaturaleza] = useState("");
  const [exigeTercero, setExigeTercero] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setOcupado(true);
    try {
      const r = await contabilidad.crearCuenta(empresaId, {
        codigo,
        nombre,
        naturaleza: (naturaleza || undefined) as Naturaleza | undefined,
        exigeTercero,
      });
      onCreada(r.cuentas);
    } catch (err) {
      setError(mensajeDe(err));
      setOcupado(false);
    }
  }

  return (
    <form onSubmit={guardar} className={`${tarjeta} grid gap-3 p-4 sm:grid-cols-[150px_1fr_170px]`}>
      <Campo etiqueta="Código">
        <input autoFocus required inputMode="numeric" className={entrada} value={codigo} onChange={(e) => setCodigo(e.target.value)} />
      </Campo>
      <Campo etiqueta="Nombre">
        <input required className={entrada} value={nombre} onChange={(e) => setNombre(e.target.value)} />
      </Campo>
      <Campo etiqueta="Naturaleza">
        <select className={entrada} value={naturaleza} onChange={(e) => setNaturaleza(e.target.value)}>
          <option value="">Según el código</option>
          <option value="debito">Débito</option>
          <option value="credito">Crédito</option>
        </select>
      </Campo>
      <label className="flex items-center gap-2 text-sm text-ink sm:col-span-2">
        <input type="checkbox" checked={exigeTercero} onChange={(e) => setExigeTercero(e.target.checked)} /> Exige tercero en cada movimiento
      </label>
      <Boton type="submit" ocupado={ocupado} className="justify-self-end">
        Crear cuenta
      </Boton>
      {error && (
        <div className="sm:col-span-3">
          <Aviso>{error}</Aviso>
        </div>
      )}
    </form>
  );
}

function EditarCuenta({ empresaId, cuenta, onListo }: { empresaId: string; cuenta: Cuenta; onListo: (cuentas?: Cuenta[]) => void }) {
  const [nombre, setNombre] = useState(cuenta.nombre);
  const [naturaleza, setNaturaleza] = useState<Naturaleza>(cuenta.naturaleza);
  const [exigeTercero, setExigeTercero] = useState(cuenta.exigeTercero);
  const [activa, setActiva] = useState(cuenta.activa);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    try {
      onListo((await contabilidad.actualizarCuenta(empresaId, cuenta.id, { nombre, naturaleza, exigeTercero, activa })).cuentas);
    } catch (err) {
      setError(mensajeDe(err));
      setOcupado(false);
    }
  }

  return (
    <form onSubmit={guardar} className="flex flex-wrap items-center gap-3">
      <span className="font-mono text-sm text-ink">{cuenta.codigo}</span>
      <input autoFocus required aria-label="Nombre de la cuenta" className={`${entrada} min-w-[200px] flex-1`} value={nombre} onChange={(e) => setNombre(e.target.value)} />
      <select aria-label="Naturaleza" className={`${entrada} w-auto`} value={naturaleza} onChange={(e) => setNaturaleza(e.target.value as Naturaleza)}>
        <option value="debito">Débito</option>
        <option value="credito">Crédito</option>
      </select>
      <label className="flex items-center gap-1.5 text-xs text-ink">
        <input type="checkbox" checked={exigeTercero} onChange={(e) => setExigeTercero(e.target.checked)} /> Exige tercero
      </label>
      <label className="flex items-center gap-1.5 text-xs text-ink">
        <input type="checkbox" checked={activa} onChange={(e) => setActiva(e.target.checked)} /> Activa
      </label>
      <Boton type="submit" ocupado={ocupado}>
        Guardar
      </Boton>
      <Boton variante="secundario" onClick={() => onListo()}>
        Cancelar
      </Boton>
      {error && <p className="w-full text-xs text-folio-red">{error}</p>}
    </form>
  );
}
