// Semáforo de cada cliente según su próximo vencimiento.
import type { Cliente, Obligacion } from "../data/seed";
import { diasEntreFechas } from "./obligaciones";

/** "sin": no hay ningún vencimiento pendiente cargado, así que no se puede decir que esté al día. */
export type Riesgo = "sin" | "verde" | "amber" | "rojo";

export function proximaPendiente(c: Cliente): Obligacion | null {
  const pendientes = c.obligaciones.filter((o) => o.estado === "pendiente").sort((a, b) => a.vencimiento.localeCompare(b.vencimiento));
  return pendientes[0] ?? null;
}

export function riesgoDe(c: Cliente, hoy: Date): Riesgo {
  const proxima = proximaPendiente(c);
  if (!proxima) return "sin";
  const dias = diasEntreFechas(hoy, proxima.vencimiento);
  if (dias <= 3) return "rojo";
  if (dias <= 7) return "amber";
  return "verde";
}
