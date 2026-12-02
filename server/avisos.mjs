// Correos de las alertas de clientes. Una vez al día, desde las 7 a. m. de
// Colombia, cada persona recibe un solo resumen con lo que tiene por atender.
// Mientras una alerta no se atienda, sigue saliendo.
// El correo lleva el cliente, el título y la fecha; el texto de la nota se
// queda en la plataforma.
import { getPool } from "./db.mjs";
import { correoConfigurado, enviarCorreo } from "./correo.mjs";
import { estadoAlerta, fechaCorta, horaBogota, hoyBogota } from "./fechas.mjs";
import { puedeAcceder } from "./contabilidad/acceso.mjs";

const HORA_DE_ENVIO = 7;
const HORA_LIMITE = 20;
const MAX_INTENTOS = 3;
const CADA_MINUTOS = 15;

const GRUPOS = [
  ["vencida", "Vencidas sin atender"],
  ["hoy", "Para hoy"],
  ["proxima", "Próximas"],
];

const SELECT_ALERTAS = `
  SELECT n.id, n.titulo, n.avisar_a, n.alerta_dias_antes, n.alerta_atendida_en,
         to_char(n.alerta_fecha, 'YYYY-MM-DD') AS alerta_fecha_txt,
         c.nombre AS cliente_nombre, c.responsable_id, c.revisor_id,
         er.coordinador_id AS responsable_coordinador_id, er.reservada AS responsable_reservada,
         ev.coordinador_id AS revisor_coordinador_id, ev.reservada AS revisor_reservada
  FROM cliente_notas n
  JOIN clientes c ON c.id = n.cliente_id
  LEFT JOIN employees er ON er.id = c.responsable_id
  LEFT JOIN employees ev ON ev.id = c.revisor_id`;

const escapar = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const enlace = () => `${process.env.URL_PLATAFORMA || "https://www.gct.com.co"}/alertas`;

async function equipoActivo(db) {
  const { rows } = await db.query("SELECT id, nombre, email, rol FROM employees WHERE activo = true AND rol IS NOT NULL ORDER BY id");
  return rows;
}

/**
 * A quién le llega una alerta: las personas escogidas que sigan activas y con
 * acceso al cliente. Si no queda ninguna, a la gerencia, para que no se pierda.
 */
export function destinatarios(alerta, equipo) {
  const escogidas = equipo.filter((e) => (alerta.avisar_a ?? []).includes(e.id) && puedeAcceder(e, alerta));
  return escogidas.length ? escogidas : equipo.filter((e) => e.rol === "gerente");
}

export function armarCorreo(persona, alertas, hoy) {
  const conEstado = alertas
    .map((a) => ({ ...a, estado: estadoAlerta({ fecha: a.alerta_fecha_txt, diasAntes: a.alerta_dias_antes, atendida: false }, hoy) }))
    .sort((a, b) => a.alerta_fecha_txt.localeCompare(b.alerta_fecha_txt));
  const vencidas = conEstado.filter((a) => a.estado === "vencida").length;
  const cuantas = `${conEstado.length} alerta${conEstado.length === 1 ? "" : "s"} de clientes`;
  const asunto = `GCT · ${cuantas} por atender${vencidas ? ` (${vencidas} vencida${vencidas === 1 ? "" : "s"})` : ""}`;
  const saludo = `Hola, ${String(persona.nombre).trim().split(/\s+/)[0]}:`;
  const grupos = GRUPOS.map(([estado, titulo]) => [titulo, conEstado.filter((a) => a.estado === estado)]).filter(([, lista]) => lista.length);
  // Las que se envían a mano antes de su aviso.
  const programadas = conEstado.filter((a) => a.estado === "programada");
  if (programadas.length) grupos.push(["Programadas", programadas]);

  const texto = [
    saludo,
    "",
    `Tienes ${cuantas} por atender.`,
    ...grupos.flatMap(([titulo, lista]) => ["", `${titulo}:`, ...lista.map((a) => `- ${a.cliente_nombre}: ${a.titulo} (${fechaCorta(a.alerta_fecha_txt)})`)]),
    "",
    `Revísalas y márcalas como atendidas en: ${enlace()}`,
  ].join("\n");

  const html = [
    `<div style="font-family:Arial,Helvetica,sans-serif;color:#1F1D1E;max-width:560px">`,
    `<p>${escapar(saludo)}</p><p>Tienes <strong>${cuantas}</strong> por atender.</p>`,
    ...grupos.map(
      ([titulo, lista]) =>
        `<h3 style="margin:20px 0 6px;font-size:15px;color:${titulo.startsWith("Vencidas") ? "#B8402F" : "#A80D53"}">${titulo}</h3><ul style="padding-left:18px;margin:0">${lista
          .map(
            (a) =>
              `<li style="margin-bottom:6px"><strong>${escapar(a.cliente_nombre)}</strong><br>${escapar(a.titulo)} · ${fechaCorta(a.alerta_fecha_txt)}</li>`
          )
          .join("")}</ul>`
    ),
    `<p style="margin-top:24px"><a href="${escapar(enlace())}" style="background:#E5136F;color:#fff;padding:10px 18px;border-radius:20px;text-decoration:none">Abrir las alertas</a></p>`,
    `<p style="font-size:12px;color:#726D68">Correo automático de la plataforma de Gerencia Contable y Tributaria. El detalle de cada nota se consulta dentro de la plataforma.</p></div>`,
  ].join("");

  return { para: persona.email, asunto, texto, html };
}

/** Envía ya mismo una sola alerta a sus destinatarios. */
export async function enviarNota(nota) {
  const db = getPool();
  const hoy = hoyBogota();
  const enviados = [];
  const fallidos = [];
  for (const persona of destinatarios(nota, await equipoActivo(db))) {
    try {
      await enviarCorreo(armarCorreo(persona, [nota], hoy));
      enviados.push(persona.nombre);
    } catch (err) {
      console.error("[avisos] no se pudo enviar:", err.message);
      fallidos.push(persona.nombre);
    }
  }
  if (enviados.length) await db.query("UPDATE cliente_notas SET alerta_ultimo_envio = now() WHERE id = $1", [nota.id]);
  return { enviados, fallidos };
}

/** El resumen del día. Se puede llamar muchas veces: cada persona recibe uno. */
export async function enviarResumenes({ ahora = new Date(), logger = console } = {}) {
  const resultado = { enviados: 0, fallidos: 0 };
  if (!correoConfigurado()) return resultado;
  const hora = horaBogota(ahora);
  if (hora < HORA_DE_ENVIO || hora >= HORA_LIMITE) return resultado;
  const db = getPool();
  const hoy = hoyBogota(ahora);
  const { rows: alertas } = await db.query(
    `${SELECT_ALERTAS} WHERE n.archivada = false AND c.retirado_en IS NULL AND n.alerta_fecha IS NOT NULL AND n.alerta_atendida_en IS NULL
       AND n.alerta_fecha - n.alerta_dias_antes <= $1::date`,
    [hoy]
  );
  if (!alertas.length) return resultado;
  const equipo = await equipoActivo(db);
  const porPersona = new Map();
  for (const alerta of alertas) {
    for (const persona of destinatarios(alerta, equipo)) {
      if (!porPersona.has(persona.id)) porPersona.set(persona.id, { persona, lista: [] });
      porPersona.get(persona.id).lista.push(alerta);
    }
  }

  for (const { persona, lista } of porPersona.values()) {
    // Se aparta el turno antes de enviar: nunca salen dos resúmenes el mismo día.
    const { rows } = await db.query(
      `INSERT INTO cliente_nota_envios (employee_id, dia, estado, notas) VALUES ($1,$2,'enviando',$3)
       ON CONFLICT (employee_id, dia) DO UPDATE
         SET estado = 'enviando', intentos = cliente_nota_envios.intentos + 1, notas = EXCLUDED.notas, actualizado_en = now()
         WHERE cliente_nota_envios.estado = 'error' AND cliente_nota_envios.intentos < ${MAX_INTENTOS}
           AND cliente_nota_envios.actualizado_en <= now() - interval '1 hour'
       RETURNING id`,
      [persona.id, hoy, lista.length]
    );
    if (!rows[0]) continue;
    try {
      await enviarCorreo(armarCorreo(persona, lista, hoy));
      await db.query("UPDATE cliente_nota_envios SET estado = 'enviado', detalle = NULL, actualizado_en = now() WHERE id = $1", [rows[0].id]);
      await db.query("UPDATE cliente_notas SET alerta_ultimo_envio = now() WHERE id = ANY($1::int[])", [lista.map((a) => a.id)]);
      resultado.enviados++;
    } catch (err) {
      logger.error(`[avisos] no se pudo enviar un resumen: ${err.message}`);
      await db.query("UPDATE cliente_nota_envios SET estado = 'error', detalle = $2, actualizado_en = now() WHERE id = $1", [
        rows[0].id,
        String(err.message).slice(0, 300),
      ]);
      resultado.fallidos++;
    }
  }
  if (resultado.enviados) logger.log(`[avisos] resúmenes enviados: ${resultado.enviados}`);
  return resultado;
}

/** Revisa cada cierto tiempo si ya toca enviar. */
export function iniciarAvisos({ logger = console } = {}) {
  if (!correoConfigurado()) {
    logger.log("[avisos] correo sin configurar: las alertas se ven solo dentro de la plataforma.");
    return;
  }
  const revisar = () => enviarResumenes({ logger }).catch((err) => logger.error("[avisos]", err.message));
  setTimeout(revisar, 30_000).unref();
  setInterval(revisar, CADA_MINUTOS * 60_000).unref();
}
