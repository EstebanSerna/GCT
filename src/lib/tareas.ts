import type { ApiTarea, EstadoTarea, PrioridadTarea } from "./api";

export const ESTADO_TAREA_LABEL: Record<EstadoTarea, string> = {
  pendiente: "Sin recibir",
  recibida: "Recibida",
  en_progreso: "En proceso",
  completada: "Finalizada",
  cancelada: "Cancelada",
};

export const PRIORIDAD_INFO: Record<PrioridadTarea, { label: string; chip: string }> = {
  urgente: { label: "Urgente", chip: "border-folio-red/40 bg-folio-red/10 text-folio-red" },
  alta: { label: "Alta", chip: "border-folio-amber/40 bg-folio-amber/10 text-folio-amber" },
  normal: { label: "Normal", chip: "border-ink/15 bg-ink/5 text-ash" },
  baja: { label: "Baja", chip: "border-ink/10 bg-transparent text-ash" },
};

/** Tareas abiertas asignadas a una persona, las más urgentes primero. */
export function misPendientes(tareas: ApiTarea[], empleadoId: number | undefined): ApiTarea[] {
  if (empleadoId === undefined) return [];
  return tareas
    .filter((t) => t.asignadoA === String(empleadoId) && estaAbierta(t))
    .sort((a, b) => (a.fechaLimite || "9999").localeCompare(b.fechaLimite || "9999"));
}

/** La pantalla donde cada rol trabaja sus tareas. */
export function rutaMisTareas(rol: string): string {
  return rol === "contador" || rol === "auxiliar" ? "/contador" : "/tareas?persona=yo";
}

export const ARCHIVOS_ACEPTADOS = ".pdf,.jpg,.jpeg,.png,.webp,.xlsx,.xls,.csv,.txt,.xml,.doc,.docx,.ppt,.pptx,.zip";
export const MAX_BYTES_ARCHIVO = 15 * 1024 * 1024;

export function tamanoLegible(bytes: number | null): string {
  if (!bytes) return "";
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const MINIMO_RETROALIMENTACION = 5;

export function fechaHora(iso: string) {
  return new Date(iso).toLocaleString("es-CO", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

/** Los tres pasos que cumple quien ejecuta la tarea. */
export function pasosDe(t: ApiTarea) {
  const fin = t.estado === "completada";
  return [
    { titulo: "Recibida", hecho: fin || t.estado === "recibida" || t.estado === "en_progreso", cuando: t.recibidaEn },
    { titulo: "En proceso", hecho: fin || t.estado === "en_progreso", cuando: t.iniciadaEn },
    { titulo: "Finalizada", hecho: fin, cuando: t.completadaEn },
  ];
}

/** Fecha de hoy como yyyy-mm-dd en hora local (no UTC), para compararla con las fechas límite. */
export function hoyISO(): string {
  const d = new Date();
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mes}-${dia}`;
}

export function estaAbierta(t: ApiTarea): boolean {
  return t.estado === "pendiente" || t.estado === "recibida" || t.estado === "en_progreso";
}

export function estaVencida(t: ApiTarea, hoy: string): boolean {
  return estaAbierta(t) && t.fechaLimite !== "" && t.fechaLimite < hoy;
}
