// Obligaciones tributarias: crearlas, corregirlas, anularlas e importarlas
// desde la plataforma. Nada se borra: se anula y queda quién hizo cada cambio.
import { conTransaccion, getPool } from "./db.mjs";
import { conDocumentos, obligacionConPermiso } from "./clientes.mjs";
import { puedeAcceder, puedeAprobar } from "./contabilidad/acceso.mjs";
import { nombreComparable } from "./contabilidad/comun.mjs";
import { fechaCorta, fechaValida } from "./fechas.mjs";

const MAX_FECHAS = 24;
const MAX_FILAS = 10_000;
const MINIMO_MOTIVO = 5;

const fechaDeObligacion = (v) => fechaValida(v) && v >= "2000-01-01" && v <= "2100-12-31";

function idDe(req, res) {
  const id = Number(req.params.id);
  if (Number.isInteger(id)) return id;
  res.status(400).json({ error: "ID inválido." });
  return null;
}

/** Tipo y descripción tal como llegan del formulario; devuelve el error si no sirven. */
function leerTextos(cuerpo) {
  const tipo = String(cuerpo?.tipo ?? "").trim();
  const descripcion = String(cuerpo?.obligacion ?? "").trim();
  if (tipo.length < 2 || tipo.length > 160) return { error: "Escribe el tipo de obligación (máximo 160 caracteres)." };
  if (descripcion.length > 400) return { error: "La descripción es demasiado larga (máximo 400 caracteres)." };
  return { tipo, obligacion: descripcion || tipo };
}

const registrar = (db, obligacionId, employeeId, accion, detalle) =>
  db.query("INSERT INTO obligacion_eventos (obligacion_id, employee_id, accion, detalle) VALUES ($1,$2,$3,$4)", [
    obligacionId, employeeId, accion, detalle ?? null,
  ]);

async function clienteConAcceso(db, req, res) {
  const id = idDe(req, res);
  if (id === null) return null;
  const { rows } = await db.query(
    `SELECT c.id, c.responsable_id, c.revisor_id, c.retirado_en,
            er.coordinador_id AS responsable_coordinador_id, er.reservada AS responsable_reservada, ev.coordinador_id AS revisor_coordinador_id, ev.reservada AS revisor_reservada
     FROM clientes c
     LEFT JOIN employees er ON er.id = c.responsable_id
     LEFT JOIN employees ev ON ev.id = c.revisor_id
     WHERE c.id = $1`,
    [id]
  );
  if (!rows[0] || !puedeAcceder(req.employee, rows[0])) {
    res.status(404).json({ error: "Cliente no encontrado." });
    return null;
  }
  return rows[0];
}

/** POST /api/clientes/:id/obligaciones — { tipo, obligacion, fechas: [...] } */
export async function crearObligacionesHandler(req, res) {
  const db = getPool();
  const cliente = await clienteConAcceso(db, req, res);
  if (!cliente) return;
  if (cliente.retirado_en) {
    res.status(409).json({ error: "El cliente está retirado." });
    return;
  }
  const textos = leerTextos(req.body);
  const fechas = Array.isArray(req.body?.fechas) ? [...new Set(req.body.fechas)] : [];
  const error =
    textos.error ??
    (!fechas.length || !fechas.every(fechaDeObligacion)
      ? "Escribe la fecha de vencimiento."
      : fechas.length > MAX_FECHAS
        ? `Máximo ${MAX_FECHAS} fechas a la vez.`
        : null);
  if (error) {
    res.status(400).json({ error });
    return;
  }
  const { rows: existentes } = await db.query(
    "SELECT to_char(vencimiento, 'YYYY-MM-DD') AS v FROM obligaciones WHERE cliente_id = $1 AND lower(tipo) = lower($2) AND lower(obligacion) = lower($3) AND anulada_en IS NULL",
    [cliente.id, textos.tipo, textos.obligacion]
  );
  const repetida = fechas.find((f) => existentes.some((x) => x.v === f));
  if (repetida) {
    res.status(409).json({ error: `Esa obligación ya está cargada para el ${fechaCorta(repetida)}.` });
    return;
  }
  const creadas = await conTransaccion(async (tx) => {
    const lista = [];
    for (const fecha of fechas.sort()) {
      const { rows } = await tx.query(
        "INSERT INTO obligaciones (cliente_id, tipo, obligacion, vencimiento, actualizado_por, actualizado_en) VALUES ($1,$2,$3,$4,$5,now()) RETURNING *",
        [cliente.id, textos.tipo, textos.obligacion, fecha, req.employee.id]
      );
      await registrar(tx, rows[0].id, req.employee.id, "creada", `Vence el ${fechaCorta(fecha)}`);
      lista.push(rows[0]);
    }
    return lista;
  });
  res.status(201).json({ obligaciones: await conDocumentos(db, creadas) });
}

/** GET /api/clientes/:id/obligaciones-anuladas */
export async function anuladasHandler(req, res) {
  const db = getPool();
  const cliente = await clienteConAcceso(db, req, res);
  if (!cliente) return;
  const { rows } = await db.query(
    `SELECT o.*, e.nombre AS anulada_por_nombre FROM obligaciones o LEFT JOIN employees e ON e.id = o.anulada_por
     WHERE o.cliente_id = $1 AND o.anulada_en IS NOT NULL ORDER BY o.anulada_en DESC, o.id DESC LIMIT 300`,
    [cliente.id]
  );
  const publicas = await conDocumentos(db, rows);
  res.json({
    obligaciones: publicas.map((o, i) => ({
      ...o,
      anulada: { en: rows[i].anulada_en.toISOString(), por: rows[i].anulada_por_nombre ?? null, motivo: rows[i].anulada_motivo ?? "" },
    })),
  });
}

/** PATCH /api/obligaciones/:id/datos — { tipo, obligacion, vencimiento, motivo } */
export async function editarObligacionHandler(req, res) {
  const id = idDe(req, res);
  if (id === null) return;
  const db = getPool();
  const { error, mensaje, obligacion } = await obligacionConPermiso(db, id, req.employee);
  if (error) {
    res.status(error).json({ error: mensaje });
    return;
  }
  if (obligacion.anulada_en) {
    res.status(409).json({ error: "La obligación está anulada. Restáurala para cambiarla." });
    return;
  }
  const textos = leerTextos(req.body);
  const fecha = req.body?.vencimiento;
  const problema = textos.error ?? (fechaDeObligacion(fecha) ? null : "Escribe la fecha de vencimiento.");
  if (problema) {
    res.status(400).json({ error: problema });
    return;
  }
  const antes = obligacion.vencimiento.toISOString().slice(0, 10);
  const motivo = String(req.body?.motivo ?? "").trim().slice(0, 500);
  const cambios = [
    antes !== fecha && `fecha: ${fechaCorta(antes)} → ${fechaCorta(fecha)}`,
    obligacion.tipo !== textos.tipo && `tipo: ${obligacion.tipo} → ${textos.tipo}`,
    obligacion.obligacion !== textos.obligacion && `descripción (antes: ${obligacion.obligacion})`,
  ].filter(Boolean);
  const { rows } = await db.query(
    "UPDATE obligaciones SET tipo = $2, obligacion = $3, vencimiento = $4, actualizado_por = $5, actualizado_en = now() WHERE id = $1 RETURNING *",
    [id, textos.tipo, textos.obligacion, fecha, req.employee.id]
  );
  if (cambios.length) await registrar(db, id, req.employee.id, "editada", `${cambios.join(" · ")}${motivo ? ` · Motivo: ${motivo}` : ""}`);
  res.json({ obligacion: (await conDocumentos(db, rows))[0] });
}

/** POST /api/obligaciones/:id/anular y /restaurar — quien revisa o gerencia. */
function cambiarAnulacion(anular) {
  return async function (req, res) {
    const id = idDe(req, res);
    if (id === null) return;
    const db = getPool();
    const { error, mensaje, obligacion } = await obligacionConPermiso(db, id, req.employee);
    if (error) {
      res.status(error).json({ error: mensaje });
      return;
    }
    if (!puedeAprobar(req.employee)) {
      res.status(403).json({ error: "Anular o restaurar lo hace quien revisa: contador, líder de equipo o gerencia." });
      return;
    }
    const motivo = String(req.body?.motivo ?? "").trim().slice(0, 500);
    if (anular && motivo.length < MINIMO_MOTIVO) {
      res.status(400).json({ error: "Escribe por qué se anula." });
      return;
    }
    if (Boolean(obligacion.anulada_en) === anular) {
      res.status(409).json({ error: anular ? "Ya está anulada." : "La obligación no está anulada." });
      return;
    }
    const { rows } = await db.query(
      anular
        ? "UPDATE obligaciones SET anulada_en = now(), anulada_por = $2, anulada_motivo = $3 WHERE id = $1 RETURNING *"
        : "UPDATE obligaciones SET anulada_en = NULL, anulada_por = NULL, anulada_motivo = NULL WHERE id = $1 RETURNING *",
      anular ? [id, req.employee.id, motivo] : [id]
    );
    await registrar(db, id, req.employee.id, anular ? "anulada" : "restaurada", motivo || null);
    res.json({ obligacion: (await conDocumentos(db, rows))[0] });
  };
}
export const anularObligacionHandler = cambiarAnulacion(true);
export const restaurarObligacionHandler = cambiarAnulacion(false);

/** GET /api/obligaciones/:id/historial */
export async function historialObligacionHandler(req, res) {
  const id = idDe(req, res);
  if (id === null) return;
  const db = getPool();
  const { error, mensaje } = await obligacionConPermiso(db, id, req.employee);
  if (error) {
    res.status(error).json({ error: mensaje });
    return;
  }
  const { rows } = await db.query(
    `SELECT x.id, x.accion, x.detalle, x.creado_en, e.nombre AS persona
     FROM obligacion_eventos x LEFT JOIN employees e ON e.id = x.employee_id
     WHERE x.obligacion_id = $1 ORDER BY x.id DESC LIMIT 200`,
    [id]
  );
  res.json({
    eventos: rows.map((r) => ({
      id: String(r.id), accion: r.accion, detalle: r.detalle ?? "", persona: r.persona ?? null, creadoEn: r.creado_en.toISOString(),
    })),
  });
}

const soloNumero = (nit) => String(nit ?? "").replace(/[\s.]/g, "").split("-")[0];

/**
 * POST /api/obligaciones-importar — solo gerencia.
 * { filas: [{ fila, cliente, nit, tipo, obligacion, vencimiento }], desde, aplicar }
 * Sin `aplicar` solo cuenta qué pasaría. No cambia ni repite lo ya cargado.
 */
export async function importarObligacionesHandler(req, res) {
  const filas = Array.isArray(req.body?.filas) ? req.body.filas : [];
  const desde = req.body?.desde;
  if (!filas.length) {
    res.status(400).json({ error: "El archivo no tiene filas para cargar." });
    return;
  }
  if (filas.length > MAX_FILAS) {
    res.status(400).json({ error: `Son demasiadas filas (máximo ${MAX_FILAS}). Divide el archivo.` });
    return;
  }
  if (desde && !fechaValida(desde)) {
    res.status(400).json({ error: "La fecha «desde» no es válida." });
    return;
  }
  const db = getPool();
  const { rows: clientes } = await db.query("SELECT id, nombre, nit FROM clientes WHERE retirado_en IS NULL");
  const porNombre = new Map(clientes.map((c) => [nombreComparable(c.nombre), c.id]));
  const porNit = new Map(clientes.filter((c) => soloNumero(c.nit)).map((c) => [soloNumero(c.nit), c.id]));
  // Incluye las anuladas: volver a cargar el archivo no las revive.
  const { rows: cargadas } = await db.query(
    "SELECT cliente_id, tipo, obligacion, to_char(vencimiento, 'YYYY-MM-DD') AS v FROM obligaciones"
  );
  const clave = (cliente, tipo, obligacion, fecha) => `${cliente}|${nombreComparable(tipo)}|${nombreComparable(obligacion)}|${fecha}`;
  const vistas = new Set(cargadas.map((o) => clave(o.cliente_id, o.tipo, o.obligacion, o.v)));

  const nuevas = [];
  const invalidas = [];
  const sinCliente = new Map();
  let repetidas = 0;
  let anteriores = 0;
  filas.forEach((f, i) => {
    const textos = leerTextos(f);
    const nombre = String(f?.cliente ?? "").trim();
    const numero = soloNumero(f?.nit);
    if (textos.error || (!nombre && !numero) || !fechaDeObligacion(f?.vencimiento)) {
      invalidas.push(Number(f?.fila) || i + 1);
      return;
    }
    if (desde && f.vencimiento < desde) {
      anteriores++;
      return;
    }
    const cliente = porNit.get(numero) ?? porNombre.get(nombreComparable(nombre));
    if (!cliente) {
      const quien = nombre || numero;
      sinCliente.set(quien, (sinCliente.get(quien) ?? 0) + 1);
      return;
    }
    const k = clave(cliente, textos.tipo, textos.obligacion, f.vencimiento);
    if (vistas.has(k)) {
      repetidas++;
      return;
    }
    vistas.add(k);
    nuevas.push({ cliente, ...textos, vencimiento: f.vencimiento });
  });

  const aplicar = req.body?.aplicar === true;
  if (aplicar && nuevas.length) {
    await conTransaccion(async (tx) => {
      const { rows } = await tx.query(
        `INSERT INTO obligaciones (cliente_id, tipo, obligacion, vencimiento, actualizado_por, actualizado_en)
         SELECT x.cliente, x.tipo, x.obligacion, x.vencimiento, $5, now()
         FROM unnest($1::int[], $2::text[], $3::text[], $4::date[]) AS x(cliente, tipo, obligacion, vencimiento)
         RETURNING id`,
        [nuevas.map((n) => n.cliente), nuevas.map((n) => n.tipo), nuevas.map((n) => n.obligacion), nuevas.map((n) => n.vencimiento), req.employee.id]
      );
      await tx.query(
        "INSERT INTO obligacion_eventos (obligacion_id, employee_id, accion, detalle) SELECT unnest($1::int[]), $2, 'creada', 'Importada desde un archivo'",
        [rows.map((r) => r.id), req.employee.id]
      );
    });
  }

  res.json({
    aplicado: aplicar,
    nuevas: nuevas.length,
    clientes: new Set(nuevas.map((n) => n.cliente)).size,
    repetidas,
    anteriores,
    invalidas: { total: invalidas.length, filas: invalidas.slice(0, 20) },
    sinCliente: [...sinCliente].sort((a, b) => b[1] - a[1]).slice(0, 50).map(([nombre, n]) => ({ nombre, filas: n })),
    sinClienteTotal: [...sinCliente.values()].reduce((s, n) => s + n, 0),
  });
}
