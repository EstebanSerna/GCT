// Resumen del día para gerencia: las tareas y un vistazo a los horarios.
// Todo en hora de Colombia. El texto queda listo para enviar por WhatsApp.
import { getPool } from "./db.mjs";
import { fechaCorta, fechaValida, hoyBogota } from "./fechas.mjs";
import { resumenBitacora } from "./bitacora.mjs";

const MARCAN = ["contador", "auxiliar", "lider_equipo"];
// Un mensaje corto se lee; lo demás se consulta en la plataforma.
const MAX_LISTA = 6;
const CONECTORES = new Set(["de", "del", "la", "las", "los", "y", "en"]);
const SIGLAS = new Set(["SAS", "SA", "LTDA", "CIA", "PH", "EU"]);

export function formatoNombre(nombre) {
  return String(nombre ?? "")
    .trim()
    .split(/\s+/)
    .map((p, i) => {
      if (SIGLAS.has(p.replace(/\./g, "").toUpperCase())) return p.toUpperCase();
      const baja = p.toLowerCase();
      return i > 0 && CONECTORES.has(baja) ? baja : baja.replace(/^\p{L}/u, (l) => l.toUpperCase());
    })
    .join(" ");
}

const corto = (nombre) => formatoNombre(nombre).split(" ").slice(0, 2).join(" ");

export const horaTexto = (fecha) =>
  fecha.toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ");

function duracion(minutos) {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

export async function armarResumen(db, fecha) {
  const { rows: equipo } = await db.query(
    "SELECT id, nombre, rol FROM employees WHERE activo = true AND rol IS NOT NULL AND rol <> 'super_admin' ORDER BY nombre"
  );
  const { rows: tareas } = await db.query(
    `SELECT t.id, t.titulo, t.estado, t.asignado_a, to_char(t.fecha_limite, 'YYYY-MM-DD') AS limite, c.nombre AS cliente,
            (t.completada_en AT TIME ZONE 'America/Bogota')::date = $1::date AS finalizada_hoy,
            (t.created_at AT TIME ZONE 'America/Bogota')::date = $1::date AS nueva_hoy
     FROM tareas t JOIN clientes c ON c.id = t.cliente_id
     WHERE t.estado IN ('pendiente','recibida','en_progreso')
        OR (t.estado = 'completada' AND (t.completada_en AT TIME ZONE 'America/Bogota')::date = $1::date)
     ORDER BY t.fecha_limite ASC NULLS LAST, t.id`,
    [fecha]
  );
  const { rows: marcas } = await db.query(
    `SELECT employee_id, tipo, registrado_en, dentro_de_rango, ubicacion_imprecisa FROM attendance_records
     WHERE (registrado_en AT TIME ZONE 'America/Bogota')::date = $1::date ORDER BY registrado_en, id`,
    [fecha]
  );

  const finalizadas = tareas.filter((t) => t.estado === "completada" && t.finalizada_hoy);
  const abiertas = tareas.filter((t) => t.estado !== "completada");
  const vencidas = abiertas.filter((t) => t.limite && t.limite < fecha);
  const nombreDe = new Map(equipo.map((e) => [e.id, corto(e.nombre)]));

  const totales = {
    finalizadas: finalizadas.length,
    enProceso: abiertas.filter((t) => t.estado === "en_progreso").length,
    porEmpezar: abiertas.filter((t) => t.estado !== "en_progreso").length,
    paraHoy: abiertas.filter((t) => t.limite === fecha).length,
    vencidas: vencidas.length,
    nuevas: tareas.filter((t) => t.nueva_hoy).length,
  };
  const personas = equipo
    .map((e) => ({
      nombre: corto(e.nombre),
      finalizadas: finalizadas.filter((t) => t.asignado_a === e.id).length,
      abiertas: abiertas.filter((t) => t.asignado_a === e.id).length,
      vencidas: vencidas.filter((t) => t.asignado_a === e.id).length,
    }))
    .filter((p) => p.finalizadas || p.abiertas);

  const horarios = equipo
    .filter((e) => MARCAN.includes(e.rol))
    .map((e) => {
      const suyas = marcas.filter((m) => m.employee_id === e.id);
      const entrada = suyas.find((m) => m.tipo === "entrada")?.registrado_en ?? null;
      const salida = suyas.findLast((m) => m.tipo === "salida")?.registrado_en ?? null;
      const minutos = entrada && salida && salida > entrada ? Math.round((salida - entrada) / 60_000) : null;
      return {
        nombre: corto(e.nombre),
        entrada: entrada ? horaTexto(entrada) : null,
        salida: salida ? horaTexto(salida) : null,
        tiempo: minutos === null ? null : duracion(minutos),
        fueraDeRango: suyas.some((m) => !m.dentro_de_rango),
        ubicacionImprecisa: suyas.some((m) => m.ubicacion_imprecisa),
      };
    });

  // Horas de bitácora de cada persona (solo gerencia recibe este resumen).
  const horasBitacora = await resumenBitacora(db, fecha);
  const bitacora = equipo
    .filter((e) => MARCAN.includes(e.rol))
    .map((e) => {
      const b = horasBitacora.get(e.id);
      return { nombre: corto(e.nombre), registrado: b ? duracion(b.minutos) : null, pendientes: b?.pendientes ?? 0, sinTerminar: b?.sinTerminar ?? 0 };
    });

  const lista = (titulo, items) =>
    items.length
      ? [
          "",
          `*${titulo}*`,
          ...items.slice(0, MAX_LISTA).map(
            (t) => `• ${t.titulo} — ${formatoNombre(t.cliente)} (${nombreDe.get(t.asignado_a) ?? "sin asignar"})`
          ),
          ...(items.length > MAX_LISTA ? [`• y ${items.length - MAX_LISTA} más`] : []),
        ]
      : [];
  const conMarca = horarios.filter((h) => h.entrada || h.salida);
  const sinMarca = horarios.filter((h) => !h.entrada && !h.salida);

  const texto = [
    `*GCT · Resumen del ${fechaCorta(fecha)}*`,
    "",
    "*Tareas*",
    `✅ Finalizadas hoy: ${totales.finalizadas}`,
    `🔄 En proceso: ${totales.enProceso} · ⏳ Por empezar: ${totales.porEmpezar}`,
    `📅 Vencen hoy: ${totales.paraHoy} · 🔴 Vencidas: ${totales.vencidas}`,
    `🆕 Creadas hoy: ${totales.nuevas}`,
    ...(personas.length
      ? [
          "",
          "*Por persona*",
          ...personas.map(
            (p) =>
              `• ${p.nombre}: ${p.finalizadas} finalizada${p.finalizadas === 1 ? "" : "s"}, ${p.abiertas} abierta${p.abiertas === 1 ? "" : "s"}${
                p.vencidas ? ` (${p.vencidas} vencida${p.vencidas === 1 ? "" : "s"})` : ""
              }`
          ),
        ]
      : []),
    ...lista("Finalizadas hoy", finalizadas),
    ...lista("Vencidas", vencidas),
    "",
    "*Horarios*",
    ...(conMarca.length
      ? conMarca.map((h) => {
          const detalle =
            h.entrada && h.salida
              ? `${h.entrada} a ${h.salida}${h.tiempo ? ` (${h.tiempo})` : ""}`
              : h.entrada
                ? `entró ${h.entrada}, sin marcar salida`
                : `salió ${h.salida}, sin marcar entrada`;
          return `• ${h.nombre}: ${detalle}${h.fueraDeRango ? " ⚠️ fuera de la oficina" : h.ubicacionImprecisa ? " ⚠️ ubicación imprecisa" : ""}`;
        })
      : ["• Nadie ha marcado."]),
    ...(sinMarca.length ? [`Sin marcar: ${sinMarca.map((h) => h.nombre).join(", ")}`] : []),
    "",
    "*Bitácora*",
    ...(bitacora.length
      ? bitacora.map(
          (b) =>
            `• ${b.nombre}: ${b.registrado ? `${b.registrado} registrados` : "sin registrar"}${
              b.pendientes ? ` · ${b.pendientes} pendiente${b.pendientes === 1 ? "" : "s"}` : ""
            }${b.sinTerminar ? " ⚠️ dejó una actividad sin terminar" : ""}`
        )
      : ["• Sin equipo."]),
  ].join("\n");

  return { fecha, totales, personas, horarios, bitacora, texto };
}

/** GET /api/resumen-diario?fecha=yyyy-mm-dd — solo gerencia. */
export async function resumenDiarioHandler(req, res) {
  const fecha = req.query.fecha ?? hoyBogota();
  if (!fechaValida(fecha)) {
    res.status(400).json({ error: "Fecha inválida." });
    return;
  }
  res.json(await armarResumen(getPool(), fecha));
}
