import { useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Building2, ClipboardList, Search, UserPlus, Users, X } from "lucide-react";
import { useApp } from "../../context/AppContext";
import { api } from "../../lib/api";
import type { ApiEmpleado, PrioridadTarea } from "../../lib/api";
import { chatApi } from "../../lib/chat";
import type { ApiConversacion, ApiPersonaChat } from "../../lib/chat";
import { ESTADO_TAREA_LABEL, estaAbierta } from "../../lib/tareas";
import { formatoNombre } from "../../lib/texto";
import { Avatar, AvatarGrupo } from "./Avatar";

export function Modal({ titulo, alCerrar, children, ancho = "max-w-md" }: { titulo: string; alCerrar: () => void; children: ReactNode; ancho?: string }) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && alCerrar();
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [alCerrar]);
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && alCerrar()}>
      <div role="dialog" aria-modal="true" aria-label={titulo} className={`flex max-h-[90dvh] w-full ${ancho} flex-col overflow-hidden rounded-t-2xl bg-paper shadow-2xl sm:rounded-2xl`}>
        <div className="flex items-center justify-between border-b border-ink/10 bg-white px-4 py-3">
          <h2 className="font-display text-base font-semibold text-ink">{titulo}</h2>
          <button type="button" onClick={alCerrar} className="rounded-full p-1.5 text-ash hover:bg-paper" aria-label="Cerrar"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Buscador({ valor, alCambiar, placeholder }: { valor: string; alCambiar: (v: string) => void; placeholder: string }) {
  return (
    <label className="relative block">
      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ash" />
      <input value={valor} onChange={(e) => alCambiar(e.target.value)} placeholder={placeholder} autoFocus className="w-full rounded-lg border border-ink/10 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-magenta/50 focus:ring-2 focus:ring-magenta/15" />
    </label>
  );
}

const sinTildes = (t: string) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Empezar un chat privado o crear un grupo. */
export function NuevoChat({ personas, yoId, puedeGrupo, enLinea, alCerrar, alAbrir }: {
  personas: ApiPersonaChat[];
  yoId: number;
  puedeGrupo: boolean;
  enLinea: number[];
  alCerrar: () => void;
  alAbrir: (conversacionId: number) => void;
}) {
  const [modo, setModo] = useState<"directo" | "grupo">("directo");
  const [q, setQ] = useState("");
  const [nombre, setNombre] = useState("");
  const [elegidas, setElegidas] = useState<Set<number>>(new Set());
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lista = personas.filter((p) => p.id !== yoId && !p.reservada && sinTildes(p.nombre).includes(sinTildes(q)));

  async function abrir(id: number) {
    setOcupado(true);
    try {
      alAbrir((await chatApi.abrirDirecta(id)).id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo abrir el chat.");
      setOcupado(false);
    }
  }
  async function crear(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setError(null);
    try {
      alAbrir((await chatApi.crearGrupo(nombre, [...elegidas])).id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo crear el grupo.");
      setOcupado(false);
    }
  }

  return (
    <Modal titulo={modo === "directo" ? "Nuevo mensaje" : "Nuevo grupo"} alCerrar={alCerrar}>
      {puedeGrupo && (
        <div className="flex gap-1 border-b border-ink/10 bg-white px-4 pb-2">
          {([["directo", "Mensaje directo", UserPlus], ["grupo", "Crear grupo", Users]] as const).map(([id, texto, Icono]) => (
            <button key={id} type="button" onClick={() => setModo(id)} className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-sm font-medium ${modo === id ? "bg-magenta text-white" : "text-ash hover:bg-paper"}`}>
              <Icono size={14} /> {texto}
            </button>
          ))}
        </div>
      )}
      <form onSubmit={crear} className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4">
        {modo === "grupo" && (
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} placeholder="Nombre del grupo (ej. Equipo de nómina)" className="rounded-lg border border-ink/10 bg-white px-3 py-2 text-sm outline-none focus:border-magenta/50 focus:ring-2 focus:ring-magenta/15" />
        )}
        <Buscador valor={q} alCambiar={setQ} placeholder="Buscar persona…" />
        <ul className="-mx-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1">
          {lista.map((p) => {
            const marcada = elegidas.has(p.id);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => (modo === "directo" ? abrir(p.id) : setElegidas((s) => { const n = new Set(s); if (marcada) n.delete(p.id); else n.add(p.id); return n; }))}
                  className={`flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-white ${marcada ? "bg-white ring-1 ring-magenta/40" : ""}`}
                >
                  <Avatar persona={p} tam={36} enLinea={enLinea.includes(p.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{formatoNombre(p.nombre)}</span>
                    <span className="block text-[11px] text-ash">{ROL[p.rol] ?? p.rol}</span>
                  </span>
                  {modo === "grupo" && <input type="checkbox" readOnly checked={marcada} className="h-4 w-4 accent-[#E5136F]" tabIndex={-1} />}
                </button>
              </li>
            );
          })}
          {!lista.length && <li className="py-6 text-center text-sm text-ash">No encontré a nadie con ese nombre.</li>}
        </ul>
        {error && <p className="text-xs text-folio-red">{error}</p>}
        {modo === "grupo" && (
          <button type="submit" disabled={ocupado || nombre.trim().length < 2 || elegidas.size === 0} className="rounded-lg bg-magenta py-2.5 text-sm font-semibold text-white hover:bg-magenta-deep disabled:opacity-50">
            Crear grupo{elegidas.size ? ` con ${elegidas.size} persona${elegidas.size === 1 ? "" : "s"}` : ""}
          </button>
        )}
      </form>
    </Modal>
  );
}

const ROL: Record<string, string> = { super_admin: "Administración", gerente: "Gerencia", lider_equipo: "Líder de equipo", contador: "Contador/a", auxiliar: "Auxiliar contable" };

/** Elegir una de mis tareas para mostrarla en el chat. */
export function CompartirTarea({ alCerrar, alElegir }: { alCerrar: () => void; alElegir: (tareaId: number) => void }) {
  const { tareas } = useApp();
  const [q, setQ] = useState("");
  const [soloAbiertas, setSoloAbiertas] = useState(true);
  const lista = useMemo(
    () =>
      tareas
        .filter((t) => (!soloAbiertas || estaAbierta(t)) && sinTildes(`${t.titulo} ${t.clienteNombre} ${t.asignadoNombre ?? ""}`).includes(sinTildes(q)))
        .slice(0, 80),
    [tareas, q, soloAbiertas]
  );
  return (
    <Modal titulo="Compartir una tarea" alCerrar={alCerrar}>
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
        <Buscador valor={q} alCambiar={setQ} placeholder="Buscar por título, cliente o persona…" />
        <label className="flex items-center gap-2 text-xs text-ash">
          <input type="checkbox" checked={soloAbiertas} onChange={(e) => setSoloAbiertas(e.target.checked)} className="accent-[#E5136F]" /> Solo las que siguen abiertas
        </label>
        <ul className="-mx-1 min-h-0 flex-1 space-y-1 overflow-y-auto px-1">
          {lista.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => alElegir(Number(t.id))} className="flex w-full items-start gap-3 rounded-lg bg-white px-3 py-2 text-left hover:ring-1 hover:ring-magenta/40">
                <ClipboardList size={16} className="mt-0.5 shrink-0 text-magenta-deep" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{t.titulo}</span>
                  <span className="block truncate text-[11px] text-ash">{formatoNombre(t.clienteNombre)} · {t.asignadoNombre ? formatoNombre(t.asignadoNombre).split(" ")[0] : "Sin asignar"} · {ESTADO_TAREA_LABEL[t.estado]}</span>
                </span>
              </button>
            </li>
          ))}
          {!lista.length && <li className="py-8 text-center text-sm text-ash">No hay tareas para mostrar.</li>}
        </ul>
      </div>
    </Modal>
  );
}

export function CompartirCliente({ alCerrar, alElegir }: { alCerrar: () => void; alElegir: (clienteId: number) => void }) {
  const { clientes } = useApp();
  const [q, setQ] = useState("");
  const lista = clientes.filter((c) => sinTildes(`${c.nombre} ${c.nit}`).includes(sinTildes(q))).slice(0, 80);
  return (
    <Modal titulo="Compartir un cliente" alCerrar={alCerrar}>
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
        <Buscador valor={q} alCambiar={setQ} placeholder="Buscar por nombre o NIT…" />
        <ul className="-mx-1 min-h-0 flex-1 space-y-1 overflow-y-auto px-1">
          {lista.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => alElegir(Number(c.id))} className="flex w-full items-center gap-3 rounded-lg bg-white px-3 py-2 text-left hover:ring-1 hover:ring-magenta/40">
                <Building2 size={16} className="shrink-0 text-ink" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{formatoNombre(c.nombre)}</span>
                  <span className="block font-mono text-[11px] text-ash">NIT {c.nit}</span>
                </span>
              </button>
            </li>
          ))}
          {!lista.length && <li className="py-8 text-center text-sm text-ash">No hay clientes para mostrar.</li>}
        </ul>
      </div>
    </Modal>
  );
}

/** Convertir lo que se dijo en el chat en una tarea con responsable, cliente y fecha. */
export function NuevaTareaChat({ textoInicial, asignadoInicial, alCerrar, alCrear, etiquetaBoton = "Crear y avisar por el chat" }: {
  etiquetaBoton?: string;
  textoInicial: string;
  asignadoInicial: number | null;
  alCerrar: () => void;
  alCrear: (tareaId: number, asignadoId: number) => void;
}) {
  const { clientes, crearTarea, usuarioActual } = useApp();
  const [equipo, setEquipo] = useState<ApiEmpleado[]>([]);
  const primera = textoInicial.trim().split("\n")[0].slice(0, 120);
  const [titulo, setTitulo] = useState(primera);
  const [descripcion, setDescripcion] = useState(textoInicial.trim().length > primera.length ? textoInicial.trim().slice(0, 1900) : "");
  const [clienteId, setClienteId] = useState("");
  const [asignadoA, setAsignadoA] = useState(asignadoInicial ? String(asignadoInicial) : "");
  const [prioridad, setPrioridad] = useState<PrioridadTarea>("normal");
  const [fechaLimite, setFechaLimite] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.equipo().then((r) => setEquipo(r.employees)).catch(() => setEquipo([]));
  }, []);
  const asignables = useMemo(() => {
    const lista = equipo.map((e) => ({ id: e.id, nombre: formatoNombre(e.nombre) }));
    if (usuarioActual?.dbId !== undefined && usuarioActual.rol !== "super_admin" && !lista.some((a) => a.id === usuarioActual.dbId)) lista.push({ id: usuarioActual.dbId, nombre: `${usuarioActual.nombre} (yo)` });
    return lista.sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [equipo, usuarioActual]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setError(null);
    const r = await crearTarea({ clienteId, titulo: titulo.trim(), descripcion: descripcion.trim() || undefined, asignadoA: Number(asignadoA), prioridad, fechaLimite: fechaLimite || undefined });
    setOcupado(false);
    if (!r.ok || !r.tareaId) return setError(r.error ?? "No se pudo crear la tarea.");
    alCrear(Number(r.tareaId), Number(asignadoA));
  }

  const campo = "w-full rounded-lg border border-ink/10 bg-white px-3 py-2 text-sm outline-none focus:border-magenta/50 focus:ring-2 focus:ring-magenta/15";
  return (
    <Modal titulo="Nueva tarea" alCerrar={alCerrar}>
      <form onSubmit={enviar} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        <label className="block text-xs font-medium text-ink">Qué hay que hacer
          <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={200} required className={`mt-1 ${campo}`} autoFocus />
        </label>
        <label className="block text-xs font-medium text-ink">Detalle (opcional)
          <textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={2000} rows={3} className={`mt-1 ${campo}`} />
        </label>
        <label className="block text-xs font-medium text-ink">Cliente
          <select value={clienteId} onChange={(e) => setClienteId(e.target.value)} required className={`mt-1 ${campo}`}>
            <option value="">Elige el cliente…</option>
            {clientes.map((c) => <option key={c.id} value={c.id}>{formatoNombre(c.nombre)}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-ink">Para quién
          <select value={asignadoA} onChange={(e) => setAsignadoA(e.target.value)} required className={`mt-1 ${campo}`}>
            <option value="">Elige a la persona…</option>
            {asignables.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs font-medium text-ink">Prioridad
            <select value={prioridad} onChange={(e) => setPrioridad(e.target.value as PrioridadTarea)} className={`mt-1 ${campo}`}>
              <option value="baja">Baja</option><option value="normal">Normal</option><option value="alta">Alta</option><option value="urgente">Urgente</option>
            </select>
          </label>
          <label className="block text-xs font-medium text-ink">Fecha límite
            <input type="date" value={fechaLimite} onChange={(e) => setFechaLimite(e.target.value)} className={`mt-1 ${campo}`} />
          </label>
        </div>
        {error && <p className="text-xs text-folio-red">{error}</p>}
        <button type="submit" disabled={ocupado || titulo.trim().length < 3 || !clienteId || !asignadoA} className="rounded-lg bg-magenta py-2.5 text-sm font-semibold text-white hover:bg-magenta-deep disabled:opacity-50">
          {ocupado ? "Creando…" : etiquetaBoton}
        </button>
      </form>
    </Modal>
  );
}

/** Quiénes están en un grupo, y sumar a más personas. */
export function InfoGrupo({ conv, personas, enLinea, puedeSumar, alCerrar, alSumar }: {
  conv: ApiConversacion;
  personas: ApiPersonaChat[];
  enLinea: number[];
  puedeSumar: boolean;
  alCerrar: () => void;
  alSumar: (ids: number[]) => Promise<string | null>;
}) {
  const [sumando, setSumando] = useState(false);
  const [elegidas, setElegidas] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const miembros = personas.filter((p) => conv.miembros.includes(p.id));
  const otras = personas.filter((p) => !conv.miembros.includes(p.id) && !p.reservada);
  return (
    <Modal titulo={conv.nombre ?? "Grupo"} alCerrar={alCerrar}>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        <p className="flex items-center gap-2 text-sm text-ash"><AvatarGrupo tam={28} general={conv.tipo === "general"} /> {miembros.length} personas</p>
        <ul className="space-y-0.5">
          {miembros.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-lg px-2 py-1.5">
              <Avatar persona={p} tam={34} enLinea={enLinea.includes(p.id)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink">{formatoNombre(p.nombre)}</span>
                <span className="block text-[11px] text-ash">{ROL[p.rol] ?? p.rol}{enLinea.includes(p.id) ? " · en línea" : ""}</span>
              </span>
            </li>
          ))}
        </ul>
        {puedeSumar && conv.tipo === "grupo" && otras.length > 0 && (
          <div className="border-t border-ink/10 pt-3">
            {!sumando ? (
              <button type="button" onClick={() => setSumando(true)} className="flex items-center gap-2 text-sm font-medium text-magenta-deep hover:underline"><UserPlus size={15} /> Añadir personas</button>
            ) : (
              <>
                <p className="mb-2 text-xs font-medium text-ink">Elige a quién añadir</p>
                <ul className="space-y-0.5">
                  {otras.map((p) => (
                    <li key={p.id}>
                      <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-white">
                        <input type="checkbox" checked={elegidas.has(p.id)} onChange={() => setElegidas((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} className="accent-[#E5136F]" />
                        <Avatar persona={p} tam={28} />
                        <span className="text-sm text-ink">{formatoNombre(p.nombre)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                {error && <p className="mt-2 text-xs text-folio-red">{error}</p>}
                <button
                  type="button"
                  disabled={!elegidas.size}
                  onClick={async () => { const e = await alSumar([...elegidas]); if (e) setError(e); }}
                  className="mt-3 w-full rounded-lg bg-magenta py-2 text-sm font-semibold text-white hover:bg-magenta-deep disabled:opacity-50"
                >
                  Añadir al grupo
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
