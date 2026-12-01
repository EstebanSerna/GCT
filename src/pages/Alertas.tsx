// Seguimiento de las notas y alertas de todos los clientes a la vista.
import { useEffect, useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { FormularioNota } from "../components/FormularioNota";
import { TarjetaNota } from "../components/TarjetaNota";
import { useApp } from "../context/AppContext";
import { contabilidad } from "../lib/contabilidad";
import { ordenarNotas, porAtender, type Nota } from "../lib/notas";
import { formatoNombre } from "../lib/texto";
import { Aviso, Boton, Campo, Cargando, entrada, Vacio } from "./contabilidad/ui";

const FILTROS: { id: string; titulo: string; filtro: (n: Nota) => boolean; vacio: string }[] = [
  { id: "atender", titulo: "Por atender", filtro: porAtender, vacio: "No hay alertas por atender. Todo al día." },
  { id: "programadas", titulo: "Programadas", filtro: (n) => n.alerta?.estado === "programada", vacio: "No hay alertas programadas." },
  { id: "todas", titulo: "Todas las notas", filtro: () => true, vacio: "Todavía no hay notas." },
];

/** Sin tildes ni mayúsculas, para buscar. */
const llano = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default function Alertas() {
  const { usuarioActual, notas, notasListas, correoAutomatico, recargarNotas } = useApp();
  const [filtro, setFiltro] = useState("atender");
  const [soloMias, setSoloMias] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [creando, setCreando] = useState(false);
  const [empresas, setEmpresas] = useState<{ id: string; nombre: string }[] | null>(null);
  const [cliente, setCliente] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    recargarNotas();
  }, [recargarNotas]);

  // Los clientes en los que esta cuenta puede escribir.
  useEffect(() => {
    if (!creando || empresas) return;
    contabilidad
      .empresas()
      .then((r) => setEmpresas(r.empresas.map((e) => ({ id: e.id, nombre: formatoNombre(e.nombre) }))))
      .catch(() => setError("No se pudo cargar la lista de clientes."));
  }, [creando, empresas]);

  const base = useMemo(() => {
    const q = llano(busqueda.trim());
    return notas.filter(
      (n) =>
        (!soloMias || n.alerta?.avisarA.some((p) => p.id === String(usuarioActual?.dbId))) &&
        (!q || llano(`${n.clienteNombre} ${n.titulo} ${n.detalle}`).includes(q))
    );
  }, [notas, soloMias, busqueda, usuarioActual?.dbId]);

  const actual = FILTROS.find((f) => f.id === filtro) ?? FILTROS[0];
  const visibles = ordenarNotas(base.filter(actual.filtro));
  const vencidas = base.filter((n) => n.alerta?.estado === "vencida").length;

  return (
    <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-3xl font-semibold text-ink">Notas y alertas</h1>
          <p className="mt-2 text-sm text-ash">
            {vencidas ? `${vencidas} alerta${vencidas === 1 ? "" : "s"} vencida${vencidas === 1 ? "" : "s"} sin atender.` : "Sin alertas vencidas."}
          </p>
        </div>
        {!creando && (
          <Boton onClick={() => setCreando(true)}>
            <Plus size={14} /> Nueva nota
          </Boton>
        )}
      </div>

      {notasListas && (
        <div className="mt-4">
          <Aviso tipo={correoAutomatico ? "ok" : "nota"}>
            {correoAutomatico
              ? "Los avisos salen por correo cada mañana a las personas de cada alerta, hasta que se marquen como atendidas."
              : "El envío automático por correo todavía no está activado. Mientras tanto, «Enviar por correo» abre tu correo con el aviso ya escrito."}
          </Aviso>
        </div>
      )}

      {creando && (
        <div className="mt-4 flex flex-col gap-3">
          <Campo etiqueta="¿De qué cliente es la nota?">
            <select className={entrada} value={cliente} onChange={(e) => setCliente(e.target.value)}>
              <option value="">{empresas ? "Escoge un cliente" : "Cargando…"}</option>
              {empresas?.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </Campo>
          {error && <Aviso>{error}</Aviso>}
          {cliente ? (
            <FormularioNota
              key={cliente}
              clienteId={cliente}
              onCerrar={() => {
                setCreando(false);
                setCliente("");
              }}
            />
          ) : (
            <Boton variante="secundario" className="self-start" onClick={() => setCreando(false)}>
              Cancelar
            </Boton>
          )}
        </div>
      )}

      <div className="relative mt-5">
        <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ash-light" />
        <input
          type="search"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscar por cliente o texto..."
          aria-label="Buscar en las notas"
          className="w-full rounded-full border border-ink/10 bg-white/70 py-2.5 pl-10 pr-4 text-sm text-ink placeholder:text-ash-light focus:border-magenta/40 focus:outline-none"
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {FILTROS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filtro === f.id}
            onClick={() => setFiltro(f.id)}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${
              filtro === f.id ? "border-ink bg-ink text-white" : "border-ink/15 bg-white/70 text-ash hover:text-ink"
            }`}
          >
            {f.titulo} ({base.filter(f.filtro).length})
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-ash">
          <input type="checkbox" className="accent-magenta" checked={soloMias} onChange={(e) => setSoloMias(e.target.checked)} />
          Solo las que me avisan
        </label>
      </div>

      <div className="mt-5 flex flex-col gap-3">
        {!notasListas ? (
          <Cargando />
        ) : visibles.length === 0 ? (
          <Vacio>{busqueda ? `Nada coincide con "${busqueda}".` : actual.vacio}</Vacio>
        ) : (
          visibles.map((n) => <TarjetaNota key={n.id} nota={n} mostrarCliente />)
        )}
      </div>
    </div>
  );
}
