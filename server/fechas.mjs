// Fechas de las alertas, siempre en hora de Colombia.

export const MESES_REPETICION = { mensual: 1, bimestral: 2, cuatrimestral: 4, anual: 12 };

const partes = (ahora) =>
  Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(ahora)
      .map((p) => [p.type, p.value])
  );

/** "2026-11-30" */
export function hoyBogota(ahora = new Date()) {
  const p = partes(ahora);
  return `${p.year}-${p.month}-${p.day}`;
}

export const horaBogota = (ahora = new Date()) => Number(partes(ahora).hour);

export function fechaValida(texto) {
  if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const d = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === texto;
}

export function sumarDias(fecha, dias) {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** El mismo día, unos meses después; si ese mes es más corto, su último día. */
export function sumarMeses(fecha, meses) {
  const [a, m, d] = fecha.split("-").map(Number);
  const ultimo = new Date(Date.UTC(a, m - 1 + meses + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + meses, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

/** vencida · hoy · proxima (ya avisa) · programada (todavía no) · atendida */
export function estadoAlerta({ fecha, diasAntes, atendida }, hoy) {
  if (atendida) return "atendida";
  if (fecha < hoy) return "vencida";
  if (fecha === hoy) return "hoy";
  return sumarDias(fecha, -diasAntes) <= hoy ? "proxima" : "programada";
}

/** "30 nov 2026" */
export function fechaCorta(fecha) {
  const meses = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const [a, m, d] = fecha.split("-").map(Number);
  return `${d} ${meses[m - 1]} ${a}`;
}
