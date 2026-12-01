// Cuadro de clasificación del archivo de cada cliente: área → tipo documental.
// Es la única fuente: la pantalla y el expediente descargado salen de aquí.
// Los permanentes acompañan al cliente; los demás se ordenan por año y mes.

const area = (codigo, id, nombre, tipos, extra = {}) => ({ codigo, id, nombre, permanente: false, reservada: false, ...extra, tipos });

export const AREAS = [
  area("01", "legal", "Datos del cliente y legales", {
    rut: "RUT",
    camara: "Cámara de comercio",
    representante: "Documento del representante legal",
    estatutos: "Constitución, estatutos y actas",
    rub: "Beneficiarios finales (RUB)",
    resoluciones: "Resoluciones de facturación",
    cert_bancaria: "Certificaciones bancarias",
    legal_otro: "Otros documentos legales",
  }, { permanente: true }),
  // Revela honorarios: solo gerencia y líderes de equipo.
  area("02", "contrato", "Contrato con la firma", { contrato: "Contrato y otrosíes", propuesta: "Propuesta y honorarios" }, { permanente: true, reservada: true }),
  area("03", "contabilidad", "Contabilidad", {
    comprobantes: "Comprobantes y soportes",
    libros: "Libros oficiales",
    notas_contables: "Notas y ajustes",
    cierres: "Cierres",
    activos: "Activos fijos",
    importacion: "Archivos importados",
  }),
  area("04", "ventas", "Ventas e ingresos", {
    factura_venta: "Facturas de venta",
    nota_venta: "Notas emitidas",
    recibo_caja: "Recibos de caja",
    ventas_otro: "Otros de ventas",
  }),
  area("05", "compras", "Compras y gastos", {
    factura_compra: "Facturas de compra",
    documento_soporte: "Documentos soporte y cuentas de cobro",
    nota_compra: "Notas recibidas",
    egreso: "Comprobantes de egreso y pagos",
  }),
  area("06", "bancos", "Bancos y tesorería", {
    extracto: "Extractos bancarios",
    conciliacion: "Conciliaciones",
    creditos: "Créditos y obligaciones financieras",
  }),
  area("07", "nomina", "Nómina y seguridad social", {
    nomina: "Nómina y nómina electrónica",
    pila: "Planillas de seguridad social",
    laboral: "Contratos y novedades laborales",
    prestaciones: "Prestaciones y liquidaciones",
  }),
  area("08", "nacionales", "Impuestos nacionales", {
    retencion: "Retención en la fuente",
    iva: "IVA",
    renta: "Renta",
    consumo: "Impuesto al consumo",
    simple: "Régimen simple",
    patrimonio: "Patrimonio",
    nacional_otro: "Otros impuestos nacionales",
  }),
  area("09", "municipales", "Impuestos municipales", { ica: "Industria y comercio (ICA)", reteica: "Retención de ICA", municipal_otro: "Otros municipales" }),
  area("10", "exogena", "Exógena y certificados", { exogena: "Información exógena", certificados: "Certificados tributarios" }),
  area("11", "informes", "Estados financieros e informes", {
    estados: "Estados financieros",
    informe: "Informes de la plataforma",
    gestion: "Informes de gestión",
  }),
  area("12", "dian", "DIAN y entidades", {
    token_dian: "Token DIAN",
    requerimiento: "Requerimientos y respuestas",
    entidades: "Otras entidades de control",
  }),
  area("99", "otros", "Otros", { tarea: "Archivos de tareas", otro: "Sin clasificar" }),
];

/** tipo → { id, nombre, area } */
export const TIPOS = new Map(AREAS.flatMap((a) => Object.entries(a.tipos).map(([id, nombre]) => [id, { id, nombre, area: a }])));

const llano = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const POR_OBLIGACION = [
  [/exogena/, "exogena"],
  [/ret\w*[ .-]*ica\b|retencion.*(ica\b|industria)/, "reteica"],
  [/retencion/, "retencion"],
  [/\biva\b/, "iva"],
  [/\bica\b|industria y comercio/, "ica"],
  [/\brenta\b|conciliacion fiscal/, "renta"],
  [/consumo/, "consumo"],
  [/simple/, "simple"],
  [/patrimonio/, "patrimonio"],
  [/planilla|seguridad social/, "pila"],
  [/nomina/, "nomina"],
  [/\brub\b|beneficiarios/, "rub"],
  [/mercantil|camara|\brup\b/, "camara"],
  [/supersociedades|superintendencia/, "entidades"],
];

/** Dónde se archiva el soporte de una obligación, según su nombre. */
export function tipoDeObligacion(nombre) {
  const t = llano(nombre);
  return POR_OBLIGACION.find(([re]) => re.test(t))?.[1] ?? "nacional_otro";
}

export function tipoDeFactura(emitida, tipo) {
  if (tipo === "factura") return emitida ? "factura_venta" : "factura_compra";
  return emitida ? "nota_venta" : "nota_compra";
}

/** Quita lo que ningún sistema de archivos admite y acorta, conservando la extensión. */
export function nombreSeguro(texto, maximo = 100) {
  const limpio = String(texto ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[. ]+|[. ]+$/g, "");
  if (limpio.length <= maximo) return limpio || "archivo";
  const extension = limpio.match(/\.[A-Za-z0-9]{1,5}$/)?.[0] ?? "";
  return limpio.slice(0, maximo - extension.length).trimEnd() + extension;
}

export const periodoDe = (anio, mes) => (anio ? `${anio}${mes ? `-${String(mes).padStart(2, "0")}` : ""}` : "");

/** NIT_PERIODO_TIPO_nombre original: el mismo patrón para todo lo que sale del archivo. */
export function nombreNormalizado({ nit, anio, mes, tipo, original }) {
  const numero = String(nit ?? "").replace(/[\s.]/g, "").split("-")[0];
  const clase = TIPOS.get(tipo)?.nombre ?? "Documento";
  const partes = [numero, periodoDe(anio, mes), clase.replace(/ /g, "-"), original].filter(Boolean);
  return nombreSeguro(partes.join("_"), 140);
}
