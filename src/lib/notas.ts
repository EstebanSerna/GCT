// Notas de cada cliente y sus alertas.
import { request } from "./api";
import { diasEntreFechas, formatoFechaCorta } from "./obligaciones";
import { formatoNombre } from "./texto";

export type Repeticion = "no" | "mensual" | "bimestral" | "cuatrimestral" | "anual";
export type EstadoAlerta = "vencida" | "hoy" | "proxima" | "programada" | "atendida";

export interface Alerta {
  fecha: string; // yyyy-mm-dd
  diasAntes: number;
  repite: Repeticion;
  estado: EstadoAlerta;
  avisarA: { id: string; nombre: string; correo: string }[];
  ultimoAviso: string | null;
}

export interface Nota {
  id: string;
  clienteId: string;
  clienteNombre: string;
  titulo: string;
  detalle: string;
  tema: string;
  destacada: boolean;
  archivada: boolean;
  alerta: Alerta | null;
  ultimaAtencion: { en: string; por: string | null; detalle: string; fecha: string } | null;
  creadaPor: string | null;
  creadaEn: string;
  actualizadaEn: string;
  puedeArchivar: boolean;
}

export interface DatosNota {
  titulo: string;
  detalle: string;
  tema: string;
  destacada: boolean;
  alerta: { fecha: string; diasAntes: number; repite: Repeticion; avisarA: number[] } | null;
}

export interface PersonaAviso {
  id: string;
  nombre: string;
  porDefecto: boolean;
}

export interface EventoNota {
  id: string;
  accion: string;
  detalle: string;
  persona: string | null;
  fechaAlerta: string;
  creadoEn: string;
}

export type AccionNota = "atender" | "reabrir" | "archivar" | "restaurar" | "enviar";

/** Nombres de personas y clientes escritos igual que en el resto de la plataforma. */
function conNombres(n: Nota): Nota {
  const persona = (t: string | null) => (t ? formatoNombre(t) : t);
  return {
    ...n,
    clienteNombre: formatoNombre(n.clienteNombre),
    creadaPor: persona(n.creadaPor),
    alerta: n.alerta && { ...n.alerta, avisarA: n.alerta.avisarA.map((p) => ({ ...p, nombre: formatoNombre(p.nombre) })) },
    ultimaAtencion: n.ultimaAtencion && { ...n.ultimaAtencion, por: persona(n.ultimaAtencion.por) },
  };
}

const unaNota = async (ruta: string, method: "POST" | "PATCH", cuerpo: unknown) => {
  const { nota } = await request<{ nota: Nota }>(ruta, { method, body: JSON.stringify(cuerpo) });
  return { nota: conNombres(nota) };
};

export const apiNotas = {
  async listar(archivadas = false) {
    const r = await request<{ notas: Nota[]; correoAutomatico: boolean }>(`/api/notas${archivadas ? "?archivadas=1" : ""}`);
    return { ...r, notas: r.notas.map(conNombres) };
  },
  personas: (clienteId: string) => request<{ personas: PersonaAviso[] }>(`/api/notas/clientes/${clienteId}/personas`),
  crear: (clienteId: string, datos: DatosNota) => unaNota(`/api/notas/clientes/${clienteId}`, "POST", datos),
  editar: (id: string, datos: DatosNota) => unaNota(`/api/notas/${id}`, "PATCH", datos),
  accion: (id: string, accion: AccionNota, extra: { comentario?: string; fecha?: string } = {}) =>
    unaNota(`/api/notas/${id}/accion`, "POST", { accion, ...extra }),
  historial: (id: string) => request<{ eventos: EventoNota[] }>(`/api/notas/${id}/historial`),
};

export const TEMAS: Record<string, string> = {
  general: "General",
  renta: "Renta",
  iva: "IVA",
  retencion: "Retención",
  ica: "ICA",
  exogena: "Exógena",
  nomina: "Nómina",
  otro: "Otro",
};

export const REPETICIONES: Record<Repeticion, string> = {
  no: "Una sola vez",
  mensual: "Cada mes",
  bimestral: "Cada 2 meses",
  cuatrimestral: "Cada 4 meses",
  anual: "Cada año",
};

export const ESTADO_ALERTA: Record<EstadoAlerta, { label: string; chip: string }> = {
  vencida: { label: "Vencida", chip: "border-folio-red/40 bg-folio-red/10 text-folio-red" },
  hoy: { label: "Es hoy", chip: "border-folio-amber/50 bg-folio-amber/15 text-folio-amber" },
  proxima: { label: "Próxima", chip: "border-folio-amber/40 bg-folio-amber/5 text-folio-amber" },
  programada: { label: "Programada", chip: "border-ink/15 bg-ink/5 text-ash" },
  atendida: { label: "Atendida", chip: "border-folio-green/40 bg-folio-green/10 text-folio-green" },
};

export const ACCION_EVENTO: Record<string, string> = {
  creada: "Creó la nota",
  editada: "Cambió",
  atendida: "Atendió la alerta",
  reabierta: "Reabrió la alerta",
  archivada: "Archivó la nota",
  restaurada: "Restauró la nota",
  correo: "Envió el aviso por correo",
};

/** La alerta ya pide atención: vencida, de hoy o dentro de sus días de aviso. */
export const porAtender = (n: Nota) =>
  !n.archivada && n.alerta !== null && (n.alerta.estado === "vencida" || n.alerta.estado === "hoy" || n.alerta.estado === "proxima");

const ORDEN: Record<EstadoAlerta, number> = { vencida: 0, hoy: 1, proxima: 2, programada: 3, atendida: 5 };

/** Primero lo urgente, luego lo que hay que tener presente y al final el resto. */
export function ordenarNotas(notas: Nota[]): Nota[] {
  const puesto = (n: Nota) => {
    const alerta = n.alerta ? ORDEN[n.alerta.estado] : 4;
    return alerta <= 2 ? alerta : n.destacada ? 2.5 : alerta;
  };
  return [...notas].sort(
    (a, b) => puesto(a) - puesto(b) || (a.alerta?.fecha ?? "").localeCompare(b.alerta?.fecha ?? "") || b.creadaEn.localeCompare(a.creadaEn)
  );
}

export function cuandoEs(fecha: string, hoy = new Date()): string {
  const dias = diasEntreFechas(hoy, fecha);
  if (dias === 0) return "hoy";
  if (dias === 1) return "mañana";
  if (dias === -1) return "ayer";
  return dias < 0 ? `hace ${-dias} días` : `en ${dias} días`;
}

/** Abre el correo de quien está usando la plataforma con el aviso ya escrito. */
export function enlaceCorreo(n: Nota): string {
  const para = n.alerta?.avisarA.map((p) => p.correo).join(",") ?? "";
  const asunto = `${n.clienteNombre}: ${n.titulo}`;
  const cuerpo = [
    `Cliente: ${n.clienteNombre}`,
    `Nota: ${n.titulo}`,
    n.alerta ? `Fecha de la alerta: ${formatoFechaCorta(n.alerta.fecha)}` : "",
    "",
    // Los enlaces de correo tienen un largo limitado.
    n.detalle.length > 1200 ? `${n.detalle.slice(0, 1200)}… (sigue en la plataforma)` : n.detalle,
  ]
    .filter((linea, i) => linea !== "" || i === 3)
    .join("\r\n");
  return `mailto:${para}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`;
}
