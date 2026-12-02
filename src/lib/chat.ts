// Chat interno del equipo: llamadas al servidor, estado compartido de las
// conversaciones (para que el contador del menú y la pantalla del chat estén
// siempre de acuerdo) y utilidades de presentación.
import { useSyncExternalStore } from "react";
import { request, requestBlob, requestFormData } from "./api";
import type { EstadoTarea, PrioridadTarea, Rol } from "./api";
import { formatoNombre } from "./texto";

export type TipoConversacion = "general" | "grupo" | "directa";
export type TipoMensaje = "texto" | "archivo" | "tarea" | "cliente" | "sistema";

export interface ApiPersonaChat {
  id: number;
  nombre: string;
  iniciales: string;
  rol: Rol;
  fotoBase64: string | null;
  /** Con esta persona no se inician chats ni grupos (solo la gerente puede). */
  reservada?: boolean;
}

export interface ApiConversacion {
  id: number;
  tipo: TipoConversacion;
  nombre: string | null;
  otraPersonaId: number | null;
  miembros: number[];
  creadaPor: number | null;
  noLeidos: number;
  menciones: number;
  silenciada: boolean;
  escribiendo: number[];
  ultimoLeido: number;
  ultimoMensaje: { id: number; autorId: number | null; autorNombre: string | null; tipo: TipoMensaje; texto: string; eliminado: boolean; creadoEn: string } | null;
  actividad: string;
}

export interface TarjetaTarea {
  id: number | null;
  titulo: string;
  clienteNombre: string;
  estado: EstadoTarea;
  prioridad: PrioridadTarea;
  fechaLimite: string;
  asignadoId: number | null;
  asignadoNombre: string | null;
  puedeAbrir: boolean;
}

export interface TarjetaCliente {
  id: number | null;
  nombre: string;
  nit: string;
  puedeAbrir: boolean;
}

export interface ApiMensajeChat {
  id: number;
  conversacionId: number;
  autorId: number | null;
  autorNombre: string | null;
  tipo: TipoMensaje;
  texto: string;
  eliminado: boolean;
  editado: boolean;
  menciones: number[];
  respuestaA: { id: number; autorId: number | null; autorNombre: string | null; texto: string } | null;
  archivo: { nombre: string; mime: string | null; bytes: number | null; esImagen: boolean } | null;
  tarea: TarjetaTarea | null;
  cliente: TarjetaCliente | null;
  reacciones: { emoji: string; personas: number[] }[];
  creadoEn: string;
  version: number;
}

export interface RespuestaMensajes {
  mensajes: ApiMensajeChat[];
  version: number;
  hayMas: boolean;
  alFinal: boolean;
  lecturas: { personaId: number; hasta: number }[];
  escribiendo: number[];
  enLinea: number[];
}

export interface ResultadoBusqueda {
  mensajeId: number;
  conversacionId: number;
  autorNombre: string | null;
  texto: string;
  creadoEn: string;
}

export interface EnvioMensaje {
  texto?: string;
  respuestaA?: number | null;
  menciones?: number[];
  tareaId?: number;
  clienteId?: number;
}

const cuerpo = (datos: unknown) => ({ method: "POST", body: JSON.stringify(datos) });

export const chatApi = {
  personas: () => request<{ personas: ApiPersonaChat[] }>("/api/chat/personas"),
  resumen: () => request<{ conversaciones: ApiConversacion[]; noLeidos: number; enLinea: number[]; ahora: string }>("/api/chat/resumen"),
  abrirDirecta: (personaId: number) => request<{ id: number }>("/api/chat/directa", cuerpo({ personaId })),
  crearGrupo: (nombre: string, miembros: number[]) => request<{ id: number }>("/api/chat/grupos", cuerpo({ nombre, miembros })),
  sumarAlGrupo: (id: number, ids: number[]) => request<{ ok: true }>(`/api/chat/conversaciones/${id}/miembros`, cuerpo({ ids })),
  mensajes: (id: number, filtro: { antes?: number; alrededor?: number; desde?: number } = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filtro)) if (v !== undefined) q.set(k, String(v));
    return request<RespuestaMensajes>(`/api/chat/conversaciones/${id}/mensajes${q.size ? `?${q}` : ""}`);
  },
  enviar: (id: number, datos: EnvioMensaje) => request<{ mensaje: ApiMensajeChat }>(`/api/chat/conversaciones/${id}/mensajes`, cuerpo(datos)),
  enviarArchivo: (id: number, archivo: File, texto: string, respuestaA: number | null) => {
    const f = new FormData();
    f.append("archivo", archivo);
    if (texto) f.append("texto", texto);
    if (respuestaA) f.append("respuestaA", String(respuestaA));
    return requestFormData<{ mensaje: ApiMensajeChat }>(`/api/chat/conversaciones/${id}/archivo`, f);
  },
  editar: (mensajeId: number, texto: string) => request<{ mensaje: ApiMensajeChat }>(`/api/chat/mensajes/${mensajeId}`, { method: "PATCH", body: JSON.stringify({ texto }) }),
  eliminar: (mensajeId: number) => request<{ mensaje: ApiMensajeChat }>(`/api/chat/mensajes/${mensajeId}/eliminar`, { method: "POST" }),
  reaccionar: (mensajeId: number, emoji: string) => request<{ mensaje: ApiMensajeChat }>(`/api/chat/mensajes/${mensajeId}/reaccion`, cuerpo({ emoji })),
  marcarLeido: (id: number, hasta: number) => request<{ ok: true }>(`/api/chat/conversaciones/${id}/leido`, cuerpo({ hasta })),
  escribiendo: (id: number) => request<{ ok: true }>(`/api/chat/conversaciones/${id}/escribiendo`, { method: "POST" }),
  silenciar: (id: number, silenciada: boolean) => request<{ silenciada: boolean }>(`/api/chat/conversaciones/${id}/silenciar`, cuerpo({ silenciada })),
  urlArchivo: (mensajeId: number) => request<{ url: string }>(`/api/chat/mensajes/${mensajeId}/archivo`),
  imagen: (mensajeId: number) => requestBlob(`/api/chat/mensajes/${mensajeId}/archivo?modo=imagen`),
  buscar: (q: string) => request<{ resultados: ResultadoBusqueda[] }>(`/api/chat/buscar?q=${encodeURIComponent(q)}`),
};

// ---------------------------------------------------------------------------
// Estado compartido y consulta periódica
// ---------------------------------------------------------------------------

export interface EstadoChat {
  listo: boolean;
  conversaciones: ApiConversacion[];
  noLeidos: number;
  enLinea: number[];
  personas: ApiPersonaChat[];
}

let estado: EstadoChat = { listo: false, conversaciones: [], noLeidos: 0, enLinea: [], personas: [] };
const oyentes = new Set<() => void>();
let usuarios = 0;
let temporizador: number | undefined;
let pantallaAbierta = false;
let conversacionActiva: number | null = null;
let primeraCarga = true;
let personasAl = 0;
let soloLectura = false;
let cuentaDelEstado: string | null | undefined;

const emitir = () => oyentes.forEach((o) => o());
const poner = (cambios: Partial<EstadoChat>) => {
  estado = { ...estado, ...cambios };
  emitir();
};

const CLAVE_SONIDO = "gct_chat_sonido";
export function sonidoActivo(): boolean {
  try {
    return localStorage.getItem(CLAVE_SONIDO) !== "no";
  } catch {
    return true;
  }
}
export function guardarSonido(activo: boolean) {
  try {
    localStorage.setItem(CLAVE_SONIDO, activo ? "si" : "no");
  } catch {
    /* sin almacenamiento */
  }
  emitir();
}

let audio: AudioContext | null = null;
function tono() {
  if (!sonidoActivo()) return;
  try {
    audio ??= new AudioContext();
    const ahora = audio.currentTime;
    for (const [i, frecuencia] of [880, 1175].entries()) {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = "sine";
      o.frequency.value = frecuencia;
      g.gain.setValueAtTime(0.0001, ahora + i * 0.11);
      g.gain.exponentialRampToValueAtTime(0.08, ahora + i * 0.11 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ahora + i * 0.11 + 0.2);
      o.connect(g).connect(audio.destination);
      o.start(ahora + i * 0.11);
      o.stop(ahora + i * 0.11 + 0.22);
    }
  } catch {
    /* el navegador aún no permite sonido: se activa con el primer clic */
  }
}

/** Sonido y aviso del sistema cuando llega algo nuevo que no se está viendo. */
function avisarNovedades(antes: ApiConversacion[], ahora: ApiConversacion[]) {
  if (primeraCarga || soloLectura) return;
  const previo = new Map(antes.map((c) => [c.id, c.noLeidos]));
  const nuevas = ahora.filter((c) => !c.silenciada && c.noLeidos > (previo.get(c.id) ?? 0) && c.ultimoMensaje);
  const visibles = document.visibilityState === "visible";
  const algunaSinVer = nuevas.filter((c) => !(visibles && pantallaAbierta && c.id === conversacionActiva));
  if (!algunaSinVer.length) return;
  tono();
  // La burbuja flotante muestra un aviso con lo que llegó.
  for (const c of algunaSinVer.slice(0, 3)) {
    const u = c.ultimoMensaje!;
    window.dispatchEvent(new CustomEvent<AvisoChat>("gct-chat-nuevo", { detail: { conversacionId: c.id, autorId: u.autorId, titulo: c.tipo === "directa" ? nombreCorto(u.autorNombre) : (c.nombre ?? "Chat"), quien: c.tipo === "directa" ? "" : nombreCorto(u.autorNombre), texto: u.texto } }));
  }
  if (visibles || typeof Notification === "undefined" || Notification.permission !== "granted") return;
  for (const c of algunaSinVer.slice(0, 3)) {
    const u = c.ultimoMensaje!;
    const quien = u.autorNombre ? formatoNombre(u.autorNombre) : "Chat GCT";
    try {
      const n = new Notification(c.tipo === "directa" ? quien : `${c.nombre ?? "Chat"} · ${quien}`, { body: u.texto, tag: `chat-${c.id}`, icon: "/icon-192.png" });
      n.onclick = () => {
        window.focus();
        window.dispatchEvent(new CustomEvent("gct-abrir-chat", { detail: c.id }));
        n.close();
      };
    } catch {
      /* algunos celulares no permiten este tipo de aviso */
    }
  }
}

export interface AvisoChat {
  conversacionId: number;
  autorId: number | null;
  titulo: string;
  quien: string;
  texto: string;
}

/** Al entrar «como» otra persona (o volver) la cuenta cambia: no se mezclan las conversaciones. */
function revisarCuenta() {
  let token: string | null = null;
  try {
    token = localStorage.getItem("gct_token");
  } catch {
    /* sin almacenamiento */
  }
  if (cuentaDelEstado !== undefined && token !== cuentaDelEstado) {
    primeraCarga = true;
    personasAl = 0;
    estado = { listo: false, conversaciones: [], noLeidos: 0, enLinea: [], personas: [] };
    emitir();
  }
  cuentaDelEstado = token;
}

/** Modo auditoría: sin sonidos ni avisos de lo que le llega a otra persona. */
export function chatSoloLectura(valor: boolean) {
  soloLectura = valor;
}

export async function refrescarChat() {
  revisarCuenta();
  try {
    const r = await chatApi.resumen();
    avisarNovedades(estado.conversaciones, r.conversaciones);
    primeraCarga = false;
    poner({ listo: true, conversaciones: r.conversaciones, noLeidos: r.noLeidos, enLinea: r.enLinea });
    // Las fotos casi no cambian: se traen al empezar y cada diez minutos.
    if (Date.now() - personasAl > 10 * 60_000) {
      personasAl = Date.now();
      chatApi.personas().then((p) => poner({ personas: p.personas })).catch(() => (personasAl = 0));
    }
  } catch {
    /* sin conexión por un momento: se reintenta solo */
  }
}

function programar() {
  window.clearTimeout(temporizador);
  const visible = document.visibilityState === "visible";
  const espera = !visible ? 30_000 : pantallaAbierta ? 3_000 : 6_000;
  temporizador = window.setTimeout(async () => {
    if (usuarios > 0) {
      await refrescarChat();
      programar();
    }
  }, espera);
}

const alVolver = () => {
  if (document.visibilityState === "visible" && usuarios > 0) {
    void refrescarChat();
    programar();
  }
};

let encendido = false;

function encender() {
  encendido = true;
  primeraCarga = true;
  personasAl = 0;
  void refrescarChat();
  programar();
  document.addEventListener("visibilitychange", alVolver);
}

function apagar() {
  encendido = false;
  window.clearTimeout(temporizador);
  document.removeEventListener("visibilitychange", alVolver);
  estado = { listo: false, conversaciones: [], noLeidos: 0, enLinea: [], personas: [] };
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente);
  usuarios++;
  if (!encendido) encender();
  return () => {
    oyentes.delete(oyente);
    usuarios--;
    // Cambiar de pantalla vuelve a montar el menú: se espera un momento antes
    // de apagar para no perder el estado ni volver a avisar lo ya visto.
    if (usuarios === 0) window.setTimeout(() => usuarios === 0 && encendido && apagar(), 3000);
  };
}

const VACIO: EstadoChat = { listo: false, conversaciones: [], noLeidos: 0, enLinea: [], personas: [] };
const sinSuscribir = () => () => undefined;

/** Estado del chat; mientras haya alguien mirándolo, se mantiene al día. Con activo=false no consulta nada. */
export function useChat(activo = true): EstadoChat {
  return useSyncExternalStore(activo ? suscribir : sinSuscribir, () => (activo ? estado : VACIO), () => VACIO);
}

/** La pantalla del chat avisa que está abierta (consulta más seguido) y qué conversación se mira. */
export function chatAbierto(abierto: boolean, conversacionId: number | null) {
  pantallaAbierta = abierto;
  conversacionActiva = conversacionId;
  if (usuarios > 0) programar();
}

/** Cambios inmediatos en el estado compartido (sin esperar a la siguiente consulta). */
export function ajustarConversacion(id: number, cambios: Partial<ApiConversacion>) {
  const conversaciones = estado.conversaciones.map((c) => (c.id === id ? { ...c, ...cambios } : c));
  poner({ conversaciones, noLeidos: conversaciones.filter((c) => !c.silenciada).reduce((s, c) => s + c.noLeidos, 0) });
}

// ---------------------------------------------------------------------------
// Presentación
// ---------------------------------------------------------------------------

export function tituloDe(c: ApiConversacion, personas: Map<number, ApiPersonaChat>, yoId: number): string {
  if (c.tipo === "directa") {
    const otra = personas.get(c.otraPersonaId ?? yoId);
    return otra ? `${formatoNombre(otra.nombre)}${otra.id === yoId ? " (tú)" : ""}` : "Chat";
  }
  return c.nombre ?? "Grupo";
}

export const nombreCorto = (nombre: string | null | undefined) => (nombre ? formatoNombre(nombre).split(" ")[0] : "Alguien");

const COLORES_AUTOR = ["#A80D53", "#2F7A54", "#1F6FB2", "#C8821A", "#7A4FB5", "#B8402F", "#0F8B8D", "#5B6B2F"];
export const colorDeAutor = (id: number | null) => COLORES_AUTOR[(id ?? 0) % COLORES_AUTOR.length];

export function horaCorta(iso: string) {
  return new Date(iso).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" });
}

const inicioDelDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** «Hoy», «Ayer», «martes» o «3 de dic.» para separar los días del hilo. */
export function etiquetaDia(iso: string) {
  const d = new Date(iso);
  const dias = Math.round((inicioDelDia(new Date()) - inicioDelDia(d)) / 86_400_000);
  if (dias === 0) return "Hoy";
  if (dias === 1) return "Ayer";
  if (dias < 7) return d.toLocaleDateString("es-CO", { weekday: "long" }).replace(/^./, (c) => c.toUpperCase());
  return d.toLocaleDateString("es-CO", { day: "numeric", month: "long", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export const mismoDia = (a: string, b: string) => inicioDelDia(new Date(a)) === inicioDelDia(new Date(b));

/** Hora en la lista de conversaciones: la hora si es de hoy, si no el día. */
export function etiquetaLista(iso: string) {
  const d = new Date(iso);
  const dias = Math.round((inicioDelDia(new Date()) - inicioDelDia(d)) / 86_400_000);
  if (dias === 0) return horaCorta(iso);
  if (dias === 1) return "Ayer";
  if (dias < 7) return d.toLocaleDateString("es-CO", { weekday: "short" }).replace(/^./, (c) => c.toUpperCase()).replace(".", "");
  return d.toLocaleDateString("es-CO", { day: "numeric", month: "short" });
}

export type Trozo = { tipo: "texto"; texto: string } | { tipo: "enlace"; texto: string; href: string } | { tipo: "mencion"; texto: string };

const escaparRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Parte un mensaje en texto, enlaces y menciones (@Nombre, @todos). */
export function trocear(texto: string, nombres: string[]): Trozo[] {
  const menciones = [...nombres].sort((a, b) => b.length - a.length).map((n) => `@${escaparRe(n)}`);
  const patron = new RegExp(`(https?:\\/\\/[^\\s<>"']+[^\\s<>"'.,;:!?)\\]])|(${[...menciones, "@todos"].join("|")})`, "giu");
  const trozos: Trozo[] = [];
  let desde = 0;
  for (const m of texto.matchAll(patron)) {
    const i = m.index ?? 0;
    if (i > desde) trozos.push({ tipo: "texto", texto: texto.slice(desde, i) });
    trozos.push(m[1] ? { tipo: "enlace", texto: m[1], href: m[1] } : { tipo: "mencion", texto: m[0] });
    desde = i + m[0].length;
  }
  if (desde < texto.length) trozos.push({ tipo: "texto", texto: texto.slice(desde) });
  return trozos;
}

export function tamanoArchivo(bytes: number | null) {
  if (!bytes) return "";
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
