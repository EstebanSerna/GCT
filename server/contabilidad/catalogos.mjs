// Plan de cuentas y terceros de cada cliente.
import { getPool } from "../db.mjs";
import { exigirAprobador, registrarEvento } from "./acceso.mjs";
import { ErrorContable, codigosConHijas, digitoVerificacion, leerCodigo, leerDocumento, naturalezaPorCodigo, texto } from "./comun.mjs";

const TIPOS_DOCUMENTO = ["NIT", "CC", "CE", "PAS", "TI", "OTRO"];

/** Cuentas del cliente con lo que se necesita para validar movimientos. */
export async function cargarCuentas(db, clienteId) {
  const { rows } = await db.query(
    `SELECT c.*, EXISTS (SELECT 1 FROM contab_movimientos m WHERE m.cuenta_id = c.id) AS tiene_movimientos
     FROM contab_cuentas c WHERE c.cliente_id = $1 ORDER BY c.codigo COLLATE "C"`,
    [clienteId]
  );
  const padres = codigosConHijas(rows.map((r) => r.codigo));
  return rows.map((r) => ({
    id: r.id,
    codigo: r.codigo,
    nombre: r.nombre,
    naturaleza: r.naturaleza,
    exigeTercero: r.exige_tercero,
    activa: r.activa,
    esMovimiento: !padres.has(r.codigo),
    tieneMovimientos: r.tiene_movimientos,
  }));
}

const publicCuenta = (c) => ({ ...c, id: String(c.id) });

export async function listarCuentas(req, res) {
  res.json({ cuentas: (await cargarCuentas(getPool(), req.empresa.id)).map(publicCuenta) });
}

export async function crearCuenta(req, res) {
  exigirAprobador(req);
  const { nombre, naturaleza, exigeTercero } = req.body ?? {};
  const codigo = leerCodigo(req.body?.codigo);
  if (!codigo) throw new ErrorContable(400, "El código debe ser numérico.");
  if (!texto(nombre)) throw new ErrorContable(400, "Escribe el nombre de la cuenta.");
  if (naturaleza && !["debito", "credito"].includes(naturaleza)) throw new ErrorContable(400, "Naturaleza inválida.");

  const db = getPool();
  const cuentas = await cargarCuentas(db, req.empresa.id);
  if (cuentas.some((c) => c.codigo === codigo)) throw new ErrorContable(409, `La cuenta ${codigo} ya existe.`);
  const superior = cuentas.find((c) => c.tieneMovimientos && codigo.startsWith(c.codigo));
  if (superior) {
    throw new ErrorContable(409, `La cuenta ${superior.codigo} ya tiene movimientos; no se le pueden crear subcuentas.`);
  }
  await db.query(
    `INSERT INTO contab_cuentas (cliente_id, codigo, nombre, naturaleza, exige_tercero, creada_por) VALUES ($1,$2,$3,$4,$5,$6)`,
    [req.empresa.id, codigo, texto(nombre).slice(0, 200), naturaleza || naturalezaPorCodigo(codigo), exigeTercero === true, req.employee.id]
  );
  await registrarEvento(db, req.empresa.id, null, req.employee.id, "cuenta_creada", `${codigo} ${texto(nombre)}`);
  res.status(201).json({ cuentas: (await cargarCuentas(db, req.empresa.id)).map(publicCuenta) });
}

export async function actualizarCuenta(req, res) {
  exigirAprobador(req);
  const { nombre, naturaleza, exigeTercero, activa } = req.body ?? {};
  if (nombre !== undefined && !texto(nombre)) throw new ErrorContable(400, "El nombre no puede quedar vacío.");
  if (naturaleza !== undefined && !["debito", "credito"].includes(naturaleza)) throw new ErrorContable(400, "Naturaleza inválida.");
  const db = getPool();
  const { rows } = await db.query(
    `UPDATE contab_cuentas SET nombre = COALESCE($3, nombre), naturaleza = COALESCE($4, naturaleza),
       exige_tercero = COALESCE($5, exige_tercero), activa = COALESCE($6, activa)
     WHERE id = $1 AND cliente_id = $2 RETURNING codigo, nombre`,
    [
      Number(req.params.id) || 0,
      req.empresa.id,
      nombre === undefined ? null : texto(nombre).slice(0, 200),
      naturaleza ?? null,
      typeof exigeTercero === "boolean" ? exigeTercero : null,
      typeof activa === "boolean" ? activa : null,
    ]
  );
  if (!rows[0]) throw new ErrorContable(404, "Cuenta no encontrada.");
  await registrarEvento(db, req.empresa.id, null, req.employee.id, "cuenta_editada", `${rows[0].codigo} ${rows[0].nombre}`);
  res.json({ cuentas: (await cargarCuentas(db, req.empresa.id)).map(publicCuenta) });
}

const publicTercero = (r) => ({
  id: String(r.id),
  tipoDocumento: r.tipo_documento,
  documento: r.documento,
  dv: r.dv ?? "",
  nombre: r.nombre,
  direccion: r.direccion ?? "",
  ciudad: r.ciudad ?? "",
  correo: r.correo ?? "",
  telefono: r.telefono ?? "",
});

export async function listarTerceros(req, res) {
  const { rows } = await getPool().query("SELECT * FROM contab_terceros WHERE cliente_id = $1 ORDER BY nombre ASC", [req.empresa.id]);
  res.json({ terceros: rows.map(publicTercero) });
}

function datosTercero(body) {
  const doc = leerDocumento(body?.documento);
  if (!doc) throw new ErrorContable(400, "Escribe un número de documento válido.");
  const nombre = texto(body?.nombre).slice(0, 200);
  if (!nombre) throw new ErrorContable(400, "Escribe el nombre o razón social.");
  const tipo = body?.tipoDocumento ?? "NIT";
  if (!TIPOS_DOCUMENTO.includes(tipo)) throw new ErrorContable(400, "Tipo de documento inválido.");
  const dv = tipo === "NIT" ? digitoVerificacion(doc.documento) : null;
  if (tipo === "NIT" && doc.dv !== null && dv !== doc.dv) {
    throw new ErrorContable(400, `El dígito de verificación no corresponde: para ${doc.documento} es ${dv}.`);
  }
  const opcional = (v, max) => texto(v).slice(0, max) || null;
  return [
    tipo,
    doc.documento,
    dv,
    nombre,
    opcional(body.direccion, 200),
    opcional(body.ciudad, 80),
    opcional(body.correo, 120),
    opcional(body.telefono, 40),
  ];
}

export async function crearTercero(req, res) {
  const datos = datosTercero(req.body);
  const db = getPool();
  const { rows } = await db.query(
    `INSERT INTO contab_terceros (cliente_id, tipo_documento, documento, dv, nombre, direccion, ciudad, correo, telefono, creado_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (cliente_id, documento) DO NOTHING RETURNING *`,
    [req.empresa.id, ...datos, req.employee.id]
  );
  if (!rows[0]) throw new ErrorContable(409, `Ya existe un tercero con el documento ${datos[1]}.`);
  await registrarEvento(db, req.empresa.id, null, req.employee.id, "tercero_creado", `${datos[1]} ${datos[3]}`);
  res.status(201).json({ tercero: publicTercero(rows[0]) });
}

export async function actualizarTercero(req, res) {
  const datos = datosTercero(req.body);
  const db = getPool();
  const id = Number(req.params.id) || 0;
  const { rows: repetido } = await db.query(
    "SELECT 1 FROM contab_terceros WHERE cliente_id = $1 AND documento = $2 AND id <> $3",
    [req.empresa.id, datos[1], id]
  );
  if (repetido[0]) throw new ErrorContable(409, `Ya existe otro tercero con el documento ${datos[1]}.`);
  const { rows } = await db.query(
    `UPDATE contab_terceros SET tipo_documento=$3, documento=$4, dv=$5, nombre=$6, direccion=$7, ciudad=$8, correo=$9, telefono=$10
     WHERE id = $1 AND cliente_id = $2 RETURNING *`,
    [id, req.empresa.id, ...datos]
  );
  if (!rows[0]) throw new ErrorContable(404, "Tercero no encontrado.");
  await registrarEvento(db, req.empresa.id, null, req.employee.id, "tercero_editado", `${datos[1]} ${datos[3]}`);
  res.json({ tercero: publicTercero(rows[0]) });
}
