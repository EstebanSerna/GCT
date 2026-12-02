// Importar el historial del cronograma de trabajo en Excel a la bitácora.
// Solo gerencia. Primero se simula (no escribe nada); al aplicar, cada fila
// queda marcada como importada y se puede volver a correr sin duplicar.
import { getPool } from "./db.mjs";
import { fechaValida, hoyBogota } from "./fechas.mjs";
import { CATEGORIAS, TIPOS } from "./bitacora.mjs";
import { esGerencia } from "./roles.mjs";

const MAX_FILAS = 800;
const PALABRAS_VACIAS = new Set(["sas", "s", "a", "ltda", "sa", "y", "e", "de", "del", "la", "el", "los", "las", "cia", "ph", "eu", "co", "sociedad"]);

const sinTildes = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Letras y números, sin tildes ni razón social: «D´Ferias y Eventos SAS» → «dferias eventos». */
export function normalizarEmpresa(texto) {
  return sinTildes(texto)
    .replace(/[´'`’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((p) => p && !PALABRAS_VACIAS.has(p))
    .join(" ");
}

function distancia(a, b) {
  if (a === b) return 0;
  const fila = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let anterior = fila[0];
    fila[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const guardado = fila[j];
      fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, anterior + (a[i - 1] === b[j - 1] ? 0 : 1));
      anterior = guardado;
    }
  }
  return fila[b.length];
}

const parecido = (a, b) => (a || b ? 1 - distancia(a, b) / Math.max(a.length, b.length) : 0);

/** Qué tan probable es que «escrito» sea el cliente «oficial» (0 a 1). */
export function puntaje(escrito, oficial) {
  const a = normalizarEmpresa(escrito);
  const b = normalizarEmpresa(oficial);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ta = a.split(" ");
  const tb = b.split(" ");
  // Todas las palabras de lo escrito están en el nombre oficial (o al revés): «gomez» → «Gomez Gonzalez».
  const dentro = (x, y) => x.every((t) => y.some((u) => u === t || (t.length > 3 && parecido(t, u) >= 0.8)));
  let mejor = parecido(a.replace(/ /g, ""), b.replace(/ /g, ""));
  // «D ferias» y «Dferias»: escritas con o sin espacio, una dentro de la otra.
  const ca = a.replace(/ /g, "");
  const cb = b.replace(/ /g, "");
  if (Math.min(ca.length, cb.length) >= 4 && (cb.includes(ca) || ca.includes(cb))) mejor = Math.max(mejor, 0.85);
  if (dentro(ta, tb) || dentro(tb, ta)) mejor = Math.max(mejor, ta.length === 1 || tb.length === 1 ? 0.85 : 0.92);
  return mejor;
}

/** Trabajo interno de GCT: no es de un cliente. */
function categoriaInterna(texto) {
  const t = sinTildes(texto).trim();
  if (!t) return "otro";
  if (/^(gct|gerencia|yesica|oficina|interno)/.test(t)) return "gct";
  if (/^(clientes?|chats?|clientes? y chats?)$|^atencion/.test(t)) return "atencion";
  if (/^capacitacion/.test(t)) return "capacitacion";
  return null;
}

/** Tipo de trabajo según lo que dice la descripción. */
export function inferirTipo(descripcion, categoria) {
  const t = sinTildes(descripcion);
  const reglas = [
    ["nomina", /nomin/],
    ["seguridad_social", /seguridad social|segurdad|planilla|\bss\b|\bpila\b|\bsoi\b/],
    ["retencion", /retencion|retefuente|\brte\b/],
    ["iva", /\biva\b/],
    ["municipal", /\bica\b|reteica|municipal|industria y comercio/],
    ["exogena", /exogena/],
    ["renta", /\brenta\b/],
    ["conciliacion", /concilia/],
    ["facturacion", /factur|nota credito|documento soporte|\bds\b|\btoken\b/],
    ["informes", /informe|estados financieros|balance|\bnotas\b/],
    ["contabilizacion", /digit|contabiliz|causaci|cuasaci|egreso|ingreso|asiento|registro|causar|libro/],
    ["requerimientos", /\bdian\b|requerimiento|\bcita\b|emplazamiento/],
    ["documentos", /archiv|escane|scan|papeleria|extracto|\brut\b|camara de comercio|certificado|firma/],
    ["atencion", /chat|correo|llamad|whatsapp|atencion|mensaje/],
    ["capacitacion", /capacitaci|curso|taller/],
  ];
  for (const [tipo, patron] of reglas) if (patron.test(t)) return tipo;
  return categoria === "gct" ? "interno" : "otro";
}

const horaTexto = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const instante = (fecha, min) => new Date(`${fecha}T${horaTexto(min)}:00-05:00`);

async function clientesActivos(db) {
  const { rows } = await db.query("SELECT id, nombre FROM clientes WHERE retirado_en IS NULL ORDER BY nombre");
  return rows;
}

/** Para cada empresa escrita en el Excel, el cliente más parecido (o trabajo interno). */
function sugerir(textos, clientes) {
  return textos.map((texto) => {
    const interna = categoriaInterna(texto);
    if (interna && interna !== "otro") return { texto, categoria: interna, confianza: 1 };
    let mejor = null;
    for (const c of clientes) {
      const p = puntaje(texto, c.nombre);
      if (!mejor || p > mejor.p) mejor = { c, p };
    }
    if (mejor && mejor.p >= 0.75) return { texto, clienteId: String(mejor.c.id), nombre: mejor.c.nombre, confianza: Math.round(mejor.p * 100) / 100 };
    return { texto, categoria: "otro", confianza: 0, mejorOpcion: mejor && mejor.p >= 0.5 ? { clienteId: String(mejor.c.id), nombre: mejor.c.nombre } : null };
  });
}

function limpiarFila(f) {
  if (!f || typeof f !== "object") return null;
  const ini = Number(f.ini);
  const fin = Number(f.fin);
  if (!fechaValida(f.fecha) || f.fecha < "2025-01-01" || f.fecha > hoyBogota()) return null;
  if (!Number.isInteger(ini) || !Number.isInteger(fin) || ini < 0 || fin > 1439 || fin <= ini || fin - ini > 14 * 60) return null;
  const tarea = String(f.tarea ?? "").trim().slice(0, 1000);
  if (tarea.length < 2) return null;
  return {
    fecha: f.fecha,
    ini,
    fin,
    tarea,
    empresa: String(f.empresa ?? "").trim().slice(0, 200),
    pend: Array.isArray(f.pend) ? f.pend.map((x) => String(x).trim().slice(0, 200)).filter(Boolean).slice(0, 4) : [],
    fila: Number(f.fila) || null,
    hoja: String(f.hoja ?? "").slice(0, 60),
  };
}

/**
 * POST /api/bitacora/importar
 *  { accion: "sugerir", empresas: [texto] }                        → cuentas y empresas sugeridas
 *  { accion: "importar", personaId, filas, empresas: {texto: {clienteId|categoria}}, simular }
 */
export async function importarHandler(req, res) {
  if (!esGerencia(req.employee)) {
    res.status(403).json({ error: "Importar el historial es solo para la gerencia." });
    return;
  }
  const db = getPool();
  const cuerpo = req.body ?? {};

  if (cuerpo.accion === "sugerir") {
    const textos = [...new Set((Array.isArray(cuerpo.empresas) ? cuerpo.empresas : []).map((t) => String(t).trim().toLowerCase()).slice(0, 600))];
    const { rows: cuentas } = await db.query("SELECT id, nombre, rol FROM employees WHERE activo = true AND rol IS NOT NULL ORDER BY nombre");
    const clientes = await clientesActivos(db);
    res.json({
      cuentas: cuentas.map((c) => ({ id: c.id, nombre: c.nombre, rol: c.rol })),
      clientes: clientes.map((c) => ({ id: String(c.id), nombre: c.nombre })),
      categorias: Object.entries(CATEGORIAS).map(([id, nombre]) => ({ id, nombre })),
      sugerencias: sugerir(textos, clientes),
    });
    return;
  }

  if (cuerpo.accion !== "importar") {
    res.status(400).json({ error: "Acción no válida." });
    return;
  }
  const { rows: personas } = await db.query("SELECT id, nombre FROM employees WHERE id = $1 AND activo = true AND rol IS NOT NULL", [Number(cuerpo.personaId) || 0]);
  if (!personas[0]) {
    res.status(400).json({ error: "Elige a qué cuenta pertenece este historial." });
    return;
  }
  if (!Array.isArray(cuerpo.filas) || cuerpo.filas.length === 0 || cuerpo.filas.length > MAX_FILAS) {
    res.status(400).json({ error: `Envía entre 1 y ${MAX_FILAS} actividades por vez.` });
    return;
  }
  const filas = [];
  let invalidas = 0;
  for (const f of cuerpo.filas) {
    const l = limpiarFila(f);
    if (l) filas.push(l);
    else invalidas += 1;
  }
  const clientes = new Set((await clientesActivos(db)).map((c) => String(c.id)));
  const asignadas = cuerpo.empresas && typeof cuerpo.empresas === "object" ? cuerpo.empresas : {};

  // Lo que ya tiene esa persona en esas fechas, para no duplicar ni cruzar.
  const fechas = filas.map((f) => f.fecha).sort();
  const { rows: existentes } = await db.query(
    `SELECT inicio_en, COALESCE(fin_en, now()) AS fin_en FROM bitacora
     WHERE employee_id = $1 AND anulada_en IS NULL AND fecha BETWEEN $2::date AND $3::date`,
    [personas[0].id, fechas[0] ?? hoyBogota(), fechas.at(-1) ?? hoyBogota()]
  );
  const ocupado = existentes.map((e) => [e.inicio_en.getTime(), e.fin_en.getTime()]);
  const duplicadas = new Set(existentes.map((e) => `${e.inicio_en.getTime()}|${e.fin_en.getTime()}`));

  const aInsertar = [];
  let repetidas = 0;
  let cruzadas = 0;
  let aOtro = 0;
  const porTipo = {};
  for (const f of filas.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.ini - b.ini)) {
    const inicio = instante(f.fecha, f.ini);
    const fin = instante(f.fecha, f.fin);
    if (duplicadas.has(`${inicio.getTime()}|${fin.getTime()}`)) {
      repetidas += 1;
      continue;
    }
    if (ocupado.some(([a, b]) => inicio.getTime() < b && fin.getTime() > a)) {
      cruzadas += 1;
      continue;
    }
    ocupado.push([inicio.getTime(), fin.getTime()]);
    const dest = asignadas[f.empresa.toLowerCase()] ?? {};
    let cliente = null;
    let categoria = null;
    if (dest.clienteId && clientes.has(String(dest.clienteId))) cliente = Number(dest.clienteId);
    else if (dest.categoria && Object.hasOwn(CATEGORIAS, dest.categoria)) categoria = dest.categoria;
    else categoria = categoriaInterna(f.empresa) ?? "otro";
    let descripcion = f.tarea;
    // Sin cliente reconocido, se conserva cómo se llamaba en el Excel.
    if (!cliente && categoria === "otro" && f.empresa) {
      descripcion = `[Empresa en el Excel: ${f.empresa}] ${descripcion}`;
      aOtro += 1;
    }
    const pendiente = f.pend.some((p) => /pendiente|proceso/i.test(p));
    const notas = f.pend.filter((p) => !/^ok$/i.test(p) && !/pendiente|proceso/i.test(p));
    if (notas.length) descripcion += ` (Nota: ${notas.join("; ")})`;
    const tipo = inferirTipo(f.tarea, categoria);
    porTipo[tipo] = (porTipo[tipo] ?? 0) + 1;
    aInsertar.push({
      fecha: f.fecha,
      inicio_en: inicio.toISOString(),
      fin_en: fin.toISOString(),
      cliente_id: cliente,
      categoria,
      tipo,
      descripcion: descripcion.slice(0, 1000),
      resultado: pendiente ? "pendiente" : "terminado",
      pendiente_detalle: pendiente ? (f.pend.find((p) => /pendiente|proceso/i.test(p)) ?? "").replace(/^(pendiente|proceso)$/i, "Quedó pendiente (según el Excel)") : null,
      origen: `${f.hoja || "Excel"} fila ${f.fila ?? "?"}`,
    });
  }

  let importadas = 0;
  if (cuerpo.simular !== true && aInsertar.length) {
    const { rows } = await db.query(
      `INSERT INTO bitacora (employee_id, fecha, inicio_en, fin_en, cliente_id, categoria, tipo, descripcion, resultado, pendiente_detalle)
       SELECT $1, x.fecha::date, x.inicio_en::timestamptz, x.fin_en::timestamptz, x.cliente_id, x.categoria, x.tipo, x.descripcion, x.resultado, x.pendiente_detalle
       FROM jsonb_to_recordset($2::jsonb) AS x(fecha text, inicio_en text, fin_en text, cliente_id int, categoria text, tipo text, descripcion text, resultado text, pendiente_detalle text, origen text)
       RETURNING id`,
      [personas[0].id, JSON.stringify(aInsertar)]
    );
    importadas = rows.length;
    // Constancia de dónde salió cada fila, por si hay que deshacer el lote.
    await db.query(
      `INSERT INTO bitacora_cambios (bitacora_id, employee_id, accion, detalle)
       SELECT id, $2, 'importada', 'Historial del Excel (' || $3 || ')' FROM unnest($1::int[]) AS id`,
      [rows.map((r) => r.id), req.employee.id, `lote ${hoyBogota()}`]
    );
  }

  res.json({
    simulado: cuerpo.simular === true,
    persona: personas[0].nombre,
    recibidas: cuerpo.filas.length,
    importables: aInsertar.length,
    importadas,
    invalidas,
    yaEstaban: repetidas,
    cruzanConLoRegistrado: cruzadas,
    aOtraEmpresa: aOtro,
    porTipo: Object.entries(porTipo).map(([id, n]) => ({ id, nombre: TIPOS[id] ?? id, n })),
  });
}

