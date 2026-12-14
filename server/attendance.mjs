import { getPool } from "./db.mjs";
import { notificarAsistencia } from "./whatsapp.mjs";
import { horaTexto as horaDeColombia } from "./resumen.mjs";

const EARTH_RADIUS_M = 6371000;
// Con una precisión peor que esto (100 km) la ubicación no sirve para saber si estaba en la oficina.
export const PRECISION_MAXIMA_M = 100_000;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

/** Great-circle distance between two lat/lng points, in meters. */
export function distanceMeters(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

function getOfficeConfig() {
  const lat = Number(process.env.OFFICE_LAT);
  const lng = Number(process.env.OFFICE_LNG);
  const radius = Number(process.env.OFFICE_RADIUS_METERS) || 150;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng, radius };
}

function isValidCoord(value) {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 180;
}

// La gerencia y el super admin no marcan entrada/salida — solo el equipo
// operativo (contadores y auxiliares).
const ROLES_QUE_MARCAN = ["contador", "auxiliar", "lider_equipo"];

/** POST /api/attendance/:tipo  (tipo = "entrada" | "salida") */
export function createMarkHandler(tipo) {
  return async function markHandler(req, res) {
    if (!ROLES_QUE_MARCAN.includes(req.employee.rol)) {
      res.status(403).json({ error: "Tu rol no requiere marcar entrada/salida." });
      return;
    }

    const office = getOfficeConfig();
    if (!office) {
      res.status(500).json({
        error: "La ubicación de la oficina no está configurada en el servidor (OFFICE_LAT / OFFICE_LNG).",
      });
      return;
    }

    const { lat, lng, precision } = req.body ?? {};
    if (!isValidCoord(lat) || !isValidCoord(lng)) {
      res.status(400).json({ error: "No se recibió una ubicación GPS válida." });
      return;
    }

    const distancia = distanceMeters(lat, lng, office.lat, office.lng);
    const imprecisa = typeof precision === "number" && Number.isFinite(precision) && precision > PRECISION_MAXIMA_M;
    // Una ubicación imprecisa no se cuenta como «fuera de la oficina»: simplemente no se pudo verificar.
    const dentroDeRango = imprecisa || distancia <= office.radius;

    const db = getPool();
    // La distancia/rango se guarda siempre (la gerente la necesita en su
    // informe), pero no se le devuelve al propio empleado — no queremos que
    // sienta que lo estamos vigilando, solo confirmamos que quedó marcado.
    const { rows } = await db.query(
      `INSERT INTO attendance_records (employee_id, tipo, lat, lng, precision_metros, distancia_oficina_metros, dentro_de_rango, ubicacion_imprecisa)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, tipo, registrado_en`,
      [req.employee.id, tipo, lat, lng, precision ?? null, distancia, dentroDeRango, imprecisa]
    );

    // Al salir, recordarle si dejó una actividad de la bitácora corriendo.
    let actividadAbierta = null;
    if (tipo === "salida") {
      const { rows: abiertas } = await db.query(
        `SELECT to_char(inicio_en AT TIME ZONE 'America/Bogota', 'HH24:MI') AS hora_inicio,
                to_char(fecha, 'YYYY-MM-DD') AS fecha
         FROM bitacora WHERE employee_id = $1 AND fin_en IS NULL AND anulada_en IS NULL
         ORDER BY inicio_en LIMIT 1`,
        [req.employee.id]
      );
      if (abiertas[0]) actividadAbierta = { horaInicio: abiertas[0].hora_inicio, fecha: abiertas[0].fecha };
    }

    res.json({ record: rows[0], actividadAbierta });

    // Se envía después de responder al empleado — un problema notificando
    // a la gerente nunca debe demorar ni bloquear el registro de la marca.
    void notificarAsistencia({
      nombreEmpleado: req.employee.nombre,
      tipo,
      horaTexto: horaDeColombia(new Date(rows[0].registrado_en)),
      dentroDeRango,
      ubicacionImprecisa: imprecisa,
    });
  };
}

/** GET /api/attendance/today — the current employee's records for today.
 * No incluye distancia/rango — eso es solo para el informe de gerencia. */
export async function getTodayHandler(req, res) {
  const db = getPool();
  const { rows } = await db.query(
    `SELECT id, tipo, registrado_en
     FROM attendance_records
     WHERE employee_id = $1
       AND (registrado_en AT TIME ZONE 'America/Bogota')::date = (now() AT TIME ZONE 'America/Bogota')::date
     ORDER BY registrado_en ASC`,
    [req.employee.id]
  );
  res.json({ records: rows });
}

/** GET /api/attendance — admin: recent records across all employees. */
export async function getAllHandler(req, res) {
  const limit = Math.min(Number(req.query.limit) || 200, 500);
  const db = getPool();
  const { rows } = await db.query(
    `SELECT a.id, a.tipo, a.registrado_en, a.dentro_de_rango, a.ubicacion_imprecisa, a.distancia_oficina_metros,
            e.id AS employee_id, e.nombre, e.iniciales, e.rol
     FROM attendance_records a
     JOIN employees e ON e.id = a.employee_id
     ORDER BY a.registrado_en DESC
     LIMIT $1`,
    [limit]
  );
  res.json({ records: rows });
}
