import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Search,
  ChevronLeft,
  CalendarClock,
  Cake,
  PartyPopper,
  Phone,
  Mail,
  Building2,
  IdCard,
  UserCircle2,
  Wallet,
  Loader2,
  Paperclip,
  Download,
  RotateCcw,
  FileText,
  Pencil,
  Bell,
  Plus,
  Upload,
  UserMinus,
  FolderOpen,
} from "lucide-react";
import { FichaCliente } from "../components/FichaCliente";
import { ImportarObligaciones } from "../components/ImportarObligaciones";
import { AccionesObligacion, NuevaObligacion, ObligacionesAnuladas } from "../components/Obligaciones";
import { proximaPendiente, riesgoDe } from "../lib/riesgo";
import { Boton } from "./contabilidad/ui";
import { NotasCliente } from "../components/NotasCliente";
import { porAtender } from "../lib/notas";
import { useApp } from "../context/AppContext";
import { Stamp } from "../components/Stamp";
import type { Cliente, Obligacion, Documento } from "../data/seed";
import { api } from "../lib/api";
import { estaAbierta } from "../lib/tareas";
import { formatoNombre } from "../lib/texto";
import { iconoObligacion, ESTADO_INFO, formatoFechaCorta, diasEntreFechas, etiquetaTiempo, diaLocal } from "../lib/obligaciones";
import { proximaFechaAnual, aniosDesde, diaMesCorto, formatoPesos, CARTERA_INFO } from "../lib/relacion";

const DIAS_SPOTLIGHT = 14;

export default function Clientes() {
  const { usuarioActual, clientes, clientesRetirados, notas } = useApp();
  const gerencia = usuarioActual?.rol === "gerente" || usuarioActual?.rol === "super_admin";
  const [panel, setPanel] = useState<"nuevo" | "importar" | null>(null);
  const [verRetirados, setVerRetirados] = useState(false);
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [busqueda, setBusqueda] = useState("");

  const hoy = useMemo(() => new Date(), []);

  // Gerencia ve todos los clientes de la firma; el resto, los que lleva (como
  // responsable, revisor o líder de ese equipo) — así su panel no se llena de
  // clientes que no le corresponden.
  const misClientes = useMemo(() => clientes.filter((c) => c.acceso !== false), [clientes]);

  const seleccionado = id ? [...misClientes, ...clientesRetirados].find((c) => c.id === id) ?? null : null;

  const fechasEspeciales = useMemo(() => {
    const eventos: { cliente: Cliente; tipo: "cumpleaños" | "aniversario"; dias: number; detalle: string }[] = [];
    for (const c of misClientes) {
      const cumple = proximaFechaAnual(c.contacto.fechaNacimiento, hoy);
      if (cumple.dias <= DIAS_SPOTLIGHT) {
        eventos.push({ cliente: c, tipo: "cumpleaños", dias: cumple.dias, detalle: c.contacto.nombre });
      }
      const aniversario = proximaFechaAnual(c.clienteDesde, hoy);
      if (aniversario.dias <= DIAS_SPOTLIGHT) {
        const anios = aniosDesde(c.clienteDesde, hoy) + (aniversario.dias === 0 ? 0 : 1);
        eventos.push({ cliente: c, tipo: "aniversario", dias: aniversario.dias, detalle: `${anios} año${anios === 1 ? "" : "s"} con GCT` });
      }
    }
    return eventos.sort((a, b) => a.dias - b.dias);
  }, [misClientes, hoy]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const lista = q
      ? misClientes.filter((c) => c.nombre.toLowerCase().includes(q) || c.nit.includes(q))
      : misClientes;
    return [...lista].sort((a, b) => {
      const pa = proximaPendiente(a);
      const pb = proximaPendiente(b);
      if (!pa && !pb) return a.nombre.localeCompare(b.nombre);
      if (!pa) return 1;
      if (!pb) return -1;
      return pa.vencimiento.localeCompare(pb.vencimiento);
    });
  }, [misClientes, busqueda]);

  if (seleccionado) {
    return <DetalleCliente key={seleccionado.id} cliente={seleccionado} hoy={hoy} onVolver={() => navigate("/clientes")} />;
  }

  const esPropio = usuarioActual?.rol === "contador" || usuarioActual?.rol === "auxiliar";
  const totalPendientes = misClientes.reduce(
    (n, c) => n + c.obligaciones.filter((o) => o.estado === "pendiente").length,
    0
  );

  return (
    <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-10">
      <h1 className="font-display text-3xl font-semibold text-ink">{esPropio ? "Mis clientes" : "Clientes de la firma"}</h1>
      <p className="mt-2 text-sm text-ash">
        {misClientes.length} clientes · {totalPendientes} obligaciones tributarias pendientes
      </p>

      {gerencia && panel === null && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Boton onClick={() => setPanel("nuevo")}>
            <Plus size={14} /> Nuevo cliente
          </Boton>
          <Boton variante="secundario" onClick={() => setPanel("importar")}>
            <Upload size={14} /> Cargar obligaciones
          </Boton>
        </div>
      )}
      {panel === "nuevo" && (
        <FichaCliente
          onCerrar={() => setPanel(null)}
          onCreado={(nuevo) => {
            setPanel(null);
            navigate(`/clientes/${nuevo}`);
          }}
        />
      )}
      {panel === "importar" && <ImportarObligaciones onCerrar={() => setPanel(null)} />}

      {fechasEspeciales.length > 0 && (
        <div className="mt-6 rounded-2xl border border-magenta/15 bg-magenta/5 p-4 sm:p-5">
          <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-magenta-deep">
            <PartyPopper size={13} /> Próximos cumpleaños y aniversarios
          </p>
          <div className="mt-3 flex flex-col gap-2">
            {fechasEspeciales.map((ev, i) => (
              <button
                key={i}
                onClick={() => navigate(`/clientes/${ev.cliente.id}`)}
                className="flex items-center justify-between gap-3 rounded-lg bg-white/60 px-3.5 py-2.5 text-left transition-colors hover:bg-white"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {ev.tipo === "cumpleaños" ? (
                    <Cake size={15} className="shrink-0 text-magenta-deep" />
                  ) : (
                    <PartyPopper size={15} className="shrink-0 text-magenta-deep" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{ev.cliente.nombre}</p>
                    <p className="truncate text-xs text-ash">
                      {ev.tipo === "cumpleaños" ? "Cumpleaños de " : "Aniversario · "}
                      {ev.detalle}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-magenta-deep">
                  {ev.dias === 0 ? "Hoy" : ev.dias === 1 ? "Mañana" : `En ${ev.dias} días`}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="relative mt-6">
        <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ash-light" />
        <input
          type="text"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscar cliente o NIT..."
          className="w-full rounded-full border border-ink/10 bg-white/70 py-2.5 pl-10 pr-4 text-sm text-ink placeholder:text-ash-light focus:border-magenta/40 focus:outline-none"
        />
      </div>

      <div className="mt-6 flex flex-col gap-2.5">
        {misClientes.length === 0 ? (
          <p className="rounded-lg border border-dashed border-ash-light px-5 py-8 text-center text-sm text-ash">
            {esPropio
              ? "Todavía no tienes clientes asignados."
              : "Todavía no hay clientes cargados. Cuando se agreguen, sus vencimientos aparecerán acá."}
          </p>
        ) : filtrados.length === 0 ? (
          <p className="rounded-lg border border-dashed border-ash-light px-5 py-8 text-center text-sm text-ash">
            Ningún cliente coincide con "{busqueda}".
          </p>
        ) : (
          filtrados.map((c) => {
            const proxima = proximaPendiente(c);
            const pendientes = c.obligaciones.filter((o) => o.estado === "pendiente").length;
            const alertas = notas.filter((n) => n.clienteId === c.id && porAtender(n)).length;
            return (
              <button
                key={c.id}
                onClick={() => navigate(`/clientes/${c.id}`)}
                className="flex items-center justify-between gap-3 rounded-lg border border-ink/10 bg-white/60 px-4 py-4 text-left transition-colors hover:border-magenta/40 sm:px-5"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink">{c.nombre}</p>
                  <p className="mt-0.5 truncate text-xs text-ash">
                    {pendientes} pendiente{pendientes === 1 ? "" : "s"}
                    {proxima && (
                      <>
                        {" "}
                        · próx. {formatoFechaCorta(proxima.vencimiento)} ({etiquetaTiempo(diasEntreFechas(hoy, proxima.vencimiento))})
                      </>
                    )}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {alertas > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-magenta/10 px-2 py-0.5 font-mono text-[10px] text-magenta-deep">
                      <Bell size={10} /> {alertas}
                      <span className="sr-only"> alertas por atender</span>
                    </span>
                  )}
                  {c.estadoCartera === "en_mora" && (
                    <span className="hidden rounded-full border-[1.5px] border-folio-red bg-white/40 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide text-folio-red sm:inline-block">
                      Mora
                    </span>
                  )}
                  <Stamp estado={riesgoDe(c, hoy)} compact />
                </div>
              </button>
            );
          })
        )}
      </div>

      {gerencia && clientesRetirados.length > 0 && (
        <div className="mt-8">
          <button
            type="button"
            aria-expanded={verRetirados}
            onClick={() => setVerRetirados((v) => !v)}
            className="text-xs font-semibold text-ash underline underline-offset-4 hover:text-magenta-deep"
          >
            {verRetirados ? "Ocultar retirados" : `Ver clientes retirados (${clientesRetirados.length})`}
          </button>
          {verRetirados && (
            <div className="mt-3 flex flex-col gap-2">
              {clientesRetirados.map((c) => (
                <button
                  key={c.id}
                  onClick={() => navigate(`/clientes/${c.id}`)}
                  className="rounded-lg border border-ink/10 bg-ink/5 px-4 py-3 text-left hover:border-magenta/40"
                >
                  <p className="truncate text-sm font-medium text-ink">{c.nombre}</p>
                  <p className="mt-0.5 truncate text-xs text-ash">
                    Retirado el {formatoFechaCorta(diaLocal(c.retiro?.en ?? ""))} · {c.retiro?.motivo}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DetalleCliente({ cliente, hoy, onVolver }: { cliente: Cliente; hoy: Date; onVolver: () => void }) {
  const { usuarioActual, tareas, actualizarEstadoObligacion, subirSoporteObligacion, recargarClientes, recargarNotas } = useApp();
  const [editando, setEditando] = useState(false);
  const [agregando, setAgregando] = useState(false);
  const [retirando, setRetirando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [errorRetiro, setErrorRetiro] = useState<string | null>(null);
  const gerencia = usuarioActual?.rol === "gerente" || usuarioActual?.rol === "super_admin";
  const retirado = Boolean(cliente.retiro);
  const puedeEditar = gerencia || usuarioActual?.editaClientes === true;
  const abiertas = tareas.filter((t) => t.clienteId === cliente.id && estaAbierta(t)).length;

  async function cambiarRetiro(accion: () => Promise<unknown>) {
    setErrorRetiro(null);
    setOcupado(true);
    try {
      await accion();
      await recargarClientes();
      recargarNotas();
      setRetirando(false);
      setMotivo("");
    } catch (x) {
      setErrorRetiro(x instanceof Error ? x.message : "No se pudo completar.");
    } finally {
      setOcupado(false);
    }
  }
  const proxima = proximaPendiente(cliente);
  const pendientes = cliente.obligaciones.filter((o) => o.estado === "pendiente").length;
  const cumple = proximaFechaAnual(cliente.contacto.fechaNacimiento, hoy);
  const aniversario = proximaFechaAnual(cliente.clienteDesde, hoy);
  const aniosCliente = aniosDesde(cliente.clienteDesde, hoy);
  const cartera = CARTERA_INFO[cliente.estadoCartera];

  const porMes = useMemo(() => {
    const grupos = new Map<string, Obligacion[]>();
    for (const o of cliente.obligaciones) {
      const clave = o.vencimiento.slice(0, 7);
      if (!grupos.has(clave)) grupos.set(clave, []);
      grupos.get(clave)!.push(o);
    }
    for (const lista of grupos.values()) lista.sort((a, b) => a.vencimiento.localeCompare(b.vencimiento));
    return Array.from(grupos.entries()).sort(([a], [b]) => b.localeCompare(a)); // más reciente primero
  }, [cliente]);

  return (
    <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-10">
      <button
        onClick={onVolver}
        className="mb-6 flex items-center gap-1 font-mono text-xs uppercase tracking-wide text-ash hover:text-magenta-deep"
      >
        <ChevronLeft size={14} /> Todos los clientes
      </button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-ash">
            <IdCard size={12} /> {cliente.nit}
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-ink sm:text-3xl">{cliente.nombre}</h1>
          <p className="mt-1 text-sm text-ash">{[cliente.regimen, cliente.ciudad].filter(Boolean).join(" · ")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link
              to={`/contabilidad/${cliente.id}/documentos`}
              className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-white/80 px-3 py-1 text-xs font-semibold text-ink hover:border-magenta/40 hover:text-magenta-deep"
            >
              <FolderOpen size={11} /> Documentos
            </Link>
            {puedeEditar && !editando && (
              <button
                type="button"
                onClick={() => setEditando(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-white/80 px-3 py-1 text-xs font-semibold text-ink hover:border-magenta/40 hover:text-magenta-deep"
              >
                <Pencil size={11} /> Editar ficha
              </button>
            )}
            {gerencia && !retirado && !retirando && (
              <button
                type="button"
                onClick={() => setRetirando(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-folio-red/30 bg-white/80 px-3 py-1 text-xs font-semibold text-folio-red hover:bg-folio-red/10"
              >
                <UserMinus size={11} /> Retirar cliente
              </button>
            )}
          </div>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border-[1.5px] ${cartera.ring} bg-white/40 px-3 py-1 font-mono text-xs uppercase tracking-wide ${cartera.text}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${cartera.dot}`} /> {cartera.label}
        </span>
      </div>

      {editando && <FichaCliente cliente={cliente} onCerrar={() => setEditando(false)} />}

      {cliente.retiro && (
        <div className="mt-5 rounded-xl border border-folio-amber/40 bg-folio-amber/10 p-4 text-sm text-ink">
          <p className="font-semibold">
            Cliente retirado el {formatoFechaCorta(diaLocal(cliente.retiro.en))}
            {cliente.retiro.por ? ` por ${formatoNombre(cliente.retiro.por)}` : ""}
          </p>
          <p className="mt-1">Motivo: {cliente.retiro.motivo}</p>
          <p className="mt-1 text-xs text-ash">No aparece en los semáforos, tareas nuevas ni alertas. Su información se conserva.</p>
          {gerencia && (
            <Boton variante="secundario" className="mt-3" ocupado={ocupado} onClick={() => void cambiarRetiro(() => api.reactivarCliente(cliente.id))}>
              Reactivar cliente
            </Boton>
          )}
          {errorRetiro && <p className="mt-2 text-xs text-folio-red">{errorRetiro}</p>}
        </div>
      )}

      {retirando && !retirado && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void cambiarRetiro(() => api.retirarCliente(cliente.id, motivo));
          }}
          className="mt-5 flex flex-col gap-2 rounded-xl border border-folio-red/30 bg-folio-red/5 p-4"
        >
          <p className="text-sm font-semibold text-ink">Retirar a {cliente.nombre}</p>
          <p className="text-xs text-ash">
            Deja de aparecer en el trabajo del equipo. No se borra nada y puedes reactivarlo.
            {abiertas > 0 && (
              <strong className="text-folio-red">
                {" "}
                Tiene {abiertas} tarea{abiertas === 1 ? "" : "s"} sin finalizar: revísalas en Tareas.
              </strong>
            )}
          </p>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink">
            ¿Por qué se retira?
            <input
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              autoFocus
              maxLength={500}
              className="rounded-lg border border-ink/15 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-magenta"
            />
          </label>
          {errorRetiro && <p className="text-xs text-folio-red">{errorRetiro}</p>}
          <div className="flex justify-end gap-2">
            <Boton variante="secundario" className="px-3 py-1.5 text-xs" onClick={() => setRetirando(false)}>
              Cancelar
            </Boton>
            <Boton type="submit" variante="peligro" className="px-3 py-1.5 text-xs" ocupado={ocupado} disabled={motivo.trim().length < 5}>
              Confirmar retiro
            </Boton>
          </div>
        </form>
      )}

      {/* Contacto y relación */}
      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-ink/10 bg-white/60 p-4">
          <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-ash">
            <UserCircle2 size={13} /> Persona de contacto
          </p>
          <p className="mt-1.5 text-sm font-medium text-ink">{cliente.contacto.nombre || "Sin registrar"}</p>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-ash">
            <Phone size={12} /> {cliente.contacto.telefono || "Sin teléfono"}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 break-all text-xs text-ash">
            <Mail size={12} className="shrink-0" /> {cliente.contacto.correo || "Sin correo"}
          </p>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-magenta-deep">
            <Cake size={12} />
            {cliente.contacto.fechaNacimiento ? (
              <>
                Cumpleaños {diaMesCorto(cliente.contacto.fechaNacimiento)}
                {cumple.dias <= DIAS_SPOTLIGHT && (
                  <span className="font-mono">· {cumple.dias === 0 ? "hoy" : cumple.dias === 1 ? "mañana" : `en ${cumple.dias} días`}</span>
                )}
              </>
            ) : (
              <span className="text-ash">Cumpleaños no registrado</span>
            )}
          </p>
        </div>

        <div className="rounded-lg border border-ink/10 bg-white/60 p-4">
          <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-ash">
            <Building2 size={13} /> Relación con GCT
          </p>
          <p className="mt-1.5 text-sm font-medium text-ink">
            {cliente.clienteDesde
              ? `Cliente desde ${formatoFechaCorta(cliente.clienteDesde)} · ${aniosCliente} año${aniosCliente === 1 ? "" : "s"}`
              : "Fecha de vinculación no registrada"}
          </p>
          <p className="mt-1 text-xs text-ash">Responsable: {cliente.responsableNombre ?? "Sin asignar"}</p>
          <p className="text-xs text-ash">Revisado por: {cliente.revisorNombre ?? "Sin asignar"}</p>
          {aniversario.dias <= DIAS_SPOTLIGHT && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-magenta-deep">
              <PartyPopper size={12} />
              Aniversario {aniversario.dias === 0 ? "hoy" : aniversario.dias === 1 ? "mañana" : `en ${aniversario.dias} días`}
            </p>
          )}
        </div>

        {cliente.honorariosMensuales !== null && (
          <div className="rounded-lg border border-ink/10 bg-white/60 p-4 sm:col-span-2">
            <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-ash">
              <Wallet size={13} /> Honorarios
            </p>
            <p className="mt-1.5 text-sm font-medium text-ink">
              {cliente.honorariosMensuales ? `${formatoPesos(cliente.honorariosMensuales)} / mes` : "Sin registrar"}
            </p>
          </div>
        )}
      </div>

      {cliente.notas && (
        <div className="mt-3 rounded-lg border border-magenta/15 bg-magenta/5 p-4">
          <p className="font-mono text-[11px] uppercase tracking-wider text-magenta-deep">Notas y preferencias</p>
          <p className="mt-1.5 text-sm leading-relaxed text-ink/80">{cliente.notas}</p>
        </div>
      )}

      {!retirado && (
        <div className="mt-8">
          <NotasCliente clienteId={cliente.id} />
        </div>
      )}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-ink">Obligaciones</h2>
          <p className="text-sm text-ash">
            {cliente.obligaciones.length} en total · {pendientes} pendiente{pendientes === 1 ? "" : "s"}
          </p>
        </div>
        {!retirado && !agregando && (
          <Boton className="px-3 py-1.5 text-xs" onClick={() => setAgregando(true)}>
            <Plus size={13} /> Agregar obligación
          </Boton>
        )}
      </div>
      {agregando && (
        <div className="mt-3">
          <NuevaObligacion clienteId={cliente.id} onCerrar={() => setAgregando(false)} />
        </div>
      )}
      {!proxima && !retirado && (
        <p className="mt-3 rounded-lg border border-folio-amber/40 bg-folio-amber/10 px-4 py-3 text-sm text-ink">
          Este cliente no tiene vencimientos pendientes cargados. Agrega los que siguen para que el semáforo sirva.
        </p>
      )}

      {proxima && (
        <div className="relative mt-4 overflow-hidden rounded-2xl bg-ink px-6 py-6 text-paper">
          <div className="pointer-events-none absolute -left-16 -top-16 h-48 w-48 rounded-full bg-magenta opacity-20 blur-[80px]" />
          <div className="relative flex items-center gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-magenta/20 text-magenta-soft">
              <CalendarClock size={20} />
            </span>
            <div className="min-w-0">
              <p className="font-mono text-[10px] uppercase tracking-wider text-magenta-soft">Próximo vencimiento</p>
              <h3 className="mt-1 truncate font-display text-lg font-semibold text-white">{proxima.tipo}</h3>
              <p className="mt-1 text-sm text-paper/55">
                {formatoFechaCorta(proxima.vencimiento)} · {etiquetaTiempo(diasEntreFechas(hoy, proxima.vencimiento))}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="mt-8 flex flex-col gap-8">
        {porMes.map(([clave, obligaciones]) => (
          <div key={clave}>
            <p className="mb-3 font-mono text-[11px] uppercase tracking-wider text-ash">{etiquetaMes(clave)}</p>
            <div className="flex flex-col gap-2.5">
              {obligaciones.map((o) => (
                <ObligacionCard
                  key={o.id}
                  obligacion={o}
                  hoy={hoy}
                  onCambiarEstado={actualizarEstadoObligacion}
                  onSubirSoporte={subirSoporteObligacion}
                  soloLectura={retirado}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      <ObligacionesAnuladas clienteId={cliente.id} cambios={cliente.obligaciones.length} />
    </div>
  );
}

function formatoTamano(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function ObligacionCard({
  obligacion,
  hoy,
  onCambiarEstado,
  onSubirSoporte,
  soloLectura,
}: {
  soloLectura: boolean;
  obligacion: Obligacion;
  hoy: Date;
  onCambiarEstado: (obligacionId: string, estado: "pendiente") => Promise<{ ok: boolean; error?: string }>;
  onSubirSoporte: (obligacionId: string, estado: "presentado" | "pagado", archivo: File) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [descargandoId, setDescargandoId] = useState<string | null>(null);
  const estadoParaSubir = useRef<"presentado" | "pagado" | null>(null);
  const inputArchivo = useRef<HTMLInputElement>(null);
  const Icono = iconoObligacion(obligacion.tipo);
  const estado = ESTADO_INFO[obligacion.estado];
  const dias = diasEntreFechas(hoy, obligacion.vencimiento);

  function pedirSoporte(nuevoEstado: "presentado" | "pagado") {
    estadoParaSubir.current = nuevoEstado;
    inputArchivo.current?.click();
  }

  async function archivoElegido(e: React.ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0] ?? null;
    e.target.value = "";
    const nuevoEstado = estadoParaSubir.current;
    estadoParaSubir.current = null;
    if (!archivo || !nuevoEstado) return;
    setError(null);
    setGuardando(true);
    const resultado = await onSubirSoporte(obligacion.id, nuevoEstado, archivo);
    setGuardando(false);
    if (!resultado.ok) setError(resultado.error ?? "No se pudo subir el soporte.");
  }

  async function deshacer() {
    setError(null);
    setGuardando(true);
    const resultado = await onCambiarEstado(obligacion.id, "pendiente");
    setGuardando(false);
    if (!resultado.ok) setError(resultado.error ?? "No se pudo deshacer el cambio.");
  }

  async function descargar(doc: Documento) {
    setDescargandoId(doc.id);
    try {
      const { url } = await api.urlDescargaDocumento(doc.id);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      setError("No se pudo abrir el documento. Intenta de nuevo.");
    } finally {
      setDescargandoId(null);
    }
  }

  return (
    <div className="flex items-start gap-3 rounded-xl border border-ink/10 bg-white/60 p-4">
      <input
        ref={inputArchivo}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/*"
        className="hidden"
        onChange={archivoElegido}
      />
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-magenta/10 text-magenta-deep">
        <Icono size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <h3 className="font-display text-[15px] font-semibold text-ink">{obligacion.tipo}</h3>
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border-[1.5px] ${estado.ring} bg-white/70 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wide ${estado.text}`}
          >
            {guardando ? (
              <Loader2 size={9} className="animate-spin text-ash" />
            ) : (
              <span className={`h-1.5 w-1.5 rounded-full ${estado.dot}`} />
            )}
            {estado.label}
          </span>
        </div>
        <p className="mt-0.5 font-mono text-xs font-medium text-magenta-deep">
          {formatoFechaCorta(obligacion.vencimiento)}
          {obligacion.estado === "pendiente" && <> · {etiquetaTiempo(dias)}</>}
        </p>
        <p className="mt-1.5 text-xs text-ash">{obligacion.obligacion}</p>

        {obligacion.documentos.length > 0 && (
          <div className="mt-2.5 flex flex-col gap-1">
            {obligacion.documentos.map((doc) => (
              <button
                key={doc.id}
                onClick={() => descargar(doc)}
                disabled={descargandoId === doc.id}
                className="flex items-center gap-1.5 self-start rounded-md bg-ink/5 px-2 py-1 text-xs text-ink/70 transition-colors hover:bg-ink/10 hover:text-ink disabled:opacity-60"
              >
                {descargandoId === doc.id ? (
                  <Loader2 size={11} className="shrink-0 animate-spin" />
                ) : (
                  <FileText size={11} className="shrink-0" />
                )}
                <span className="max-w-[220px] truncate">{doc.nombreArchivo}</span>
                {doc.tamanoBytes != null && <span className="shrink-0 text-ink/40">{formatoTamano(doc.tamanoBytes)}</span>}
                <Download size={11} className="shrink-0 text-ink/40" />
              </button>
            ))}
          </div>
        )}

        <div className={`mt-3 flex flex-wrap items-center gap-2 ${soloLectura ? "hidden" : ""}`}>
          {obligacion.estado === "pendiente" ? (
            <>
              <button
                onClick={() => pedirSoporte("presentado")}
                disabled={guardando}
                className="flex items-center gap-1.5 rounded-full border border-ink/15 bg-white/80 px-3 py-1 font-mono text-[10px] uppercase tracking-wide text-ink/70 transition-colors hover:border-magenta/40 hover:text-magenta-deep disabled:opacity-60"
              >
                <Paperclip size={11} /> Marcar presentado
              </button>
              <button
                onClick={() => pedirSoporte("pagado")}
                disabled={guardando}
                className="flex items-center gap-1.5 rounded-full border border-ink/15 bg-white/80 px-3 py-1 font-mono text-[10px] uppercase tracking-wide text-ink/70 transition-colors hover:border-magenta/40 hover:text-magenta-deep disabled:opacity-60"
              >
                <Paperclip size={11} /> Marcar pagado
              </button>
            </>
          ) : (
            <button
              onClick={deshacer}
              disabled={guardando}
              className="flex items-center gap-1.5 rounded-full border border-ink/10 bg-white/50 px-3 py-1 font-mono text-[10px] uppercase tracking-wide text-ash transition-colors hover:border-folio-red/40 hover:text-folio-red disabled:opacity-60"
            >
              <RotateCcw size={11} /> Deshacer, volver a pendiente
            </button>
          )}
        </div>

        {error && <p className="mt-1.5 text-xs text-folio-red">{error}</p>}
        {!soloLectura && <AccionesObligacion obligacion={obligacion} />}
      </div>
    </div>
  );
}

const MESES_LARGOS = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

function etiquetaMes(clave: string) {
  const [y, m] = clave.split("-").map(Number);
  return `${MESES_LARGOS[m - 1]} ${y}`;
}
