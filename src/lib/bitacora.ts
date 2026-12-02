// Ayudas de la bitácora diaria: duraciones, destinos y el Excel con el mismo
// formato del cronograma de trabajo que usaba el equipo.
import type { ApiBloque } from "./api";
import type { HojaExcel } from "./excel";
import { formatoNombre } from "./texto";

/** 95 → "1 h 35 min"; 40 → "40 min". */
export function duracion(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

/** "2026-12-02" → "2/12/2026", como se veía en el cuadro del Excel. */
export function fechaDeCuadro(fecha: string): string {
  const [a, m, d] = fecha.split("-").map(Number);
  return `${d}/${m}/${a}`;
}

/** "2026-12-02" → "mié 2 dic". */
export function fechaLarga(fecha: string): string {
  const texto = new Date(`${fecha}T12:00:00`).toLocaleDateString("es-CO", { weekday: "short", day: "numeric", month: "short" });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** "2026-12" → "diciembre de 2026". */
export function nombreMes(mes: string): string {
  return new Date(`${mes}-15T12:00:00`).toLocaleDateString("es-CO", { month: "long", year: "numeric" });
}

export function hoyLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Lo mismo que el Excel de antes: Fecha, hora inicio, hora final, empresa, tareas realizadas y pendientes. */
export function hojaBitacora(bloques: ApiBloque[], titulo: string): HojaExcel {
  const vigentes = bloques.filter((b) => !b.anulada);
  return {
    nombre: "Cronograma diario",
    negrillas: 3,
    anchos: [12, 22, 10, 10, 34, 18, 60, 40],
    filas: [
      ["GERENCIA CONTABLE Y TRIBUTARIA GCT S.A.S"],
      [`CRONOGRAMA DE TRABAJO DIARIO · ${titulo}`],
      ["Fecha", "Colaborador", "Hora inicio", "Hora final", "Empresa", "Tipo de trabajo", "Tareas realizadas", "Pendientes"],
      ...vigentes.map((b) => [
        fechaDeCuadro(b.fecha),
        formatoNombre(b.empleadoNombre),
        b.horaInicio,
        b.horaFin ?? "en curso",
        b.destino,
        b.tipoNombre,
        b.descripcion,
        b.resultado === "pendiente" ? b.pendienteDetalle : "ok",
      ]),
    ],
  };
}
