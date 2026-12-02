// Repartir los clientes entre el equipo: quién los digita y quién los revisa.
// Gerencia asigna a cualquiera; la líder, a sí misma y a las personas que coordina.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Search } from "lucide-react";
import { useApp } from "../context/AppContext";
import { api, type ApiEmpleado } from "../lib/api";
import { formatoNombre } from "../lib/texto";
import { Aviso, Cargando, entrada, tarjeta, Vacio } from "./contabilidad/ui";

const FILTROS = [
  { id: "todos", titulo: "Todos" },
  { id: "sin-responsable", titulo: "Sin responsable" },
  { id: "sin-revisor", titulo: "Sin revisor" },
] as const;

/** Sin tildes ni mayúsculas, para buscar. */
const llano = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default function Asignaciones() {
  const { usuarioActual, clientes, asignarCliente } = useApp();
  const [equipo, setEquipo] = useState<ApiEmpleado[] | null>(null);
  const [filtro, setFiltro] = useState<(typeof FILTROS)[number]["id"]>("todos");
  const [persona, setPersona] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState<Set<string>>(new Set());
  const [guardados, setGuardados] = useState<Set<string>>(new Set());

  useEffect(() => {
    api
      .equipo()
      .then((r) => setEquipo(r.employees))
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudo cargar el equipo."));
  }, []);

  // La líder también puede quedarse con clientes; gerencia no es parte de esas listas.
  const opciones = useMemo(() => {
    if (!equipo || !usuarioActual) return [];
    const propios = equipo.filter((e) => e.activo && e.rol !== "super_admin");
    const yo = usuarioActual.rol === "lider_equipo" && !propios.some((e) => e.id === usuarioActual.dbId);
    return [
      ...(yo && usuarioActual.dbId !== undefined ? [{ id: usuarioActual.dbId, nombre: usuarioActual.nombre }] : []),
      ...propios.map((e) => ({ id: e.id, nombre: e.nombre })),
    ]
      .map((p) => ({ id: String(p.id), nombre: formatoNombre(p.nombre) }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [equipo, usuarioActual]);

  const carga = useMemo(() => {
    const cuenta = new Map<string, number>();
    for (const c of clientes) if (c.responsableId) cuenta.set(c.responsableId, (cuenta.get(c.responsableId) ?? 0) + 1);
    return cuenta;
  }, [clientes]);

  const q = llano(busqueda.trim());
  const visibles = clientes
    .filter(
      (c) =>
        (filtro !== "sin-responsable" || !c.responsableId) &&
        (filtro !== "sin-revisor" || !c.revisorId) &&
        (!persona || c.responsableId === persona || c.revisorId === persona) &&
        (!q || llano(`${c.nombre} ${c.nit}`).includes(q))
    )
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
  const sinResponsable = clientes.filter((c) => !c.responsableId).length;
  const sinRevisor = clientes.filter((c) => !c.revisorId).length;

  async function cambiar(clienteId: string, campo: "responsableId" | "revisorId", valor: string) {
    const clave = `${clienteId}-${campo}`;
    setError(null);
    setGuardados((s) => new Set([...s].filter((x) => x !== clave)));
    setGuardando((s) => new Set(s).add(clave));
    const r = await asignarCliente(clienteId, { [campo]: valor ? Number(valor) : null });
    setGuardando((s) => new Set([...s].filter((x) => x !== clave)));
    if (r.ok) setGuardados((s) => new Set(s).add(clave));
    else setError(r.error ?? "No se pudo asignar.");
  }

  const lista = (c: (typeof clientes)[number], campo: "responsableId" | "revisorId", etiqueta: string) => {
    const actual = c[campo];
    const nombre = campo === "responsableId" ? c.responsableNombre : c.revisorNombre;
    const clave = `${c.id}-${campo}`;
    return (
      <label className="flex min-w-0 flex-col gap-1">
        <span className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-ash">
          {etiqueta}
          {guardados.has(clave) && <Check size={11} className="text-folio-green" aria-label="Guardado" />}
        </span>
        <select
          className={`${entrada} py-1.5 text-xs ${actual ? "" : "border-folio-amber/50"}`}
          value={actual ?? ""}
          disabled={guardando.has(clave)}
          onChange={(e) => void cambiar(c.id, campo, e.target.value)}
        >
          <option value="">Sin asignar</option>
          {/* Quien ya estaba se conserva aunque no sea de este equipo. */}
          {actual && !opciones.some((o) => o.id === actual) && <option value={actual}>{nombre ?? "Otra persona"}</option>}
          {opciones.map((o) => (
            <option key={o.id} value={o.id}>
              {o.nombre}
            </option>
          ))}
        </select>
      </label>
    );
  };

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 sm:px-8 sm:py-10">
      <h1 className="font-display text-3xl font-semibold text-ink">Asignar clientes</h1>
      <p className="mt-2 text-sm text-ash">
        El <strong className="text-ink">responsable</strong> digita la información y quien <strong className="text-ink">revisa</strong> la aprueba. Cada
        cambio se guarda al escogerlo.
      </p>
      {usuarioActual?.rol === "lider_equipo" && equipo && equipo.length === 0 && (
        <div className="mt-4">
          <Aviso tipo="nota">
            Todavía no tienes personas a tu cargo, así que solo puedes asignarte clientes a ti. Pide que te indiquen como coordinadora en «Cuentas y
            accesos».
          </Aviso>
        </div>
      )}

      <div className="mt-5 flex flex-wrap gap-2 text-xs">
        <span className="rounded-full bg-folio-amber/10 px-3 py-1 font-semibold text-folio-amber">{sinResponsable} sin responsable</span>
        <span className="rounded-full bg-folio-amber/10 px-3 py-1 font-semibold text-folio-amber">{sinRevisor} sin revisor</span>
        {opciones.map((o) => (
          <span key={o.id} className="rounded-full bg-ink/5 px-3 py-1 text-ash">
            {o.nombre}: {carga.get(o.id) ?? 0}
          </span>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_14rem]">
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ash-light" />
          <input type="search" aria-label="Buscar cliente o NIT" placeholder="Buscar cliente o NIT..." className={`${entrada} pl-9`} value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        </div>
        <select aria-label="Ver los de una persona" className={entrada} value={persona} onChange={(e) => setPersona(e.target.value)}>
          <option value="">De todas las personas</option>
          {opciones.map((o) => (
            <option key={o.id} value={o.id}>
              {o.nombre}
            </option>
          ))}
        </select>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {FILTROS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filtro === f.id}
            onClick={() => setFiltro(f.id)}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${filtro === f.id ? "border-ink bg-ink text-white" : "border-ink/15 bg-white/70 text-ash hover:text-ink"}`}
          >
            {f.titulo}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-4">
          <Aviso>{error}</Aviso>
        </div>
      )}
      <div className="mt-5 flex flex-col gap-2.5">
        {!equipo ? (
          <Cargando />
        ) : visibles.length === 0 ? (
          <Vacio>{clientes.length ? "Ningún cliente coincide." : "Todavía no hay clientes."}</Vacio>
        ) : (
          visibles.map((c) => (
            <div key={c.id} className={`${tarjeta} grid grid-cols-1 items-end gap-3 px-4 py-3 sm:grid-cols-[1.4fr_1fr_1fr]`}>
              <div className="min-w-0">
                <Link to={`/clientes/${c.id}`} className="block truncate text-sm font-semibold text-ink hover:text-magenta-deep">
                  {c.nombre}
                </Link>
                <p className="font-mono text-[11px] text-ash">{c.nit || "Sin NIT"}</p>
              </div>
              {lista(c, "responsableId", "Responsable")}
              {lista(c, "revisorId", "Revisa")}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
