// Libros: diario, auxiliar (mayor de una cuenta) y balance de prueba.
// Solo entra lo contabilizado.
import { getPool } from "../db.mjs";
import { cargarCuentas } from "./catalogos.mjs";
import { ErrorContable, aCentavos, construirBalance, fechaValida, leerCodigo } from "./comun.mjs";

const LIMITE_FILAS = 5000;

function rango(req) {
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date());
  const hasta = fechaValida(req.query.hasta) ? req.query.hasta : hoy;
  const desde = fechaValida(req.query.desde) ? req.query.desde : `${hasta.slice(0, 4)}-01-01`;
  if (desde > hasta) throw new ErrorContable(400, "La fecha inicial es posterior a la final.");
  return { desde, hasta };
}

const pesos = (centavos) => centavos / 100;

const SELECT_MOVIMIENTOS = `
  SELECT k.id AS comprobante_id, k.tipo, k.numero, k.referencia, to_char(k.fecha, 'YYYY-MM-DD') AS fecha,
         COALESCE(m.descripcion, k.descripcion) AS descripcion, m.documento_ref, m.debito, m.credito,
         c.codigo, c.nombre AS cuenta_nombre, t.documento AS tercero_documento, t.nombre AS tercero_nombre
  FROM contab_movimientos m
  JOIN contab_comprobantes k ON k.id = m.comprobante_id
  JOIN contab_cuentas c ON c.id = m.cuenta_id
  LEFT JOIN contab_terceros t ON t.id = m.tercero_id`;
const ORDEN = "ORDER BY k.fecha, k.tipo, k.numero, m.linea, m.id";

const publicMovimiento = (r) => ({
  comprobanteId: String(r.comprobante_id),
  comprobante: `${r.tipo}-${r.numero}`,
  referencia: r.referencia ?? "",
  fecha: r.fecha,
  codigo: r.codigo,
  cuentaNombre: r.cuenta_nombre,
  terceroDocumento: r.tercero_documento ?? "",
  terceroNombre: r.tercero_nombre ?? "",
  descripcion: r.descripcion ?? "",
  documentoRef: r.documento_ref ?? "",
  debito: pesos(aCentavos(r.debito)),
  credito: pesos(aCentavos(r.credito)),
});

export async function libroDiario(req, res) {
  const { desde, hasta } = rango(req);
  const db = getPool();
  const donde = "WHERE k.cliente_id = $1 AND k.estado = 'contabilizado' AND k.fecha BETWEEN $2 AND $3";
  const params = [req.empresa.id, desde, hasta];
  const { rows } = await db.query(`${SELECT_MOVIMIENTOS} ${donde} ${ORDEN} LIMIT ${LIMITE_FILAS + 1}`, params);
  const { rows: totales } = await db.query(
    `SELECT COALESCE(SUM(m.debito),0) AS debitos, COALESCE(SUM(m.credito),0) AS creditos
     FROM contab_movimientos m JOIN contab_comprobantes k ON k.id = m.comprobante_id ${donde}`,
    params
  );
  res.json({
    desde,
    hasta,
    movimientos: rows.slice(0, LIMITE_FILAS).map(publicMovimiento),
    hayMas: rows.length > LIMITE_FILAS,
    debitos: pesos(aCentavos(totales[0].debitos)),
    creditos: pesos(aCentavos(totales[0].creditos)),
  });
}

// Clase de comprobante para los que se registran aquí sin una propia.
const FUENTE_DE_TIPO = {
  SI: ["SI", "SALDOS INICIALES"], RC: ["00001", "RECIBOS DE CAJA"], CE: ["00002", "COMPROBANTE DE EGRESO"],
  CC: ["00004", "CAUSACIONES Y COMPRAS"], NC: ["00005", "NOTAS DE CONTABILIDAD"], FV: ["00009", "FACTURA ELECTRONICA"], IM: ["IM", "IMPORTADO"],
};
const LIMITE_MOVIMIENTO = 60_000;

/** Listado de movimiento por comprobante (todas las líneas, ordenadas por clase y documento). */
export async function movimientoPorComprobante(req, res) {
  const { desde, hasta } = rango(req);
  const { rows } = await getPool().query(
    `SELECT k.id AS comprobante_id, k.tipo, k.numero, k.fuente_codigo, k.fuente_nombre, k.documento,
            to_char(k.fecha, 'YYYY-MM-DD') AS fecha, COALESCE(m.descripcion, k.descripcion) AS detalle,
            m.documento_ref, m.debito, m.credito, m.valor_base, c.codigo, t.documento AS nit, t.dv
     FROM contab_movimientos m
     JOIN contab_comprobantes k ON k.id = m.comprobante_id
     JOIN contab_cuentas c ON c.id = m.cuenta_id
     LEFT JOIN contab_terceros t ON t.id = m.tercero_id
     WHERE k.cliente_id = $1 AND k.estado = 'contabilizado' AND k.fecha BETWEEN $2 AND $3
     ORDER BY COALESCE(k.fuente_codigo, k.tipo), COALESCE(k.documento, lpad(k.numero::text, 9, '0')), k.id, m.linea, m.id
     LIMIT ${LIMITE_MOVIMIENTO + 1}`,
    [req.empresa.id, desde, hasta]
  );
  const lineas = rows.slice(0, LIMITE_MOVIMIENTO).map((r) => {
    const [codigo, nombre] = r.fuente_codigo ? [r.fuente_codigo, r.fuente_nombre ?? ""] : FUENTE_DE_TIPO[r.tipo];
    const documento = r.documento ?? String(r.numero).padStart(9, "0");
    const debito = aCentavos(r.debito);
    return {
      comprobante: codigo,
      nombre,
      cuenta: r.codigo,
      fecha: r.fecha,
      documento,
      documentoRef: r.documento_ref ?? documento,
      detalle: r.detalle ?? "",
      naturaleza: debito > 0 ? "Db" : "Cr",
      nit: r.nit ?? "",
      dv: r.dv ?? "",
      valor: pesos(debito > 0 ? debito : aCentavos(r.credito)),
      valorBase: pesos(aCentavos(r.valor_base)),
    };
  });
  res.json({ desde, hasta, lineas, hayMas: rows.length > LIMITE_MOVIMIENTO });
}

/** Movimientos de una cuenta (incluye subcuentas), con saldo corrido. Positivo = débito. */
export async function libroAuxiliar(req, res) {
  const { desde, hasta } = rango(req);
  const codigo = leerCodigo(req.query.cuenta);
  if (!codigo) throw new ErrorContable(400, "Elige una cuenta.");
  const params = [req.empresa.id, `${codigo}%`, desde];
  let filtroTercero = "";
  if (req.query.tercero) {
    params.push(Number(req.query.tercero) || 0);
    filtroTercero = ` AND m.tercero_id = $${params.length}`;
  }
  const base = `WHERE k.cliente_id = $1 AND k.estado = 'contabilizado' AND c.codigo LIKE $2${filtroTercero}`;
  const db = getPool();
  const { rows: antes } = await db.query(
    `SELECT COALESCE(SUM(m.debito - m.credito),0) AS saldo
     FROM contab_movimientos m JOIN contab_comprobantes k ON k.id = m.comprobante_id
     JOIN contab_cuentas c ON c.id = m.cuenta_id ${base} AND k.fecha < $3`,
    params
  );
  const conHasta = [...params, hasta];
  const filtro = `${base} AND k.fecha >= $3 AND k.fecha <= $${conHasta.length}`;
  const { rows } = await db.query(`${SELECT_MOVIMIENTOS} ${filtro} ${ORDEN} LIMIT ${LIMITE_FILAS + 1}`, conHasta);
  const { rows: totales } = await db.query(
    `SELECT COALESCE(SUM(m.debito),0) AS debitos, COALESCE(SUM(m.credito),0) AS creditos
     FROM contab_movimientos m JOIN contab_comprobantes k ON k.id = m.comprobante_id
     JOIN contab_cuentas c ON c.id = m.cuenta_id ${filtro}`,
    conHasta
  );
  const saldoAnterior = aCentavos(antes[0].saldo);
  let saldo = saldoAnterior;
  const movimientos = rows.slice(0, LIMITE_FILAS).map((r) => {
    saldo += aCentavos(r.debito) - aCentavos(r.credito);
    return { ...publicMovimiento(r), saldo: pesos(saldo) };
  });
  const debitos = aCentavos(totales[0].debitos);
  const creditos = aCentavos(totales[0].creditos);
  res.json({
    desde,
    hasta,
    cuenta: codigo,
    saldoAnterior: pesos(saldoAnterior),
    movimientos,
    hayMas: rows.length > LIMITE_FILAS,
    debitos: pesos(debitos),
    creditos: pesos(creditos),
    saldoFinal: pesos(saldoAnterior + debitos - creditos),
  });
}

export async function balancePrueba(req, res) {
  const { desde, hasta } = rango(req);
  const porTercero = req.query.porTercero === "1";
  const db = getPool();
  const grupo = porTercero ? "m.cuenta_id, m.tercero_id" : "m.cuenta_id";
  const { rows } = await db.query(
    `SELECT ${grupo},
       COALESCE(SUM(m.debito)  FILTER (WHERE k.fecha < $2),0)  AS antes_debito,
       COALESCE(SUM(m.credito) FILTER (WHERE k.fecha < $2),0)  AS antes_credito,
       COALESCE(SUM(m.debito)  FILTER (WHERE k.fecha >= $2),0) AS debito,
       COALESCE(SUM(m.credito) FILTER (WHERE k.fecha >= $2),0) AS credito
     FROM contab_movimientos m JOIN contab_comprobantes k ON k.id = m.comprobante_id
     WHERE k.cliente_id = $1 AND k.estado = 'contabilizado' AND k.fecha <= $3
     GROUP BY ${grupo}`,
    [req.empresa.id, desde, hasta]
  );
  const sumas = rows.map((r) => ({
    cuentaId: r.cuenta_id,
    terceroId: porTercero ? r.tercero_id : undefined,
    antesDebito: aCentavos(r.antes_debito),
    antesCredito: aCentavos(r.antes_credito),
    debito: aCentavos(r.debito),
    credito: aCentavos(r.credito),
  }));
  const { filas, totales } = construirBalance(await cargarCuentas(db, req.empresa.id), sumas);
  const { rows: terceros } = await db.query("SELECT id, documento, dv, nombre FROM contab_terceros WHERE cliente_id = $1", [req.empresa.id]);
  const porId = new Map(terceros.map((t) => [t.id, t]));
  const importes = (f) => ({
    saldoAnterior: pesos(f.saldoAnterior),
    debitos: pesos(f.debitos),
    creditos: pesos(f.creditos),
    saldoFinal: pesos(f.saldoFinal),
  });
  res.json({
    desde,
    hasta,
    filas: filas.map((f) => ({
      codigo: f.codigo,
      nombre: f.nombre,
      nivel: f.codigo.length,
      ...importes(f),
      terceros: f.terceros
        .map((t) => ({
          documento: porId.get(t.terceroId)?.documento ?? "",
          dv: porId.get(t.terceroId)?.dv ?? "",
          nombre: porId.get(t.terceroId)?.nombre ?? "Sin tercero",
          ...importes(t),
        }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre)),
    })),
    totales: Object.fromEntries(Object.entries(totales).map(([k, v]) => [k, pesos(v)])),
  });
}
