// Documentos de la DIAN: cargar el reporte, saber cuáles ya están en la
// contabilidad, proponer el asiento de los demás y dejarlos en revisión.
import { getPool, conTransaccion } from "../db.mjs";
import { registrarEvento } from "./acceso.mjs";
import { cargarCuentas } from "./catalogos.mjs";
import { guardarLineas } from "./comprobantes.mjs";
import { ErrorContable, aCentavos, aDecimal, detectarDecimal, digitoVerificacion, leerDocumento, leerFecha, leerNumero, texto } from "./comun.mjs";
import { aprender, claseDe, ivaPorTarifa, proponer, proponerNomina } from "./reglas.mjs";
import { nitDeEmpresa } from "./facturas.mjs";

const MAX_FILAS = 10_000;
const OBLIGATORIAS = ["Tipo de documento", "CUFE/CUDE", "Folio", "Fecha Emisión", "NIT Emisor", "NIT Receptor", "Total", "Grupo"];
const OTROS_IMPUESTOS = ["ICA", "Timbre", "INC Bolsas", "IN Carbono", "IN Combustibles", "IC Datos", "ICL", "INPP", "IBUA", "ICUI", "Rete IVA", "Rete Renta", "Rete ICA"];
const FUENTE_POR_CLASE = {
  compra: { codigo: "00004", nombre: "CAUSACIONES Y COMPRAS", tipo: "CC" },
  soporte: { codigo: "000DS", nombre: "DOCUMENTO SOPORTE", tipo: "CC" },
  venta: { codigo: "00009", nombre: "FACTURA ELECTRONICA", tipo: "FV" },
  nomina: { codigo: "00007", nombre: "CAUSACION NOMINA", tipo: "NC" },
  nota_compra: { codigo: "00011", nombre: "NOTA CREDITO COMPRAS", tipo: "NC" },
  nota_venta: { codigo: "00010", nombre: "NOTA CREDITO VENTAS", tipo: "NC" },
};
const SOPORTE = { codigo: "000DS", nombre: "DOCUMENTO SOPORTE" };
const soloDigitos = (v) => texto(v).replace(/\D/g, "").replace(/^0+/, "");

function leerReporte(filas, nitEmpresa) {
  const faltan = OBLIGATORIAS.filter((c) => !(c in filas[0]));
  if (faltan.length) {
    throw new ErrorContable(400, `Este archivo no parece el reporte de documentos de la DIAN: falta la columna ${faltan.join(", ")}.`);
  }
  const { decimal } = detectarDecimal(filas.flatMap((f) => [f.Total, f.IVA]));
  const documentos = new Map();
  const problemas = [];
  const ajenas = new Set();
  for (const f of filas) {
    const cufe = texto(f["CUFE/CUDE"]);
    if (!cufe) continue;
    const emisor = leerDocumento(f["NIT Emisor"])?.documento;
    const receptor = leerDocumento(f["NIT Receptor"])?.documento;
    if (emisor !== nitEmpresa && receptor !== nitEmpresa) {
      ajenas.add(emisor);
      continue;
    }
    const esEmisor = emisor === nitEmpresa;
    const tercero = esEmisor ? receptor : emisor;
    const fecha = leerFecha(f["Fecha Emisión"]);
    const numero = (v) => leerNumero(v, decimal ?? "punto") ?? 0;
    if (!tercero || !fecha) {
      problemas.push({ fila: f.fila, mensaje: "No se pudo leer el NIT o la fecha." });
      continue;
    }
    documentos.set(cufe.slice(0, 200), {
      cufe: cufe.slice(0, 200),
      tipo: texto(f["Tipo de documento"]).slice(0, 80),
      grupo: texto(f.Grupo).slice(0, 20),
      prefijo: texto(f.Prefijo).slice(0, 20) || null,
      folio: texto(f.Folio).slice(0, 40) || null,
      fecha,
      tercero,
      nombre: texto(esEmisor ? f["Nombre Receptor"] : f["Nombre Emisor"]).replace(/\s+/g, " ").slice(0, 200) || tercero,
      formaPago: texto(f["Forma de Pago"]).slice(0, 10) || null,
      medioPago: texto(f["Medio de Pago"]).slice(0, 10) || null,
      iva: numero(f.IVA),
      consumo: numero(f.INC) + numero(f.IC),
      otros: OTROS_IMPUESTOS.reduce((s, c) => s + numero(f[c]), 0),
      total: numero(f.Total),
      estado: texto(f.Estado).slice(0, 80) || null,
    });
  }
  if (!documentos.size) {
    const otra = [...ajenas][0];
    throw new ErrorContable(400, otra ? `Este reporte es de otra empresa (NIT ${otra}); este cliente tiene el NIT ${nitEmpresa}.` : "El reporte no trae documentos.");
  }
  if (ajenas.size) problemas.push({ fila: null, mensaje: "Algunas filas no corresponden al NIT del cliente y se ignoraron." });
  return { documentos: [...documentos.values()], problemas };
}

export async function cargarReporte(req, res) {
  const filas = req.body?.filas;
  if (!Array.isArray(filas) || !filas.length || !filas.every((f) => f && typeof f === "object")) {
    throw new ErrorContable(400, "El archivo no tiene filas.");
  }
  if (filas.length > MAX_FILAS) throw new ErrorContable(400, "Son demasiados documentos; carga el reporte por meses.");
  const nit = nitDeEmpresa(req.empresa);
  if (!nit) throw new ErrorContable(400, "Este cliente no tiene NIT registrado; sin él no se puede saber qué es compra y qué es venta.");
  const { documentos, problemas } = leerReporte(filas, nit);

  const resultado = await conTransaccion(async (tx) => {
    const { rows: antes } = await tx.query("SELECT COUNT(*)::int AS n FROM contab_dian_documentos WHERE cliente_id = $1", [req.empresa.id]);
    for (const d of documentos) {
      await tx.query(
        `INSERT INTO contab_dian_documentos
           (cliente_id, cufe, tipo, grupo, prefijo, folio, fecha, tercero_documento, tercero_nombre, forma_pago, medio_pago,
            iva, consumo, otros, total, estado_dian, cargado_por)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         ON CONFLICT (cliente_id, cufe) DO UPDATE SET estado_dian = EXCLUDED.estado_dian`,
        [req.empresa.id, d.cufe, d.tipo, d.grupo, d.prefijo, d.folio, d.fecha, d.tercero, d.nombre, d.formaPago, d.medioPago,
          aDecimal(d.iva), aDecimal(d.consumo), aDecimal(d.otros), aDecimal(d.total), d.estado, req.employee.id]
      );
    }
    const { rows: despues } = await tx.query("SELECT COUNT(*)::int AS n FROM contab_dian_documentos WHERE cliente_id = $1", [req.empresa.id]);
    await registrarEvento(tx, req.empresa.id, null, req.employee.id, "dian_cargado", `${texto(req.body.archivoNombre).slice(0, 120)}: ${documentos.length} documentos`);
    const nuevos = despues[0].n - antes[0].n;
    return { nuevos, repetidos: documentos.length - nuevos };
  });
  res.status(201).json({ ...resultado, meses: [...new Set(documentos.map((d) => d.fecha.slice(0, 7)))].sort(), problemas: problemas.slice(0, 50) });
}

/** Todo lo registrado, agrupado por comprobante. */
async function cargarComprobantes(db, clienteId) {
  const { rows } = await db.query(
    `SELECT k.id, k.tipo, k.numero, k.estado, k.documento, k.reversado_por, k.reversa_de, k.fuente_codigo, k.fuente_nombre,
            to_char(k.fecha, 'YYYY-MM-DD') AS fecha, COALESCE(m.descripcion, k.descripcion) AS descripcion,
            c.codigo, c.nombre AS cuenta_nombre, t.documento AS tercero, m.documento_ref, m.debito, m.credito, m.valor_base
     FROM contab_comprobantes k
     JOIN contab_movimientos m ON m.comprobante_id = k.id
     JOIN contab_cuentas c ON c.id = m.cuenta_id
     LEFT JOIN contab_terceros t ON t.id = m.tercero_id
     WHERE k.cliente_id = $1 AND k.tipo <> 'SI'
     ORDER BY k.fecha, k.id, m.linea`,
    [clienteId]
  );
  const comprobantes = new Map();
  for (const r of rows) {
    let k = comprobantes.get(r.id);
    if (!k) {
      const nombre = r.fuente_codigo ? `${r.fuente_codigo}-${r.documento}` : r.numero === null ? `${r.tipo} sin número` : `${r.tipo}-${r.numero}`;
      k = {
        id: r.id, tipo: r.tipo, fecha: r.fecha, estado: r.estado, documento: soloDigitos(r.documento), referencia: nombre,
        anulado: r.reversado_por !== null || r.reversa_de !== null,
        fuente: r.fuente_codigo ? { codigo: r.fuente_codigo, nombre: r.fuente_nombre ?? "" } : null,
        lineas: [],
      };
      comprobantes.set(r.id, k);
    }
    k.lineas.push({
      codigo: r.codigo, nombre: r.cuenta_nombre, tercero: r.tercero, descripcion: r.descripcion,
      documentoRef: soloDigitos(r.documento_ref),
      debito: aCentavos(r.debito), credito: aCentavos(r.credito), valorBase: aCentavos(r.valor_base),
    });
  }
  return [...comprobantes.values()].filter((k) => !k.anulado);
}

// Una causación toca ingresos, gastos, costos, inventarios o activos. Los
// pagos y recaudos no cuentan, aunque lleven ajustes al peso en esas cuentas.
const esCausacion = (k) =>
  k.tipo !== "RC" && k.tipo !== "CE" && !/recibo|egreso|banc|traslado/i.test(k.fuente?.nombre ?? "") &&
  k.lineas.some((l) => /^(4|5|6|14|15)/.test(l.codigo));

/** Relaciona cada documento con el comprobante donde ya quedó registrado. */
export function conciliar(documentos, comprobantes) {
  const causaciones = comprobantes.filter(esCausacion);
  const porTercero = new Map();
  for (const k of causaciones) {
    for (const t of new Set(k.lineas.map((l) => l.tercero).filter(Boolean))) {
      if (!porTercero.has(t)) porTercero.set(t, []);
      porTercero.get(t).push(k);
    }
  }
  const usados = new Set();
  const enlaces = new Map();
  const candidatos = (d) => (porTercero.get(d.tercero) ?? []).filter((k) => d.clase === "nomina" || !usados.has(k.id));
  const enlazar = (d, k) => {
    enlaces.set(d.id, k);
    usados.add(k.id);
  };
  const pendientes = documentos.filter((d) => d.clase !== "evento");
  for (const d of pendientes) {
    if (d.comprobanteId) {
      const k = comprobantes.find((x) => x.id === d.comprobanteId);
      if (k) enlazar(d, k);
    }
  }
  // Primero por el número del comprobante, luego por la referencia de sus
  // líneas, y por último por valor, siempre con lo que quede libre.
  const porNumero = [
    (k, d, coincide) => coincide(k.documento),
    (k, d, coincide) => k.lineas.some((l) => l.tercero === d.tercero && coincide(l.documentoRef)),
  ];
  for (const criterio of porNumero) {
    for (const d of pendientes) {
      const folio = soloDigitos(d.folio);
      if (enlaces.has(d.id) || d.clase === "nomina" || !folio) continue;
      const coincide = (n) => n !== "" && (n === folio || (n.length >= 5 && folio.endsWith(n)));
      const k = candidatos(d).find((x) => criterio(x, d, coincide));
      if (k) enlazar(d, k);
    }
  }
  for (const d of pendientes) {
    if (enlaces.has(d.id)) continue;
    const mes = d.fecha.slice(0, 7);
    const k = candidatos(d).find((x) => {
      if (x.fecha.slice(0, 7) !== mes) return false;
      const propias = x.lineas.filter((l) => l.tercero === d.tercero);
      if (d.clase === "nomina") {
        const neto = propias.filter((l) => l.codigo.startsWith("2505")).reduce((s, l) => s + l.credito - l.debito, 0);
        return Math.abs(neto - d.total) <= 100;
      }
      return propias.some((l) => /^(13|22|23)/.test(l.codigo) && Math.abs(Math.max(l.debito, l.credito) - d.total) <= 100);
    });
    if (k) enlazar(d, k);
  }
  return enlaces;
}

// Pagos, recaudos y ajustes no enseñan cómo se causa un documento.
const NO_ENSENA = /recibo|egreso|banc|traslado|provisi|depreci|nota/i;

export function memoriaDe(comprobantes, cuentas) {
  const historial = [];
  const nominas = [];
  for (const k of comprobantes) {
    if (k.estado !== "contabilizado") continue;
    const esNomina = k.lineas.some((l) => l.codigo.startsWith("2505") && l.credito > 0) && k.lineas.some((l) => l.codigo.startsWith("5105"));
    for (const tercero of new Set(k.lineas.map((l) => l.tercero).filter(Boolean))) {
      // Las líneas sin tercero pertenecen al comprobante si este tiene uno solo.
      const unico = new Set(k.lineas.map((l) => l.tercero).filter(Boolean)).size === 1;
      const lineas = k.lineas.filter((l) => l.tercero === tercero || (unico && !l.tercero));
      const base = { fecha: k.fecha, referencia: k.referencia, tercero, fuente: k.fuente, lineas };
      if (esNomina) nominas.push(base);
      else if (NO_ENSENA.test(k.fuente?.nombre ?? "")) continue;
      else historial.push({ ...base, clase: lineas.some((l) => l.codigo.startsWith("41") && l.credito > 0) ? "venta" : "compra" });
    }
  }
  return { memoria: aprender(historial, cuentas), nominas };
}

/**
 * El IVA por tarifa de la factura, cuadrado con el del reporte de la DIAN. Si
 * difieren en más de dos pesos no se usa y se avisa.
 */
function desgloseDelDocumento(desglose, iva) {
  if (!desglose) return { desglose: null };
  const suma = desglose.iva.reduce((s, t) => s + t.valor, 0);
  if (Math.abs(suma - iva) > 200) return { desglose: null, facturaNoCoincide: true };
  const tarifas = desglose.iva.map((t) => ({ ...t }));
  // La diferencia de redondeo va a la tarifa de mayor valor.
  const mayor = [...tarifas].sort((a, b) => b.valor - a.valor)[0];
  if (mayor) mayor.valor += iva - suma;
  return { desglose: { iva: tarifas, sinIva: desglose.sinIva } };
}

async function leerDocumentos(db, clienteId) {
  const { rows } = await db.query(
    `SELECT d.*, to_char(d.fecha, 'YYYY-MM-DD') AS fecha_txt, f.desglose, (f.desglose IS NOT NULL AND f.xml_key IS NULL AND f.iva_manual_en IS NULL) AS desglose_pdf,
            (f.iva_manual_en IS NOT NULL) AS desglose_manual
     FROM contab_dian_documentos d
     LEFT JOIN contab_facturas f ON f.cliente_id = d.cliente_id AND f.cufe = lower(d.cufe)
     WHERE d.cliente_id = $1 ORDER BY d.fecha, d.id`,
    [clienteId]
  );
  return rows.map((r) => ({
    id: r.id,
    cufe: r.cufe,
    tipo: r.tipo,
    grupo: r.grupo,
    clase: claseDe(r.tipo, r.grupo),
    prefijo: r.prefijo ?? "",
    folio: r.folio ?? "",
    fecha: r.fecha_txt,
    tercero: r.tercero_documento,
    nombre: r.tercero_nombre,
    formaPago: r.forma_pago ?? "",
    iva: aCentavos(r.iva),
    consumo: aCentavos(r.consumo),
    otros: aCentavos(r.otros),
    total: aCentavos(r.total),
    ...desgloseDelDocumento(r.desglose, aCentavos(r.iva)),
    delPdf: r.desglose_pdf === true,
    aMano: r.desglose_manual === true,
    omitido: r.omitido,
    comprobanteId: r.comprobante_id,
  }));
}

async function analizarCliente(db, clienteId) {
  const [documentos, comprobantes, cuentas] = [
    await leerDocumentos(db, clienteId),
    await cargarComprobantes(db, clienteId),
    await cargarCuentas(db, clienteId),
  ];
  return { documentos, enlaces: conciliar(documentos, comprobantes), cuentas, ...memoriaDe(comprobantes, cuentas) };
}

function proponerDocumento(d, contexto, cuentaElegida) {
  if (d.clase === "nomina") return proponerNomina(d, contexto.nominas);
  if (d.clase === "otro") return { motivo: "Tipo de documento sin propuesta automática: causar manualmente." };
  const propuesta = proponer({ ...d, documento: `${d.prefijo}${d.folio}` }, contexto.memoria, cuentaElegida);
  if (!propuesta.motivo && d.clase === "soporte") propuesta.fuente = SOPORTE;
  if (!propuesta.motivo && d.clase.startsWith("nota_")) propuesta.fuente = null;
  return propuesta;
}

function avisosDelDocumento(d, eventos) {
  const avisos = [];
  if (d.facturaNoCoincide) avisos.push("El IVA de la factura subida no coincide con el de la DIAN: revisar.");
  if (d.delPdf && d.desglose) avisos.push("IVA por tarifa leído del PDF: confirmar contra la factura.");
  // El reporte no dice a qué factura responde cada evento: se cruza por proveedor y fecha.
  if (d.clase === "compra" && d.formaPago === "2" && !eventos.some((e) => e.tercero === d.tercero && e.fecha >= d.fecha)) {
    avisos.push("Compra a crédito sin acuse en los reportes cargados.");
  }
  if (d.otros) avisos.push("Trae otros impuestos o retenciones: revisar.");
  return avisos;
}

/** Todos los documentos guardados, para saber de cuál es un PDF que se sube. */
export async function documentosConocidos(req, res) {
  const { rows } = await getPool().query(
    `SELECT cufe, tipo, grupo, prefijo, folio, to_char(fecha, 'YYYY-MM-DD') AS fecha, tercero_documento, tercero_nombre, iva, consumo, total
     FROM contab_dian_documentos WHERE cliente_id = $1 ORDER BY fecha DESC, id DESC LIMIT $2`,
    [req.empresa.id, MAX_FILAS]
  );
  res.json({
    documentos: rows.flatMap((r) => {
      const clase = claseDe(r.tipo, r.grupo);
      if (clase === "evento" || clase === "nomina") return [];
      return [
        {
          cufe: r.cufe, referencia: `${r.prefijo ?? ""}${r.folio ?? ""}`, fecha: r.fecha, tercero: r.tercero_documento, nombre: r.tercero_nombre,
          emitida: ["venta", "nota_venta", "soporte"].includes(clase), nota: clase.startsWith("nota_"),
          iva: aCentavos(r.iva), consumo: aCentavos(r.consumo), total: aCentavos(r.total),
        },
      ];
    }),
  });
}

export async function listarDocumentos(req, res) {
  const db = getPool();
  const contexto = await analizarCliente(db, req.empresa.id);
  const meses = [...new Set(contexto.documentos.map((d) => d.fecha.slice(0, 7)))].sort().reverse();
  const mes = meses.includes(req.query.mes) ? req.query.mes : meses[0];
  const eventos = contexto.documentos.filter((d) => d.clase === "evento");
  const delMes = contexto.documentos.filter((d) => d.fecha.slice(0, 7) === mes);
  const nombres = new Map(contexto.cuentas.map((c) => [c.codigo, c.nombre]));
  const documentos = delMes
    .filter((d) => d.clase !== "evento")
    .map((d) => {
      const k = contexto.enlaces.get(d.id);
      const estado = k ? (k.estado === "contabilizado" ? "causado" : "en_revision") : d.omitido ? "omitido" : "pendiente";
      const p = estado === "pendiente" ? proponerDocumento(d, contexto, null) : null;
      return {
        id: String(d.id),
        clase: d.clase,
        fecha: d.fecha,
        documento: `${d.prefijo}${d.folio}`,
        tercero: d.tercero,
        nombre: d.nombre,
        iva: d.iva / 100,
        conFactura: d.desglose !== null,
        delPdf: d.delPdf && d.desglose !== null,
        aMano: d.aMano && d.desglose !== null,
        tarifas: d.iva > 0 ? (ivaPorTarifa(d)?.map((t) => ({ tarifa: t.tarifa, base: t.base / 100, valor: t.valor / 100 })) ?? null) : [],
        consumo: d.consumo / 100,
        total: d.total / 100,
        estado,
        comprobante: k ? { id: String(k.id), referencia: k.referencia } : null,
        avisos: [...(estado === "pendiente" ? avisosDelDocumento(d, eventos) : []), ...(p?.avisos ?? [])],
        motivo: p?.motivo ?? null,
        propuesta: p?.lineas
          ? {
              origen: p.origen,
              lineas: p.lineas.map((l) => ({ codigo: l.codigo, nombre: nombres.get(l.codigo) ?? "", debito: l.debito / 100, credito: l.credito / 100 })),
            }
          : null,
      };
    });
  res.json({ meses, mes: mes ?? null, documentos, eventos: delMes.length - documentos.length });
}

export async function omitirDocumento(req, res) {
  const { rows } = await getPool().query(
    "UPDATE contab_dian_documentos SET omitido = $3 WHERE id = $1 AND cliente_id = $2 RETURNING id",
    [Number(req.params.id) || 0, req.empresa.id, req.body?.omitido === true]
  );
  if (!rows[0]) throw new ErrorContable(404, "Documento no encontrado.");
  res.json({ ok: true });
}

async function asegurarTercero(tx, req, d) {
  const dv = /^[89]\d{8}$/.test(d.tercero) ? digitoVerificacion(d.tercero) : null;
  await tx.query(
    `INSERT INTO contab_terceros (cliente_id, tipo_documento, documento, dv, nombre, creado_por)
     VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (cliente_id, documento) DO NOTHING`,
    [req.empresa.id, dv === null ? "OTRO" : "NIT", d.tercero, dv, d.nombre, req.employee.id]
  );
  const { rows } = await tx.query("SELECT id FROM contab_terceros WHERE cliente_id = $1 AND documento = $2", [req.empresa.id, d.tercero]);
  return rows[0].id;
}

/** Crea los comprobantes de los documentos elegidos y los deja en revisión. */
export async function causarDocumentos(req, res) {
  const pedidos = req.body?.documentos;
  if (!Array.isArray(pedidos) || !pedidos.length || pedidos.length > 500) throw new ErrorContable(400, "Elige los documentos que vas a causar.");

  const resultado = await conTransaccion(async (tx) => {
    // El mismo candado que las importaciones: nadie causa dos veces lo mismo.
    await tx.query("SELECT pg_advisory_xact_lock($1, $2)", [7701, req.empresa.id]);
    const contexto = await analizarCliente(tx, req.empresa.id);
    const cuentas = new Map(contexto.cuentas.map((c) => [c.codigo, c]));
    const { rows: saldos } = await tx.query(
      "SELECT to_char(MIN(fecha), 'YYYY-MM-DD') AS fecha FROM contab_comprobantes WHERE cliente_id = $1 AND tipo = 'SI' AND estado = 'contabilizado'",
      [req.empresa.id]
    );
    const creados = [];
    const rechazados = [];
    for (const pedido of pedidos) {
      const d = contexto.documentos.find((x) => x.id === Number(pedido?.id) && x.clase !== "evento");
      if (!d) continue;
      const nombre = `${d.prefijo}${d.folio} · ${d.nombre}`;
      const rechazar = (motivo) => rechazados.push({ id: String(d.id), documento: nombre, motivo });
      if (contexto.enlaces.has(d.id)) {
        rechazar("Ya está registrado.");
        continue;
      }
      if (saldos[0].fecha && d.fecha <= saldos[0].fecha) {
        rechazar(`Es anterior a los saldos iniciales (${saldos[0].fecha}).`);
        continue;
      }
      let cuentaElegida = null;
      if (pedido.cuenta) {
        const c = cuentas.get(texto(pedido.cuenta));
        if (!c || !c.esMovimiento || !c.activa) {
          rechazar(`La cuenta ${texto(pedido.cuenta)} no existe o tiene subcuentas.`);
          continue;
        }
        cuentaElegida = c.codigo;
      }
      const p = proponerDocumento(d, contexto, cuentaElegida);
      if (p.motivo) {
        rechazar(p.motivo);
        continue;
      }
      const invalida = p.lineas.find((l) => !cuentas.get(l.codigo)?.esMovimiento || !cuentas.get(l.codigo)?.activa);
      if (invalida) {
        rechazar(`La cuenta ${invalida.codigo} ya no admite movimientos.`);
        continue;
      }
      const terceroId = await asegurarTercero(tx, req, d);
      const clase = FUENTE_POR_CLASE[d.clase];
      const fuente = p.fuente ?? clase;
      const documento = soloDigitos(d.folio).slice(-9).padStart(9, "0");
      const { rows } = await tx.query(
        `INSERT INTO contab_comprobantes
           (cliente_id, tipo, fecha, descripcion, referencia, estado, creado_por, fuente_codigo, fuente_nombre, documento)
         VALUES ($1,$2,$3,$4,$5,'por_revisar',$6,$7,$8,$9) RETURNING id`,
        [req.empresa.id, clase.tipo, d.fecha, p.detalle.slice(0, 300), `${d.prefijo}${d.folio}`.slice(0, 60), req.employee.id,
          fuente.codigo, fuente.nombre, documento]
      );
      const comprobanteId = rows[0].id;
      await guardarLineas(
        tx,
        comprobanteId,
        p.lineas.map((l) => ({
          cuentaId: cuentas.get(l.codigo).id,
          terceroId,
          descripcion: p.detalle.slice(0, 300),
          documentoRef: documento,
          centroCosto: null,
          debito: l.debito,
          credito: l.credito,
          valorBase: l.valorBase,
        }))
      );
      await tx.query("UPDATE contab_dian_documentos SET comprobante_id = $2, omitido = false WHERE id = $1", [d.id, comprobanteId]);
      await registrarEvento(tx, req.empresa.id, comprobanteId, req.employee.id, "creado", `Desde la DIAN: ${nombre}. ${p.origen}`.slice(0, 300));
      contexto.enlaces.set(d.id, { id: comprobanteId });
      creados.push(String(comprobanteId));
    }
    return { creados, rechazados };
  });
  res.status(201).json(resultado);
}
