// Piezas del chat interno que también usan otros módulos (por ejemplo, las
// tareas avisan en el chat a quien recibe una). No importa nada de tareas.mjs
// para no crear un ciclo de módulos.
import { esGerencia } from "./roles.mjs";

/**
 * La cuenta de administración de la plataforma (super admin) no recibe chats
 * ni se suma a grupos por iniciativa de nadie, salvo de la gerente. Sí lee el
 * chat general y puede escribirle a quien quiera.
 */
export const puedeContactar = (yo, objetivo) => {
  if (yo.id === objetivo.id) return true;
  if (objetivo.rol === "super_admin" && yo.rol !== "gerente") return false;
  // Un perfil reservado solo habla con la gerencia, y solo la gerencia habla con él.
  if (objetivo.reservada && !esGerencia(yo)) return false;
  if (yo.reservada && !esGerencia(objetivo)) return false;
  return true;
};

/** Una conversación directa es única por pareja: «menor-mayor». */
export const claveDirecta = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/** La conversación directa entre dos personas; se crea la primera vez. */
export async function conversacionDirecta(db, a, b) {
  const clave = claveDirecta(a, b);
  await db.query(
    "INSERT INTO chat_conversaciones (tipo, clave_directa, creada_por) VALUES ('directa', $1, $2) ON CONFLICT (clave_directa) DO NOTHING",
    [clave, a]
  );
  const { rows } = await db.query("SELECT id FROM chat_conversaciones WHERE clave_directa = $1", [clave]);
  const id = rows[0].id;
  await db.query(
    "INSERT INTO chat_miembros (conversacion_id, employee_id) VALUES ($1,$2), ($1,$3) ON CONFLICT DO NOTHING",
    [id, a, b]
  );
  return id;
}

/** Todo el equipo activo es parte de la conversación general. */
export async function asegurarGeneral(db, employeeId) {
  await db.query(
    `INSERT INTO chat_miembros (conversacion_id, employee_id, ultimo_leido)
     SELECT c.id, $1, COALESCE((SELECT MAX(m.id) FROM chat_mensajes m WHERE m.conversacion_id = c.id), 0)
     FROM chat_conversaciones c WHERE c.tipo = 'general'
     ON CONFLICT DO NOTHING`,
    [employeeId]
  );
}

/**
 * Guarda un mensaje y lo da por leído para quien lo escribe.
 * @returns {Promise<number>} el id del mensaje
 */
export async function publicarMensaje(db, { conversacionId, autorId, tipo = "texto", texto = "", respuestaA = null, menciones = [], archivo = null, tareaId = null, clienteId = null }) {
  const { rows } = await db.query(
    `INSERT INTO chat_mensajes (conversacion_id, autor_id, tipo, texto, respuesta_a, menciones, archivo_key, archivo_nombre, archivo_mime, archivo_bytes, tarea_id, cliente_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [
      conversacionId, autorId, tipo, texto, respuestaA, menciones,
      archivo?.key ?? null, archivo?.nombre ?? null, archivo?.mime ?? null, archivo?.bytes ?? null,
      tareaId, clienteId,
    ]
  );
  const id = rows[0].id;
  await db.query("UPDATE chat_conversaciones SET ultima_actividad = now() WHERE id = $1", [conversacionId]);
  if (autorId !== null) {
    await db.query("UPDATE chat_miembros SET ultimo_leido = GREATEST(ultimo_leido, $3) WHERE conversacion_id = $1 AND employee_id = $2", [conversacionId, autorId, id]);
  }
  return id;
}

/**
 * Deja una tarea a la vista en la conversación privada de dos personas.
 * Nunca interrumpe lo que se estaba haciendo: si algo falla, solo se anota.
 */
export async function avisarTareaEnChat(db, { tareaId, deId, paraId, texto }) {
  try {
    if (!deId || !paraId || deId === paraId) return;
    const { rows: gente } = await db.query("SELECT id, rol, reservada FROM employees WHERE id = ANY($1)", [[deId, paraId]]);
    const de = gente.find((g) => g.id === deId);
    const para = gente.find((g) => g.id === paraId);
    if (!de || !para || !puedeContactar(de, para)) return;
    const conversacionId = await conversacionDirecta(db, deId, paraId);
    await publicarMensaje(db, { conversacionId, autorId: deId, tipo: "tarea", texto, tareaId, menciones: [paraId] });
  } catch (err) {
    console.error("[chat] no se pudo avisar la tarea en el chat:", err?.message ?? err);
  }
}

/** Cuando una tarea cambia, sus tarjetas en el chat se vuelven a pedir y se ven al día. */
export async function actualizarTarjetasDeTarea(db, tareaId) {
  try {
    await db.query("UPDATE chat_mensajes SET version = nextval('chat_version_seq') WHERE tarea_id = $1 AND eliminado_en IS NULL", [tareaId]);
  } catch (err) {
    console.error("[chat] no se pudieron actualizar las tarjetas de la tarea:", err?.message ?? err);
  }
}
