// Informe de control de tareas en Excel: qué pasó con cada una y cuándo.
import type { ApiTarea } from "./api";
import type { HojaExcel } from "./excel";
import { ESTADO_TAREA_LABEL, PRIORIDAD_INFO } from "./tareas";
import { formatoNombre } from "./texto";

const momento = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("es-CO", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

/** Días (con un decimal) entre la asignación y el cierre. */
const duracion = (t: ApiTarea) =>
  t.completadaEn ? Math.round(((Date.parse(t.completadaEn) - Date.parse(t.creadaEn)) / 86_400_000) * 10) / 10 : "";

export function informeDeTareas(tareas: ApiTarea[]): HojaExcel {
  const encabezado = [
    "Cliente", "Tarea", "Persona", "Asignada por", "Prioridad", "Fecha límite", "Estado", "Asignada", "Vista", "Recibida", "En proceso",
    "Finalizada", "Días para finalizar", "Retroalimentación", "Comentarios", "Archivos",
  ];
  const filas = tareas.map((t) => [
    t.clienteNombre,
    t.titulo,
    t.asignadoNombre ? formatoNombre(t.asignadoNombre) : "Sin asignar",
    t.creadoPorNombre ? formatoNombre(t.creadoPorNombre) : "",
    PRIORIDAD_INFO[t.prioridad].label,
    t.fechaLimite,
    ESTADO_TAREA_LABEL[t.estado],
    momento(t.creadaEn),
    momento(t.vistaEn),
    momento(t.recibidaEn),
    momento(t.iniciadaEn),
    momento(t.completadaEn),
    duracion(t),
    t.notaCierre,
    t.comentarios.map((c) => `${c.autor ? formatoNombre(c.autor) : "?"}: ${c.texto}`).join(" | "),
    t.archivos.map((a) => a.nombreArchivo).join(" | "),
  ]);
  return {
    nombre: "Tareas",
    filas: [encabezado, ...filas],
    negrillas: 1,
    anchos: [30, 36, 24, 20, 10, 13, 13, 17, 17, 17, 17, 17, 10, 50, 50, 30],
  };
}
