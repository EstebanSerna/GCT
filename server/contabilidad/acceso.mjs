// Quién puede entrar a la contabilidad de cada cliente.
// - Gerente y super admin: todos los clientes.
// - Responsable (digita) y revisor del cliente: ese cliente.
// - Líder de equipo: todos los clientes activos, para repartirlos entre su equipo.
// - Excepción: si el responsable o el revisor es un perfil reservado, el cliente
//   es solo de la gerencia y de esa persona (ni la líder lo ve).
// Contabilizar, reversar y cambiar el plan de cuentas exige no ser auxiliar.
import { getPool } from "../db.mjs";
import { ErrorContable } from "./comun.mjs";

const esGerenteOMas = (e) => e.rol === "gerente" || e.rol === "super_admin";

const SELECT_EMPRESA = `
  SELECT c.id, c.nombre, c.nit, c.responsable_id, c.revisor_id, c.retirado_en,
         er.coordinador_id AS responsable_coordinador_id, er.reservada AS responsable_reservada,
         ev.coordinador_id AS revisor_coordinador_id, ev.reservada AS revisor_reservada
  FROM clientes c
  LEFT JOIN employees er ON er.id = c.responsable_id
  LEFT JOIN employees ev ON ev.id = c.revisor_id`;

export function puedeAcceder(employee, fila) {
  if (esGerenteOMas(employee)) return true;
  // Un cliente retirado solo lo consulta gerencia.
  if (fila.retirado_en) return false;
  const asignado = fila.responsable_id === employee.id || fila.revisor_id === employee.id;
  if (fila.responsable_reservada === true || fila.revisor_reservada === true) return asignado;
  if (employee.rol === "lider_equipo") return true;
  return fila.responsable_id === employee.id || fila.revisor_id === employee.id;
}

export const puedeAprobar = (employee) => employee.rol !== "auxiliar";

/** GET /api/contabilidad/empresas */
export async function listarEmpresas(req, res) {
  const db = getPool();
  const { rows } = await db.query(`${SELECT_EMPRESA} ORDER BY c.nombre ASC`);
  const accesibles = rows.filter((r) => puedeAcceder(req.employee, r));
  const ids = accesibles.map((r) => r.id);
  const contar = async (sql) => new Map((await db.query(sql, [ids])).rows.map((r) => [r.cliente_id, r]));
  const cuentas = await contar(
    "SELECT cliente_id, COUNT(*)::int AS cuentas FROM contab_cuentas WHERE cliente_id = ANY($1::int[]) GROUP BY cliente_id"
  );
  const comprobantes = await contar(
    `SELECT cliente_id,
            COUNT(*) FILTER (WHERE estado = 'borrador')::int AS borradores,
            COUNT(*) FILTER (WHERE estado = 'por_revisar')::int AS por_revisar,
            COUNT(*) FILTER (WHERE estado = 'contabilizado')::int AS contabilizados,
            to_char(MAX(fecha) FILTER (WHERE estado = 'contabilizado'), 'YYYY-MM-DD') AS ultima_fecha
     FROM contab_comprobantes WHERE cliente_id = ANY($1::int[]) GROUP BY cliente_id`
  );
  res.json({
    empresas: accesibles.map((r) => ({
      id: String(r.id),
      nombre: r.nombre,
      nit: r.nit ?? "",
      retirado: Boolean(r.retirado_en),
      cuentas: cuentas.get(r.id)?.cuentas ?? 0,
      borradores: comprobantes.get(r.id)?.borradores ?? 0,
      porRevisar: comprobantes.get(r.id)?.por_revisar ?? 0,
      contabilizados: comprobantes.get(r.id)?.contabilizados ?? 0,
      ultimaFecha: comprobantes.get(r.id)?.ultima_fecha ?? null,
    })),
  });
}

/** Middleware: deja en req.empresa el cliente pedido si esta cuenta puede verlo. */
export async function cargarEmpresa(req, res, next) {
  const id = Number(req.params.clienteId);
  if (!Number.isInteger(id)) throw new ErrorContable(400, "Cliente inválido.");
  const { rows } = await getPool().query(`${SELECT_EMPRESA} WHERE c.id = $1`, [id]);
  if (!rows[0] || !puedeAcceder(req.employee, rows[0])) throw new ErrorContable(404, "Cliente no encontrado.");
  req.empresa = { id: rows[0].id, nombre: rows[0].nombre, nit: rows[0].nit ?? "", puedeAprobar: puedeAprobar(req.employee) };
  next();
}

export function exigirAprobador(req) {
  if (!req.empresa.puedeAprobar) {
    throw new ErrorContable(403, "Esta acción la hace quien revisa: contador, líder de equipo o gerencia.");
  }
}

export async function registrarEvento(db, clienteId, comprobanteId, employeeId, accion, detalle) {
  await db.query(
    "INSERT INTO contab_eventos (cliente_id, comprobante_id, employee_id, accion, detalle) VALUES ($1,$2,$3,$4,$5)",
    [clienteId, comprobanteId, employeeId, accion, detalle ?? null]
  );
}
