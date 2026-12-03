// Mi libreta: los pendientes personales de la gerente. Listas con título y fecha,
// casillas para ir chuleando lo cumplido, sublíneas, fecha límite y cliente opcionales,
// y un clic para convertir una línea en tarea del equipo. Solo la dueña las ve.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { Archive, ArrowDown, ArrowUp, Building2, CalendarDays, Check, ClipboardList, CornerDownRight, MoreHorizontal, Pencil, Plus, Trash2, Undo2, X } from "lucide-react";
import { useApp } from "../context/AppContext";
import { api, ApiError, type ApiItemLibreta, type ApiListaLibreta } from "../lib/api";
import { formatoNombre } from "../lib/texto";
import { NuevaTareaChat } from "../components/chat/Modales";
import { Aviso, Boton, Cargando, entrada, tarjeta, Vacio } from "./contabilidad/ui";

type Pestana = "pendiente" | "listas" | "cumplidas";
type Edicion = { id: number; que: "texto" | "fecha" | "cliente" | "sub" };

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
function fechaCorta(iso: string): string {
  const [a, m, d] = iso.split("-").map(Number);
  return `${d} ${MESES[m - 1]} ${a}`;
}

const principales = (l: ApiListaLibreta) => l.items.filter((i) => i.parentId === null);
const hijosDe = (l: ApiListaLibreta, id: number) => l.items.filter((i) => i.parentId === id);
const estaCumplida = (l: ApiListaLibreta) => l.archivada || (principales(l).length > 0 && principales(l).every((i) => i.hecho));

export default function Libreta() {
  const { clientes } = useApp();
  const [listas, setListas] = useState<ApiListaLibreta[] | null>(null);
  const [hoy, setHoy] = useState("");
  const [pestana, setPestana] = useState<Pestana>("pendiente");
  const [filtro, setFiltro] = useState(""); // "" = todo · "sin" = sin cliente · id de cliente
  const [error, setError] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);
  const [aTarea, setATarea] = useState<{ lista: ApiListaLibreta; item: ApiItemLibreta } | null>(null);

  const cargar = useCallback(async () => {
    try {
      const r = await api.libreta();
      setListas(r.listas);
      setHoy(r.hoy);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo cargar tu libreta.");
      setListas((v) => v ?? []);
    }
  }, []);
  useEffect(() => {
    void cargar();
  }, [cargar]);

  const reemplazar = (lista: ApiListaLibreta) => setListas((v) => (v ?? []).map((l) => (l.id === lista.id ? lista : l)));
  async function ejecutar(accion: () => Promise<{ lista: ApiListaLibreta }>) {
    setError(null);
    try {
      reemplazar((await accion()).lista);
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo guardar el cambio.");
      return false;
    }
  }
  async function borrarLista(l: ApiListaLibreta) {
    if (!window.confirm(`¿Eliminar la lista «${l.titulo}» con todos sus pendientes? No se puede deshacer.`)) return;
    setError(null);
    try {
      await api.borrarListaLibreta(l.id);
      setListas((v) => (v ?? []).filter((x) => x.id !== l.id));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo eliminar la lista.");
    }
  }

  // Filtrar por cliente: cada lista muestra solo los pendientes de ese cliente (con sus sublíneas).
  const filtrar = useCallback(
    (l: ApiListaLibreta): ApiListaLibreta => {
      if (filtro === "") return l;
      const coincide = (i: ApiItemLibreta) => (filtro === "sin" ? i.clienteId === null : i.clienteId === filtro);
      const ids = new Set(principales(l).filter(coincide).map((i) => i.id));
      return { ...l, items: l.items.filter((i) => ids.has(i.id) || (i.parentId !== null && ids.has(i.parentId))) };
    },
    [filtro]
  );
  const vista = useCallback(
    (cumplida: boolean) =>
      (listas ?? [])
        .filter((l) => estaCumplida(l) === cumplida)
        .map(filtrar)
        .filter((l) => filtro === "" || l.items.length > 0),
    [listas, filtrar, filtro]
  );
  const activas = useMemo(() => vista(false), [vista]);
  const cumplidas = useMemo(() => vista(true), [vista]);
  const opcionesCliente = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of listas ?? []) for (const i of l.items) if (i.clienteId && i.clienteNombre) m.set(i.clienteId, i.clienteNombre);
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [listas]);
  const pendientes = useMemo(
    () => activas.map((l) => ({ lista: l, items: principales(l).filter((i) => !i.hecho) })).filter((g) => g.items.length > 0),
    [activas]
  );
  const total = pendientes.reduce((n, g) => n + g.items.length, 0);

  const acciones = { hoy, clientes, ejecutar, ordenar: filtro === "", clienteNuevo: filtro && filtro !== "sin" ? filtro : "", alConvertir: (lista: ApiListaLibreta, item: ApiItemLibreta) => setATarea({ lista, item }) };

  const pestanas: { id: Pestana; texto: string; n: number }[] = [
    { id: "pendiente", texto: "Todo lo pendiente", n: total },
    { id: "listas", texto: "Listas", n: activas.length },
    { id: "cumplidas", texto: "Cumplidas", n: cumplidas.length },
  ];

  return (
    <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-ink">Mi libreta</h1>
          <p className="mt-2 text-sm text-ash">Tus pendientes, sin importar el cliente. Solo tú los ves.</p>
        </div>
        <Boton onClick={() => setCreando(true)}>
          <Plus size={15} /> Nueva lista
        </Boton>
      </div>

      <div role="tablist" className="mt-6 flex gap-1 border-b border-ink/10">
        {pestanas.map((p) => (
          <button
            key={p.id}
            role="tab"
            aria-selected={pestana === p.id}
            onClick={() => setPestana(p.id)}
            className={`-mb-px border-b-2 px-3.5 py-2 text-sm font-semibold transition-colors ${pestana === p.id ? "border-magenta text-magenta-deep" : "border-transparent text-ash hover:text-ink"}`}
          >
            {p.texto}
            {p.n > 0 && <span className="ml-1.5 rounded-full bg-ink/5 px-1.5 py-0.5 font-mono text-[10px] text-ash">{p.n}</span>}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-4">
          <Aviso>{error}</Aviso>
        </div>
      )}

      {listas !== null && listas.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Building2 size={14} className="text-ash" aria-hidden />
          <select value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar por cliente" className={`${entrada} !w-auto max-w-full`}>
            <option value="">Todos los pendientes</option>
            <option value="sin">Sin cliente</option>
            {opcionesCliente.map(([id, nombre]) => (
              <option key={id} value={id}>{formatoNombre(nombre)}</option>
            ))}
          </select>
          {filtro && (
            <button type="button" onClick={() => setFiltro("")} className="text-xs font-semibold text-magenta-deep hover:underline">Quitar filtro</button>
          )}
        </div>
      )}

      {listas === null ? (
        <Cargando />
      ) : (
        <div className="mt-5 space-y-4">
          {pestana === "pendiente" &&
            (pendientes.length === 0 ? (
              <Vacio>{listas.length === 0 ? "Aún no tienes listas. Crea la primera con «Nueva lista»." : filtro ? "No hay pendientes con ese filtro." : "No tienes nada pendiente. ¡Todo está chuleado!"}</Vacio>
            ) : (
              pendientes.map(({ lista, items }) => (
                <section key={lista.id} className={`${tarjeta} p-4`}>
                  <h2 className="font-display text-base font-semibold text-ink">
                    {lista.titulo} <span className="ml-1 font-mono text-[11px] font-normal text-ash">{fechaCorta(lista.fecha)}</span>
                  </h2>
                  <ul className="mt-2 space-y-0.5">
                    {items.map((i) => (
                      <Linea key={i.id} lista={lista} item={i} {...acciones} />
                    ))}
                  </ul>
                </section>
              ))
            ))}

          {pestana === "listas" &&
            (activas.length === 0 ? (
              <Vacio>{filtro ? "Ninguna lista en curso tiene pendientes con ese filtro." : "No hay listas en curso. Crea una con «Nueva lista»."}</Vacio>
            ) : (
              activas.map((l) => <Lista key={l.id} lista={l} {...acciones} alBorrar={() => borrarLista(l)} />)
            ))}

          {pestana === "cumplidas" &&
            (cumplidas.length === 0 ? (
              <Vacio>{filtro ? "Ninguna lista cumplida tiene pendientes con ese filtro." : "Aquí aparecen las listas que ya cumpliste por completo o archivaste."}</Vacio>
            ) : (
              cumplidas.map((l) => <Lista key={l.id} lista={l} {...acciones} alBorrar={() => borrarLista(l)} />)
            ))}
        </div>
      )}

      {creando && (
        <NuevaLista
          hoy={hoy}
          clienteInicial={acciones.clienteNuevo}
          alCerrar={() => setCreando(false)}
          alCrear={(l) => {
            setListas((v) => [l, ...(v ?? [])]);
            setCreando(false);
            setPestana("listas");
          }}
        />
      )}

      {aTarea && (
        <NuevaTareaChat
          textoInicial={aTarea.item.texto}
          asignadoInicial={null}
          etiquetaBoton="Crear la tarea"
          alCerrar={() => setATarea(null)}
          alCrear={(tareaId) => {
            const { item } = aTarea;
            setATarea(null);
            void ejecutar(() => api.editarItemLibreta(item.id, { tareaId }));
          }}
        />
      )}
    </div>
  );
}

type Acciones = {
  hoy: string;
  clientes: { id: string; nombre: string }[];
  ordenar: boolean; // subir/bajar solo con la lista completa a la vista
  clienteNuevo: string; // cliente con el que arrancan los pendientes nuevos (el del filtro)
  ejecutar: (accion: () => Promise<{ lista: ApiListaLibreta }>) => Promise<boolean>;
  alConvertir: (lista: ApiListaLibreta, item: ApiItemLibreta) => void;
};

/** Una lista como una hoja de libreta: título, fecha, avance y sus líneas. */
function Lista({ lista, alBorrar, ...acc }: Acciones & { lista: ApiListaLibreta; alBorrar: () => void }) {
  const { ejecutar, clientes, clienteNuevo } = acc;
  const [editandoTitulo, setEditandoTitulo] = useState(false);
  const [titulo, setTitulo] = useState(lista.titulo);
  const [menu, setMenu] = useState(false);
  const raiz = principales(lista);
  const hechas = raiz.filter((i) => i.hecho).length;

  async function guardarTitulo(e: FormEvent) {
    e.preventDefault();
    if (titulo.trim() && titulo.trim() !== lista.titulo) await ejecutar(() => api.editarListaLibreta(lista.id, { titulo: titulo.trim() }));
    setEditandoTitulo(false);
  }

  return (
    <section className={`${tarjeta} p-4 ${lista.archivada ? "opacity-70" : ""}`}>
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {editandoTitulo ? (
            <form onSubmit={guardarTitulo} className="flex items-center gap-2">
              <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={120} autoFocus className={entrada} aria-label="Título de la lista" />
              <button type="submit" aria-label="Guardar título" className="rounded-full p-1.5 text-folio-green hover:bg-folio-green/10"><Check size={16} /></button>
              <button type="button" aria-label="Cancelar" onClick={() => { setTitulo(lista.titulo); setEditandoTitulo(false); }} className="rounded-full p-1.5 text-ash hover:bg-ink/5"><X size={16} /></button>
            </form>
          ) : (
            <h2 className="font-display text-lg font-semibold text-ink">{lista.titulo}</h2>
          )}
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ash">
            <label className="flex items-center gap-1">
              <CalendarDays size={12} />
              <input
                type="date"
                value={lista.fecha}
                onChange={(e) => e.target.value && void ejecutar(() => api.editarListaLibreta(lista.id, { fecha: e.target.value }))}
                aria-label="Fecha de la lista"
                className="rounded border-0 bg-transparent p-0 font-mono text-xs text-ash focus:outline-none focus:ring-1 focus:ring-magenta/40"
              />
            </label>
            {raiz.length > 0 && <span className="font-mono">{hechas}/{raiz.length} cumplidos</span>}
            {lista.archivada && <span className="rounded-full bg-ink/5 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider">Archivada</span>}
          </div>
        </div>
        <div className="relative">
          <button type="button" aria-label="Opciones de la lista" onClick={() => setMenu((v) => !v)} className="rounded-full p-1.5 text-ash hover:bg-ink/5 hover:text-ink">
            <MoreHorizontal size={18} />
          </button>
          {menu && (
            <Menu alCerrar={() => setMenu(false)}>
              <ItemMenu icono={<Pencil size={14} />} onClick={() => { setMenu(false); setEditandoTitulo(true); }}>Cambiar título</ItemMenu>
              <ItemMenu icono={lista.archivada ? <Undo2 size={14} /> : <Archive size={14} />} onClick={() => { setMenu(false); void ejecutar(() => api.editarListaLibreta(lista.id, { archivada: !lista.archivada })); }}>
                {lista.archivada ? "Volver a las listas" : "Archivar"}
              </ItemMenu>
              <ItemMenu icono={<Trash2 size={14} />} peligro onClick={() => { setMenu(false); alBorrar(); }}>Eliminar lista</ItemMenu>
            </Menu>
          )}
        </div>
      </header>

      <ul className="mt-3 space-y-0.5">
        {raiz.map((i, n) => (
          <Linea key={i.id} lista={lista} item={i} primero={n === 0} ultimo={n === raiz.length - 1} {...acc} />
        ))}
      </ul>
      {raiz.length === 0 && <p className="mt-3 text-sm text-ash">Lista vacía: escribe el primer pendiente aquí abajo.</p>}
      <AgregarLinea clientes={clientes} porDefecto={clienteNuevo} alAgregar={(texto, clienteId) => ejecutar(() => api.agregarItemsLibreta(lista.id, { texto, clienteId: clienteId || undefined }))} />
    </section>
  );
}

/** Una línea con su casilla cuadrada, sus sublíneas y sus opciones. */
function Linea({ lista, item, primero = true, ultimo = true, hoy, clientes, ejecutar, alConvertir, ordenar, sub = false }: Omit<Acciones, "clienteNuevo"> & {
  lista: ApiListaLibreta;
  item: ApiItemLibreta;
  primero?: boolean;
  ultimo?: boolean;
  sub?: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const [edicion, setEdicion] = useState<Edicion["que"] | null>(null);
  const [texto, setTexto] = useState(item.texto);
  const hijos = hijosDe(lista, item.id);
  const vencida = !item.hecho && !!item.fechaLimite && !!hoy && item.fechaLimite < hoy;

  async function guardarTexto(e: FormEvent) {
    e.preventDefault();
    if (texto.trim() && texto.trim() !== item.texto) await ejecutar(() => api.editarItemLibreta(item.id, { texto: texto.trim() }));
    setEdicion(null);
  }
  const cerrarYHacer = (fn: () => void) => () => {
    setMenu(false);
    fn();
  };

  return (
    <li>
      <div className="group flex items-start gap-2.5 rounded-lg px-1 py-1 hover:bg-ink/[0.03]">
        <button
          type="button"
          role="checkbox"
          aria-checked={item.hecho}
          aria-label={item.hecho ? "Marcar como pendiente" : "Marcar como cumplido"}
          onClick={() => void ejecutar(() => api.editarItemLibreta(item.id, { hecho: !item.hecho }))}
          className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[3px] border-2 transition-colors ${item.hecho ? "border-folio-green bg-folio-green text-white" : "border-ink/40 bg-white hover:border-magenta"}`}
        >
          {item.hecho && <Check size={12} strokeWidth={3} />}
        </button>

        <div className="min-w-0 flex-1">
          {edicion === "texto" ? (
            <form onSubmit={guardarTexto} className="flex items-center gap-2">
              <input value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={500} autoFocus className={entrada} aria-label="Texto del pendiente" />
              <button type="submit" aria-label="Guardar" className="rounded-full p-1.5 text-folio-green hover:bg-folio-green/10"><Check size={16} /></button>
              <button type="button" aria-label="Cancelar" onClick={() => { setTexto(item.texto); setEdicion(null); }} className="rounded-full p-1.5 text-ash hover:bg-ink/5"><X size={16} /></button>
            </form>
          ) : (
            <p className={`text-[15px] leading-snug ${item.hecho ? "text-ash line-through decoration-ink/40" : "text-ink"}`}>{item.texto}</p>
          )}
          {(item.fechaLimite || item.clienteNombre || item.tareaId) && (
            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
              {item.fechaLimite && (
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono ${vencida ? "bg-folio-red/10 text-folio-red" : "bg-ink/5 text-ash"}`}>
                  <CalendarDays size={11} /> {vencida ? "Venció " : "Para el "}{fechaCorta(item.fechaLimite)}
                </span>
              )}
              {item.clienteNombre && (
                <span className="inline-flex items-center gap-1 rounded-full bg-ink/5 px-2 py-0.5 text-ash"><Building2 size={11} /> {formatoNombre(item.clienteNombre)}</span>
              )}
              {item.tareaId && (
                <Link to="/tareas" className="inline-flex items-center gap-1 rounded-full bg-folio-green/10 px-2 py-0.5 font-semibold text-folio-green hover:underline"><ClipboardList size={11} /> Ya es una tarea</Link>
              )}
            </p>
          )}

          {edicion === "fecha" && (
            <div className="mt-1.5 flex items-center gap-2">
              <input
                type="date"
                defaultValue={item.fechaLimite ?? ""}
                autoFocus
                aria-label="Fecha límite"
                onChange={(e) => { void ejecutar(() => api.editarItemLibreta(item.id, { fechaLimite: e.target.value || null })); setEdicion(null); }}
                className={`${entrada} !w-auto`}
              />
              {item.fechaLimite && <button type="button" className="text-xs font-semibold text-magenta-deep hover:underline" onClick={() => { void ejecutar(() => api.editarItemLibreta(item.id, { fechaLimite: null })); setEdicion(null); }}>Quitar</button>}
              <button type="button" aria-label="Cerrar" onClick={() => setEdicion(null)} className="rounded-full p-1 text-ash hover:bg-ink/5"><X size={14} /></button>
            </div>
          )}
          {edicion === "cliente" && (
            <div className="mt-1.5 flex items-center gap-2">
              <select
                value={item.clienteId ?? ""}
                autoFocus
                aria-label="Cliente"
                onChange={(e) => { void ejecutar(() => api.editarItemLibreta(item.id, { clienteId: e.target.value || null })); setEdicion(null); }}
                className={`${entrada} !w-auto max-w-full`}
              >
                <option value="">Sin cliente</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{formatoNombre(c.nombre)}</option>)}
              </select>
              <button type="button" aria-label="Cerrar" onClick={() => setEdicion(null)} className="rounded-full p-1 text-ash hover:bg-ink/5"><X size={14} /></button>
            </div>
          )}
        </div>

        <div className="relative">
          <button type="button" aria-label="Opciones del pendiente" onClick={() => setMenu((v) => !v)} className="rounded-full p-1 text-ash opacity-60 hover:bg-ink/5 hover:text-ink group-hover:opacity-100 focus:opacity-100">
            <MoreHorizontal size={16} />
          </button>
          {menu && (
            <Menu alCerrar={() => setMenu(false)}>
              <ItemMenu icono={<Pencil size={14} />} onClick={cerrarYHacer(() => { setTexto(item.texto); setEdicion("texto"); })}>Editar texto</ItemMenu>
              {!sub && <ItemMenu icono={<CornerDownRight size={14} />} onClick={cerrarYHacer(() => setEdicion("sub"))}>Añadir sublínea</ItemMenu>}
              {!sub && <ItemMenu icono={<CalendarDays size={14} />} onClick={cerrarYHacer(() => setEdicion("fecha"))}>{item.fechaLimite ? "Cambiar fecha límite" : "Poner fecha límite"}</ItemMenu>}
              {!sub && <ItemMenu icono={<Building2 size={14} />} onClick={cerrarYHacer(() => setEdicion("cliente"))}>{item.clienteId ? "Cambiar cliente" : "Enlazar un cliente"}</ItemMenu>}
              {!sub && !item.tareaId && <ItemMenu icono={<ClipboardList size={14} />} onClick={cerrarYHacer(() => alConvertir(lista, item))}>Convertir en tarea</ItemMenu>}
              {ordenar && !primero && <ItemMenu icono={<ArrowUp size={14} />} onClick={cerrarYHacer(() => void ejecutar(() => api.moverItemLibreta(item.id, "arriba")))}>Subir</ItemMenu>}
              {ordenar && !ultimo && <ItemMenu icono={<ArrowDown size={14} />} onClick={cerrarYHacer(() => void ejecutar(() => api.moverItemLibreta(item.id, "abajo")))}>Bajar</ItemMenu>}
              <ItemMenu icono={<Trash2 size={14} />} peligro onClick={cerrarYHacer(() => void ejecutar(() => api.borrarItemLibreta(item.id)))}>Eliminar{hijos.length ? " con sus sublíneas" : ""}</ItemMenu>
            </Menu>
          )}
        </div>
      </div>

      {(hijos.length > 0 || edicion === "sub") && (
        <ul className="ml-7 space-y-0.5 border-l border-ink/10 pl-3">
          {hijos.map((h, n) => (
            <Linea key={h.id} lista={lista} item={h} sub primero={n === 0} ultimo={n === hijos.length - 1} hoy={hoy} clientes={clientes} ejecutar={ejecutar} alConvertir={alConvertir} ordenar={ordenar} />
          ))}
          {edicion === "sub" && (
            <li className="py-1">
              <AgregarLinea
                autoFocus
                placeholder="Sublínea…"
                alCancelar={() => setEdicion(null)}
                alAgregar={async (t) => {
                  const ok = await ejecutar(() => api.agregarItemsLibreta(lista.id, { texto: t, parentId: item.id }));
                  return ok;
                }}
              />
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

/** Escribe un pendiente y Enter lo agrega. Pegar varias líneas crea un pendiente por línea. */
function AgregarLinea({ alAgregar, placeholder = "Añadir un pendiente… (o pega varias líneas)", autoFocus = false, alCancelar, clientes, porDefecto = "" }: {
  alAgregar: (texto: string, clienteId: string) => Promise<boolean>;
  clientes?: { id: string; nombre: string }[];
  porDefecto?: string;
  placeholder?: string;
  autoFocus?: boolean;
  alCancelar?: () => void;
}) {
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [elegido, setElegido] = useState<string | null>(null); // null = el cliente del filtro (o ninguno)
  const cliente = elegido ?? porDefecto;
  const caja = useRef<HTMLTextAreaElement>(null);

  async function enviar() {
    if (!texto.trim() || ocupado) return;
    setOcupado(true);
    const ok = await alAgregar(texto, cliente);
    setOcupado(false);
    if (ok) {
      setTexto("");
      caja.current?.focus();
    }
  }
  function alTeclear(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void enviar();
    }
    if (e.key === "Escape" && alCancelar) alCancelar();
  }

  return (
    <div className="mt-3 flex items-start gap-2">
      <Plus size={16} className="mt-2 shrink-0 text-ash" aria-hidden />
      <textarea
        ref={caja}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={alTeclear}
        rows={texto.includes("\n") ? Math.min(6, texto.split("\n").length) : 1}
        maxLength={5000}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label="Nuevo pendiente"
        disabled={ocupado}
        className="min-w-0 flex-1 resize-none rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-sm text-ink placeholder:text-ash-light hover:border-ink/10 focus:border-magenta/50 focus:bg-white focus:outline-none"
      />
      {clientes && (
        <select value={cliente} onChange={(e) => setElegido(e.target.value)} aria-label="Cliente del nuevo pendiente" className="max-w-[9.5rem] shrink-0 rounded-lg border border-ink/10 bg-white/70 px-2 py-1.5 text-xs text-ink/80 focus:border-magenta/50 focus:outline-none sm:max-w-[13rem]">
          <option value="">Sin cliente</option>
          {clientes.map((c) => <option key={c.id} value={c.id}>{formatoNombre(c.nombre)}</option>)}
        </select>
      )}
      {texto.trim() && (
        <Boton className="!px-3 !py-1.5" ocupado={ocupado} onClick={() => void enviar()}>
          Añadir
        </Boton>
      )}
    </div>
  );
}

function NuevaLista({ hoy, clienteInicial, alCerrar, alCrear }: { hoy: string; clienteInicial: string; alCerrar: () => void; alCrear: (l: ApiListaLibreta) => void }) {
  const { clientes } = useApp();
  const [clienteId, setClienteId] = useState(clienteInicial);
  const [titulo, setTitulo] = useState("");
  const [fecha, setFecha] = useState(hoy);
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const tecla = (e: globalThis.KeyboardEvent) => e.key === "Escape" && alCerrar();
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [alCerrar]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setError(null);
    try {
      const r = await api.crearListaLibreta({ titulo: titulo.trim() || undefined, fecha: fecha || undefined, texto, clienteId: clienteId || undefined });
      alCrear(r.lista);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo crear la lista.");
      setOcupado(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && alCerrar()}>
      <form onSubmit={enviar} role="dialog" aria-label="Nueva lista" className="flex max-h-[90dvh] w-full max-w-lg flex-col gap-3 overflow-y-auto rounded-t-2xl bg-paper p-5 shadow-xl sm:rounded-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold text-ink">Nueva lista</h2>
          <button type="button" aria-label="Cerrar" onClick={alCerrar} className="rounded-full p-1.5 text-ash hover:bg-ink/5"><X size={18} /></button>
        </div>
        <label className="block text-xs font-medium text-ink">Título
          <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={120} placeholder="Ej.: Compromisos con Aleja" autoFocus className={`mt-1 ${entrada}`} />
        </label>
        <label className="block text-xs font-medium text-ink">Fecha
          <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={`mt-1 ${entrada}`} />
        </label>
        <label className="block text-xs font-medium text-ink">Pendientes (uno por línea, opcional)
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={6} maxLength={20000} placeholder={"Revisión ECT desde abril\nRevisión fundación\nNovedades Hasscol"} className={`mt-1 ${entrada}`} />
        </label>
        {texto.trim() && (
          <label className="block text-xs font-medium text-ink">Cliente de estos pendientes (opcional)
            <select value={clienteId} onChange={(e) => setClienteId(e.target.value)} className={`mt-1 ${entrada}`}>
              <option value="">Sin cliente</option>
              {clientes.map((c) => <option key={c.id} value={c.id}>{formatoNombre(c.nombre)}</option>)}
            </select>
          </label>
        )}
        {error && <Aviso>{error}</Aviso>}
        <Boton type="submit" ocupado={ocupado} className="py-2.5">Crear lista</Boton>
      </form>
    </div>
  );
}

/** Menú desplegable: un velo transparente detrás lo cierra al tocar fuera. */
function Menu({ alCerrar, children }: { alCerrar: () => void; children: React.ReactNode }) {
  return (
    <>
      <div className="fixed inset-0 z-30" onClick={alCerrar} aria-hidden />
      <div role="menu" className="absolute right-0 top-full z-40 mt-1 w-56 rounded-xl border border-ink/10 bg-white p-1 shadow-lg">
        {children}
      </div>
    </>
  );
}

function ItemMenu({ icono, peligro = false, onClick, children }: { icono: React.ReactNode; peligro?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm ${peligro ? "text-folio-red hover:bg-folio-red/10" : "text-ink hover:bg-ink/5"}`}>
      {icono} {children}
    </button>
  );
}
