import type { ReactNode } from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Bell, BellOff, ChevronDown, Download, Info, Loader2, X } from "lucide-react";
import { useApp } from "../../context/AppContext";
import { ajustarConversacion, chatApi, etiquetaDia, mismoDia, nombreCorto } from "../../lib/chat";
import type { ApiConversacion, ApiMensajeChat, ApiPersonaChat } from "../../lib/chat";
import { formatoNombre } from "../../lib/texto";
import { Avatar, AvatarGrupo } from "./Avatar";
import { Burbuja } from "./Burbuja";
import type { MensajeLocal } from "./Burbuja";
import { Composer } from "./Composer";
import { CompartirCliente, CompartirTarea, InfoGrupo, NuevaTareaChat } from "./Modales";

let tempId = -1;
const claveOrden = (m: MensajeLocal) => (m.id < 0 ? Number.MAX_SAFE_INTEGER + Math.abs(m.id) : m.id);

function fusionar(actual: MensajeLocal[], nuevos: ApiMensajeChat[]): MensajeLocal[] {
  if (!nuevos.length) return actual;
  const porId = new Map(actual.map((m) => [m.id, m]));
  for (const n of nuevos) porId.set(n.id, n);
  return [...porId.values()].sort((a, b) => claveOrden(a) - claveOrden(b));
}

interface Props {
  conv: ApiConversacion;
  personas: ApiPersonaChat[];
  enLinea: number[];
  irA: number | null;
  alVolver: () => void;
  /** En la ventana pequeña siempre hay botón de volver. */
  compacto?: boolean;
  /** Botones extra a la derecha del encabezado (agrandar, cerrar…). */
  acciones?: ReactNode;
}

export function Hilo({ conv, personas, enLinea, irA, alVolver, compacto = false, acciones }: Props) {
  const { usuarioActual, impersonando } = useApp();
  const yoId = usuarioActual!.dbId!;
  const esGerencia = usuarioActual!.rol === "gerente" || usuarioActual!.rol === "super_admin";
  const puedeCrearTareas = esGerencia || usuarioActual!.rol === "lider_equipo";
  const mapaPersonas = useMemo(() => new Map(personas.map((p) => [p.id, p])), [personas]);
  const nombres = useMemo(() => personas.map((p) => formatoNombre(p.nombre)), [personas]);
  const miembros = useMemo(() => personas.filter((p) => conv.miembros.includes(p.id)), [personas, conv.miembros]);
  const otra = conv.tipo === "directa" ? mapaPersonas.get(conv.otraPersonaId ?? yoId) : undefined;

  const [mensajes, setMensajes] = useState<MensajeLocal[]>([]);
  const [cargando, setCargando] = useState(true);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [hayMas, setHayMas] = useState(false);
  const [alFinal, setAlFinal] = useState(true);
  const [lecturas, setLecturas] = useState<{ personaId: number; hasta: number }[]>([]);
  const [escribiendo, setEscribiendo] = useState<number[]>([]);
  const [respondiendo, setRespondiendo] = useState<ApiMensajeChat | null>(null);
  const [editando, setEditando] = useState<ApiMensajeChat | null>(null);
  const [resaltado, setResaltado] = useState<number | null>(null);
  const [objetivo, setObjetivo] = useState<number | null>(irA);
  const [modal, setModal] = useState<null | "tarea" | "cliente" | "nueva" | "info">(null);
  const [textoTarea, setTextoTarea] = useState("");
  const [imagen, setImagen] = useState<{ url: string; nombre: string } | null>(null);
  const [nuevos, setNuevos] = useState(0);
  const [subiendo, setSubiendo] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const contenedor = useRef<HTMLDivElement>(null);
  const version = useRef(0);
  const pegado = useRef(true);
  const alFinalRef = useRef(true);
  const enCurso = useRef(false);
  const leidoHasta = useRef(conv.ultimoLeido);
  const primerNoLeido = useRef(conv.ultimoLeido);
  const alturaPrevia = useRef<number | null>(null);
  const bajar = useRef(false);
  const reintentos = useRef(new Map<number, { texto: string; menciones: number[] }>());

  const aplicarRespuesta = useCallback((r: { mensajes: ApiMensajeChat[]; version: number; lecturas: { personaId: number; hasta: number }[]; escribiendo: number[] }, desdeCambios: boolean) => {
    version.current = Math.max(version.current, desdeCambios && r.mensajes.length >= 300 ? Math.max(...r.mensajes.map((m) => m.version)) : r.version);
    setLecturas(r.lecturas);
    setEscribiendo(r.escribiendo);
  }, []);

  // Carga inicial (o alrededor de un mensaje que se buscó).
  useEffect(() => {
    let vivo = true;
    chatApi
      .mensajes(conv.id, irA ? { alrededor: irA } : {})
      .then((r) => {
        if (!vivo) return;
        setMensajes(r.mensajes);
        setHayMas(r.hayMas);
        setAlFinal(r.alFinal);
        alFinalRef.current = r.alFinal;
        aplicarRespuesta(r, false);
        setCargando(false);
        if (!irA) bajar.current = true;
      })
      .catch(() => vivo && (setError("No se pudo cargar la conversación."), setCargando(false)));
    return () => {
      vivo = false;
    };
    // Cada conversación monta su propio hilo (ver la clave en la página).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const marcarLeido = useCallback(() => {
    if (impersonando || document.visibilityState !== "visible" || !pegado.current || !alFinalRef.current) return;
    const ultimo = [...mensajes].reverse().find((m) => m.id > 0);
    if (!ultimo || ultimo.id <= leidoHasta.current) return;
    leidoHasta.current = ultimo.id;
    ajustarConversacion(conv.id, { noLeidos: 0, menciones: 0, ultimoLeido: ultimo.id });
    chatApi.marcarLeido(conv.id, ultimo.id).catch(() => (leidoHasta.current = 0));
  }, [mensajes, conv.id, impersonando]);

  useEffect(() => {
    marcarLeido();
    const alVer = () => marcarLeido();
    document.addEventListener("visibilitychange", alVer);
    window.addEventListener("focus", alVer);
    return () => {
      document.removeEventListener("visibilitychange", alVer);
      window.removeEventListener("focus", alVer);
    };
  }, [marcarLeido]);

  // «Tiempo real»: cada pocos segundos se pide solo lo que cambió.
  useEffect(() => {
    const sondear = async () => {
      if (enCurso.current || document.visibilityState !== "visible" || !alFinalRef.current || cargando) return;
      enCurso.current = true;
      try {
        const r = await chatApi.mensajes(conv.id, { desde: version.current });
        aplicarRespuesta(r, true);
        if (r.mensajes.length) {
          setMensajes((actual) => {
            const conocidas = new Set(actual.map((m) => m.id));
            const llegaron = r.mensajes.filter((m) => !conocidas.has(m.id) && m.autorId !== yoId).length;
            if (llegaron) {
              if (pegado.current) bajar.current = true;
              else setNuevos((n) => n + llegaron);
            }
            return fusionar(actual, r.mensajes);
          });
        }
      } catch {
        /* sin conexión un momento: se reintenta en la siguiente vuelta */
      } finally {
        enCurso.current = false;
      }
    };
    const t = window.setInterval(sondear, 2500);
    return () => window.clearInterval(t);
  }, [conv.id, cargando, yoId, aplicarRespuesta]);

  // Posición del desplazamiento tras cada cambio de la lista.
  useLayoutEffect(() => {
    const el = contenedor.current;
    if (!el) return;
    if (alturaPrevia.current !== null) {
      el.scrollTop += el.scrollHeight - alturaPrevia.current;
      alturaPrevia.current = null;
    } else if (bajar.current) {
      bajar.current = false;
      const divisor = el.querySelector("[data-sin-leer]");
      if (divisor && conv.noLeidos > 0 && leidoHasta.current === primerNoLeido.current && !irA) {
        divisor.scrollIntoView({ block: "start" });
        pegado.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      } else {
        el.scrollTop = el.scrollHeight;
        pegado.current = true;
      }
    }
  }, [mensajes, conv.noLeidos, irA]);

  // Ir a un mensaje concreto (búsqueda o respuesta citada).
  useEffect(() => {
    if (objetivo === null || cargando) return;
    const el = contenedor.current?.querySelector(`[data-mensaje="${objetivo}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    setResaltado(objetivo);
    setObjetivo(null);
    pegado.current = false;
    const t = window.setTimeout(() => setResaltado(null), 2200);
    return () => window.clearTimeout(t);
  }, [objetivo, cargando, mensajes]);

  async function irAlMensaje(id: number) {
    if (contenedor.current?.querySelector(`[data-mensaje="${id}"]`)) return setObjetivo(id);
    try {
      const r = await chatApi.mensajes(conv.id, { alrededor: id });
      setMensajes(r.mensajes);
      setHayMas(r.hayMas);
      setAlFinal(r.alFinal);
      alFinalRef.current = r.alFinal;
      aplicarRespuesta(r, false);
      setObjetivo(id);
    } catch {
      setError("No se pudo abrir ese mensaje.");
    }
  }

  async function irAlFinal() {
    try {
      const r = await chatApi.mensajes(conv.id);
      setMensajes(r.mensajes);
      setHayMas(r.hayMas);
      setAlFinal(true);
      alFinalRef.current = true;
      aplicarRespuesta(r, false);
      bajar.current = true;
      setNuevos(0);
    } catch {
      setError("No se pudo cargar la conversación.");
    }
  }

  async function cargarAnteriores() {
    const primero = mensajes.find((m) => m.id > 0);
    if (!primero || cargandoMas || !hayMas) return;
    setCargandoMas(true);
    try {
      const r = await chatApi.mensajes(conv.id, { antes: primero.id });
      alturaPrevia.current = contenedor.current?.scrollHeight ?? null;
      setMensajes((actual) => fusionar(actual, r.mensajes));
      setHayMas(r.hayMas);
    } catch {
      /* se reintenta al volver a subir */
    } finally {
      setCargandoMas(false);
    }
  }

  function alDesplazar() {
    const el = contenedor.current;
    if (!el) return;
    pegado.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (pegado.current) {
      setNuevos(0);
      marcarLeido();
    }
    if (el.scrollTop < 120) void cargarAnteriores();
  }

  const absorber = (m: ApiMensajeChat) => {
    version.current = Math.max(version.current, m.version);
    setMensajes((actual) => fusionar(actual, [m]));
  };

  async function enviarTexto(texto: string, menciones: number[], respuesta: ApiMensajeChat | null = respondiendo) {
    const id = tempId--;
    const temporal: MensajeLocal = {
      id, conversacionId: conv.id, autorId: yoId, autorNombre: usuarioActual!.nombre, tipo: "texto", texto, eliminado: false, editado: false, menciones,
      respuestaA: respuesta ? { id: respuesta.id, autorId: respuesta.autorId, autorNombre: respuesta.autorNombre, texto: (respuesta.texto || respuesta.archivo?.nombre || "").slice(0, 160) } : null,
      archivo: null, tarea: null, cliente: null, reacciones: [], creadoEn: new Date().toISOString(), version: 0, local: "enviando",
    };
    reintentos.current.set(id, { texto, menciones });
    setRespondiendo(null);
    bajar.current = true;
    setMensajes((a) => fusionar(a, [temporal]));
    try {
      const { mensaje } = await chatApi.enviar(conv.id, { texto, menciones, respuestaA: respuesta?.id ?? null });
      reintentos.current.delete(id);
      version.current = Math.max(version.current, mensaje.version);
      setMensajes((a) => fusionar(a.filter((m) => m.id !== id), [mensaje]));
      bajar.current = true;
    } catch (e) {
      setMensajes((a) => a.map((m) => (m.id === id ? { ...m, local: "error" as const } : m)));
      setError(e instanceof Error ? e.message : "No se pudo enviar el mensaje.");
    }
  }

  function reintentar(m: MensajeLocal) {
    const datos = reintentos.current.get(m.id);
    if (!datos) return;
    reintentos.current.delete(m.id);
    setMensajes((a) => a.filter((x) => x.id !== m.id));
    const original = m.respuestaA ? (mensajes.find((x) => x.id === m.respuestaA!.id) ?? null) : null;
    void enviarTexto(datos.texto, datos.menciones, original);
  }

  async function enviarArchivos(archivos: File[], texto: string) {
    const respuesta = respondiendo;
    setRespondiendo(null);
    setError(null);
    setSubiendo((n) => n + archivos.length);
    for (const [i, archivo] of archivos.entries()) {
      try {
        const { mensaje } = await chatApi.enviarArchivo(conv.id, archivo, i === 0 ? texto : "", i === 0 ? (respuesta?.id ?? null) : null);
        absorber(mensaje);
        bajar.current = true;
      } catch (e) {
        setError(`${archivo.name}: ${e instanceof Error ? e.message : "no se pudo enviar."}`);
      } finally {
        setSubiendo((n) => n - 1);
      }
    }
  }

  async function guardarEdicion(texto: string) {
    if (!editando) return;
    try {
      absorber((await chatApi.editar(editando.id, texto)).mensaje);
      setEditando(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo editar el mensaje.");
    }
  }

  async function eliminar(m: ApiMensajeChat) {
    if (!window.confirm("¿Eliminar este mensaje para todos en la conversación?")) return;
    try {
      absorber((await chatApi.eliminar(m.id)).mensaje);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo eliminar el mensaje.");
    }
  }

  async function reaccionar(m: ApiMensajeChat, emoji: string) {
    try {
      absorber((await chatApi.reaccionar(m.id, emoji)).mensaje);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo reaccionar.");
    }
  }

  async function compartir(datos: { tareaId?: number; clienteId?: number }, texto?: string) {
    setModal(null);
    try {
      absorber((await chatApi.enviar(conv.id, { ...datos, texto })).mensaje);
      bajar.current = true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo compartir.");
    }
  }

  async function alternarSilencio() {
    try {
      const r = await chatApi.silenciar(conv.id, !conv.silenciada);
      ajustarConversacion(conv.id, { silenciada: r.silenciada });
    } catch {
      setError("No se pudo cambiar el aviso de esta conversación.");
    }
  }

  const titulo = conv.tipo === "directa" ? (otra ? formatoNombre(otra.nombre) + (otra.id === yoId ? " (tú)" : "") : "Chat") : (conv.nombre ?? "Grupo");
  const quienEscribe = escribiendo.map((id) => nombreCorto(mapaPersonas.get(id)?.nombre));
  const subtitulo = quienEscribe.length
    ? conv.tipo === "directa" ? "escribiendo…" : `${quienEscribe.slice(0, 2).join(" y ")} ${quienEscribe.length > 1 ? "están" : "está"} escribiendo…`
    : conv.tipo === "directa"
      ? otra && otra.id !== yoId && enLinea.includes(otra.id) ? "En línea" : otra?.id === yoId ? "Tus notas y recordatorios" : ""
      : `${conv.miembros.length} personas · ${miembros.filter((p) => enLinea.includes(p.id)).length} en línea`;

  const lista = mensajes;
  const hayPendienteDeLeer = lista.some((m) => m.id > primerNoLeido.current && m.autorId !== yoId && m.tipo !== "sistema");
  let divisorMostrado = false;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-ink/10 bg-white px-3 py-2.5">
        <button type="button" onClick={alVolver} className={`rounded-full p-2 text-ash hover:bg-paper ${compacto ? "" : "md:hidden"}`} aria-label="Volver a los chats"><ArrowLeft size={20} /></button>
        <button type="button" onClick={() => conv.tipo !== "directa" && setModal("info")} className="flex min-w-0 flex-1 items-center gap-3 text-left" disabled={conv.tipo === "directa"}>
          {conv.tipo === "directa" ? <Avatar persona={otra} tam={40} enLinea={!!otra && otra.id !== yoId && enLinea.includes(otra.id)} /> : <AvatarGrupo tam={40} general={conv.tipo === "general"} />}
          <span className="min-w-0">
            <span className="block truncate font-display text-[15px] font-semibold text-ink">{titulo}</span>
            <span className={`block truncate text-xs ${quienEscribe.length ? "text-magenta-deep" : "text-ash"}`}>{subtitulo}</span>
          </span>
        </button>
        {!impersonando && <button type="button" onClick={alternarSilencio} className="rounded-full p-2 text-ash hover:bg-paper" aria-label={conv.silenciada ? "Activar avisos" : "Silenciar"} title={conv.silenciada ? "Activar avisos de esta conversación" : "Silenciar esta conversación"}>
          {conv.silenciada ? <BellOff size={18} /> : <Bell size={18} />}
        </button>}
        {conv.tipo !== "directa" && <button type="button" onClick={() => setModal("info")} className="rounded-full p-2 text-ash hover:bg-paper" aria-label="Información del grupo" title="Quiénes están"><Info size={18} /></button>}
        {acciones}
      </header>

      <div className="relative min-h-0 flex-1">
        <div ref={contenedor} onScroll={alDesplazar} className="h-full overflow-y-auto bg-paper-dim/70 px-3 py-3 sm:px-5">
          {cargando ? (
            <div className="flex h-full items-center justify-center text-ash"><Loader2 className="animate-spin" /></div>
          ) : (
            <>
              {cargandoMas && <div className="flex justify-center py-2"><Loader2 size={16} className="animate-spin text-ash" /></div>}
              {!hayMas && lista.length > 0 && <p className="py-3 text-center text-[11px] text-ash">Aquí empieza la conversación</p>}
              {lista.length === 0 && (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-ash">
                  <span className="text-4xl">👋</span>
                  <p className="text-sm">Aún no hay mensajes. Escribe el primero.</p>
                </div>
              )}
              {lista.map((m, i) => {
                const anterior = lista[i - 1];
                const nuevoDia = !anterior || !mismoDia(anterior.creadoEn, m.creadoEn);
                const primero = nuevoDia || anterior.autorId !== m.autorId || anterior.tipo === "sistema" || new Date(m.creadoEn).getTime() - new Date(anterior.creadoEn).getTime() > 5 * 60_000;
                const mostrarDivisor = !divisorMostrado && hayPendienteDeLeer && m.id > primerNoLeido.current && m.autorId !== yoId && m.tipo !== "sistema";
                if (mostrarDivisor) divisorMostrado = true;
                const leidoPor = lecturas.filter((l) => l.personaId !== yoId && l.hasta >= m.id).length;
                return (
                  <div key={m.id}>
                    {nuevoDia && (
                      <div className="sticky top-0 z-10 my-3 flex justify-center">
                        <span className="rounded-full bg-white/90 px-3 py-1 text-[11px] font-medium text-ash shadow-sm backdrop-blur">{etiquetaDia(m.creadoEn)}</span>
                      </div>
                    )}
                    {mostrarDivisor && (
                      <div data-sin-leer className="my-3 flex items-center gap-3 text-[11px] font-semibold text-magenta-deep">
                        <span className="h-px flex-1 bg-magenta/30" /> Mensajes sin leer <span className="h-px flex-1 bg-magenta/30" />
                      </div>
                    )}
                    <Burbuja
                      m={m}
                      yoId={yoId}
                      esGerencia={esGerencia}
                      conv={conv}
                      personas={mapaPersonas}
                      nombres={nombres}
                      primero={primero}
                      leidoPor={leidoPor}
                      resaltado={resaltado === m.id}
                      puedeCrearTareas={puedeCrearTareas}
                      alResponder={setRespondiendo}
                      alReaccionar={reaccionar}
                      alEditar={(x) => { setRespondiendo(null); setEditando(x); }}
                      alEliminar={eliminar}
                      alCrearTarea={(x) => { setTextoTarea(x.texto || x.archivo?.nombre || ""); setModal("nueva"); }}
                      alIrA={irAlMensaje}
                      alAbrirImagen={(url, nombre) => setImagen({ url, nombre })}
                      alReintentar={reintentar}
                    />
                  </div>
                );
              })}
            </>
          )}
        </div>

        {(nuevos > 0 || !alFinal) && (
          <button
            type="button"
            onClick={() => (alFinal ? ((bajar.current = true), setMensajes((a) => [...a]), setNuevos(0)) : irAlFinal())}
            className="absolute bottom-3 right-4 flex items-center gap-1.5 rounded-full bg-white px-3 py-2 text-xs font-semibold text-magenta-deep shadow-lg ring-1 ring-ink/10 hover:bg-paper"
          >
            <ChevronDown size={14} /> {alFinal ? `${nuevos} mensaje${nuevos === 1 ? "" : "s"} nuevo${nuevos === 1 ? "" : "s"}` : "Ir a lo más reciente"}
          </button>
        )}
      </div>

      {(quienEscribe.length > 0 || subiendo > 0 || error) && (
        <div className="flex shrink-0 items-center justify-between gap-2 bg-paper-dim/70 px-4 pb-1 text-xs">
          <span className="text-ash">
            {subiendo > 0 ? <span className="flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Enviando {subiendo} archivo{subiendo === 1 ? "" : "s"}…</span> : quienEscribe.length > 0 && !error ? `${quienEscribe[0]}${quienEscribe.length > 1 ? " y otros" : ""} escribiendo…` : ""}
          </span>
          {error && (
            <button type="button" onClick={() => setError(null)} className="flex items-center gap-1 rounded-full bg-folio-red/10 px-2.5 py-1 text-folio-red">{error} <X size={12} /></button>
          )}
        </div>
      )}

      {impersonando ? (
        <div className="shrink-0 border-t border-ink/10 bg-paper px-4 py-3 text-center text-xs text-ash">
          Estás viendo este chat como {usuarioActual!.nombre.split(" ")[0]}: es solo de lectura.
        </div>
      ) : (
      <Composer
        key={conv.id}
        conversacionId={conv.id}
        esGrupo={conv.tipo !== "directa"}
        miembros={miembros}
        yoId={yoId}
        respondiendo={respondiendo}
        editando={editando}
        puedeCrearTareas={puedeCrearTareas}
        compacto={compacto}
        alCancelar={() => { setRespondiendo(null); setEditando(null); }}
        alEnviar={enviarTexto}
        alEnviarArchivos={enviarArchivos}
        alGuardarEdicion={guardarEdicion}
        alEscribir={() => void chatApi.escribiendo(conv.id).catch(() => undefined)}
        alCompartirTarea={() => setModal("tarea")}
        alCompartirCliente={() => setModal("cliente")}
        alNuevaTarea={() => { setTextoTarea(""); setModal("nueva"); }}
      />
      )}

      {modal === "tarea" && <CompartirTarea alCerrar={() => setModal(null)} alElegir={(id) => compartir({ tareaId: id })} />}
      {modal === "cliente" && <CompartirCliente alCerrar={() => setModal(null)} alElegir={(id) => compartir({ clienteId: id })} />}
      {modal === "nueva" && (
        <NuevaTareaChat
          textoInicial={textoTarea}
          asignadoInicial={conv.tipo === "directa" && otra && otra.id !== yoId ? otra.id : null}
          alCerrar={() => setModal(null)}
          alCrear={(tareaId, asignadoId) => {
            // En el chat privado con quien la recibe, el sistema ya dejó la tarjeta.
            const yaAvisada = conv.tipo === "directa" && conv.otraPersonaId === asignadoId && asignadoId !== yoId;
            if (yaAvisada) setModal(null);
            else void compartir({ tareaId }, "Tarea creada desde este chat.");
          }}
        />
      )}
      {modal === "info" && (
        <InfoGrupo
          conv={conv}
          personas={personas}
          enLinea={enLinea}
          puedeSumar={!impersonando && (esGerencia || conv.creadaPor === yoId)}
          alCerrar={() => setModal(null)}
          alSumar={async (ids) => {
            try {
              await chatApi.sumarAlGrupo(conv.id, ids);
              setModal(null);
              return null;
            } catch (e) {
              return e instanceof Error ? e.message : "No se pudo añadir.";
            }
          }}
        />
      )}
      {imagen && (
        <div className="fixed inset-0 z-[80] flex flex-col bg-black/90" onClick={() => setImagen(null)}>
          <div className="flex items-center justify-between px-4 py-3 text-white">
            <span className="truncate text-sm">{imagen.nombre}</span>
            <span className="flex gap-2">
              <a href={imagen.url} download={imagen.nombre} onClick={(e) => e.stopPropagation()} className="rounded-full p-2 hover:bg-white/10" aria-label="Descargar"><Download size={20} /></a>
              <button type="button" onClick={() => setImagen(null)} className="rounded-full p-2 hover:bg-white/10" aria-label="Cerrar"><X size={20} /></button>
            </span>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center p-4">
            <img src={imagen.url} alt={imagen.nombre} className="max-h-full max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
          </div>
        </div>
      )}
    </div>
  );
}
