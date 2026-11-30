// Utilidades puras del módulo contable: sin base de datos ni Express, para
// poder probarlas solas. La plata se maneja SIEMPRE en centavos enteros —
// sumar decimales en punto flotante descuadra balances.

export class ErrorContable extends Error {
  constructor(status, mensaje, detalle) {
    super(mensaje);
    this.status = status;
    this.detalle = detalle;
  }
}

/** Tope por línea: muy por encima de cualquier cifra real y todavía exacto en JS. */
export const MAX_CENTAVOS = 999_999_999_999_999;

export const aCentavos = (valor) => Math.round(Number(valor ?? 0) * 100);
/** Para enviar a una columna NUMERIC(18,2) sin perder precisión. */
export const aDecimal = (centavos) => (centavos / 100).toFixed(2);

export function formatoPesos(centavos) {
  return new Intl.NumberFormat("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(centavos / 100);
}

export const texto = (v) => (v === null || v === undefined ? "" : String(v).replace(/ /g, " ").trim());

export function nombreComparable(v) {
  return texto(v)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[.,]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Código de cuenta: solo dígitos (se quitan puntos, espacios y guiones). */
export function leerCodigo(v) {
  const limpio = texto(v).replace(/[\s.-]/g, "");
  return /^\d{1,20}$/.test(limpio) ? limpio : null;
}

/** Naturaleza habitual según la clase del PUC colombiano. Siempre editable. */
export function naturalezaPorCodigo(codigo) {
  return ["2", "3", "4", "9"].includes(codigo[0]) ? "credito" : "debito";
}

/** Dígito de verificación de un NIT (algoritmo de la DIAN). */
export function digitoVerificacion(nit) {
  const pesos = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
  if (!/^\d{1,15}$/.test(nit)) return null;
  const digitos = nit.split("").reverse();
  const suma = digitos.reduce((acc, d, i) => acc + Number(d) * pesos[i], 0);
  const resto = suma % 11;
  return String(resto > 1 ? 11 - resto : resto);
}

/** "900.123.456-7" → { documento: "900123456", dv: "7" }. */
export function leerDocumento(v) {
  const limpio = texto(v).replace(/[\s.,]/g, "").toUpperCase();
  if (!limpio) return null;
  const conDv = limpio.match(/^(\d{3,15})-(\d)$/);
  if (conDv) return { documento: conDv[1], dv: conDv[2] };
  const documento = limpio.replace(/-/g, "");
  return /^[A-Z0-9]{3,20}$/.test(documento) ? { documento, dv: null } : null;
}

export function fechaValida(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(`${iso}T00:00:00Z`);
  const anio = Number(iso.slice(0, 4));
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso && anio >= 1900 && anio <= 2200;
}

const MESES = { ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, sep: 9, oct: 10, nov: 11, dic: 12, dec: 12 };

/** "Oct/31/2026" y "31-Oct-2026" pasan a números para tratarlos como los demás. */
function mesEnNumero(t) {
  let m = t.match(/^([a-z]{3})[a-z]*[-/. ](\d{1,2})[-/. ](\d{4})$/i);
  if (m && MESES[m[1].toLowerCase()]) return `${m[2]}/${MESES[m[1].toLowerCase()]}/${m[3]}`;
  m = t.match(/^(\d{1,2})[-/. ]([a-z]{3})[a-z]*[-/. ](\d{4})$/i);
  if (m && MESES[m[2].toLowerCase()]) return `${m[1]}/${MESES[m[2].toLowerCase()]}/${m[3]}`;
  return t;
}

/** Acepta ISO, dd/mm/aaaa (formato colombiano), aaaa/mm/dd, mes en letras y el número de serie de Excel. */
export function leerFecha(v) {
  if (typeof v === "number" && v > 20000 && v < 80000) {
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86_400_000).toISOString().slice(0, 10);
  }
  const t = mesEnNumero(texto(v));
  let m = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  let iso = null;
  if (m) iso = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  else {
    m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:\s.*)?$/);
    if (m) iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return iso && fechaValida(iso) ? iso : null;
}

function limpiarNumero(v) {
  let t = texto(v).replace(/[$\sA-Za-z]/g, "");
  let signo = 1;
  const parentesis = t.match(/^\((.*)\)$/);
  if (parentesis) {
    signo = -1;
    t = parentesis[1];
  }
  if (t.startsWith("-") || t.endsWith("-")) {
    signo = -signo;
    t = t.replace(/^-|-$/g, "");
  } else if (t.startsWith("+")) t = t.slice(1);
  return { t, signo };
}

/**
 * Decide si los textos de un archivo usan coma o punto como decimal, mirando
 * TODAS las cifras a la vez: "1.234" solo es ambiguo si nada más lo aclara.
 */
export function detectarDecimal(valores) {
  let coma = 0;
  let punto = 0;
  let ambiguos = 0;
  for (const v of valores) {
    if (typeof v === "number") continue;
    const { t } = limpiarNumero(v);
    if (!/[.,]/.test(t)) continue;
    const comas = (t.match(/,/g) ?? []).length;
    const puntos = (t.match(/\./g) ?? []).length;
    if (comas && puntos) {
      if (t.lastIndexOf(",") > t.lastIndexOf(".")) coma++;
      else punto++;
    } else if (comas > 1) punto++;
    else if (puntos > 1) coma++;
    else {
      const decimales = t.length - 1 - Math.max(t.indexOf(","), t.indexOf("."));
      if (decimales === 3) ambiguos++;
      else if (comas) coma++;
      else punto++;
    }
  }
  if (coma && punto) return { decimal: null, conflicto: true, ambiguo: false };
  if (coma) return { decimal: "coma", conflicto: false, ambiguo: false };
  if (punto) return { decimal: "punto", conflicto: false, ambiguo: false };
  return { decimal: "coma", conflicto: false, ambiguo: ambiguos > 0 };
}

/** Devuelve centavos, 0 si la celda está vacía, o null si no es un número. */
export function leerNumero(v, decimal = "coma") {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return null;
    const c = Math.round(v * 100);
    return Math.abs(c) <= MAX_CENTAVOS ? c : null;
  }
  const { t, signo } = limpiarNumero(v);
  if (t === "" || t === "-") return 0;
  const normalizado = decimal === "coma" ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(normalizado)) return null;
  const c = Math.round(Number(normalizado) * 100);
  if (c > MAX_CENTAVOS) return null;
  return c === 0 ? 0 : signo * c;
}

/**
 * Reglas de un comprobante antes de contabilizarlo. `cuentas` es un Map
 * id → { codigo, activa, exigeTercero, esMovimiento } del mismo cliente.
 */
export function revisarLineas(lineas, cuentas) {
  const errores = [];
  if (lineas.length < 2) errores.push("Un comprobante necesita al menos dos líneas.");
  let debitos = 0;
  let creditos = 0;
  lineas.forEach((l, i) => {
    const n = `Línea ${i + 1}`;
    const cuenta = cuentas.get(l.cuentaId);
    if (!cuenta) return errores.push(`${n}: la cuenta no existe en este cliente.`);
    if (!cuenta.activa) errores.push(`${n}: la cuenta ${cuenta.codigo} está inactiva.`);
    if (!cuenta.esMovimiento) errores.push(`${n}: la cuenta ${cuenta.codigo} tiene subcuentas; usa una de ellas.`);
    if (cuenta.exigeTercero && !l.terceroId) errores.push(`${n}: la cuenta ${cuenta.codigo} exige tercero.`);
    if ((l.debito > 0) === (l.credito > 0)) errores.push(`${n}: debe tener valor en débito o en crédito (solo uno).`);
    debitos += l.debito;
    creditos += l.credito;
  });
  if (debitos !== creditos) {
    errores.push(`No cuadra: débitos ${formatoPesos(debitos)} y créditos ${formatoPesos(creditos)} (diferencia ${formatoPesos(Math.abs(debitos - creditos))}).`);
  } else if (debitos === 0) errores.push("El comprobante está en cero.");
  return errores;
}

/**
 * Balance de prueba: reparte cada suma en su cuenta y en todas las cuentas
 * superiores que existan en el plan. Saldos con signo: positivo = débito.
 */
export function construirBalance(cuentas, sumas) {
  const porCodigo = new Map(cuentas.map((c) => [c.codigo, c]));
  const porId = new Map(cuentas.map((c) => [c.id, c]));
  const filas = new Map();
  const totales = { anteriorDebito: 0, anteriorCredito: 0, debitos: 0, creditos: 0, finalDebito: 0, finalCredito: 0 };
  // Los totales de saldos se suman por cuenta (no por tercero), para que no
  // cambien al mostrar u ocultar el detalle.
  const saldosPorCuenta = new Map();

  for (const s of sumas) {
    const cuenta = porId.get(s.cuentaId);
    if (!cuenta) continue;
    const anterior = s.antesDebito - s.antesCredito;
    const acumulado = saldosPorCuenta.get(cuenta.id) ?? { anterior: 0, final: 0 };
    acumulado.anterior += anterior;
    acumulado.final += anterior + s.debito - s.credito;
    saldosPorCuenta.set(cuenta.id, acumulado);
    totales.debitos += s.debito;
    totales.creditos += s.credito;
    for (let largo = 1; largo <= cuenta.codigo.length; largo++) {
      const superior = porCodigo.get(cuenta.codigo.slice(0, largo));
      if (!superior) continue;
      let fila = filas.get(superior.codigo);
      if (!fila) {
        fila = { codigo: superior.codigo, nombre: superior.nombre, saldoAnterior: 0, debitos: 0, creditos: 0, saldoFinal: 0, terceros: new Map() };
        filas.set(superior.codigo, fila);
      }
      fila.saldoAnterior += anterior;
      fila.debitos += s.debito;
      fila.creditos += s.credito;
      fila.saldoFinal += anterior + s.debito - s.credito;
      if (superior.id === cuenta.id && s.terceroId !== undefined) {
        fila.terceros.set(s.terceroId, {
          terceroId: s.terceroId,
          saldoAnterior: anterior,
          debitos: s.debito,
          creditos: s.credito,
          saldoFinal: anterior + s.debito - s.credito,
        });
      }
    }
  }
  for (const d of saldosPorCuenta.values()) {
    if (d.anterior > 0) totales.anteriorDebito += d.anterior;
    else totales.anteriorCredito -= d.anterior;
    if (d.final > 0) totales.finalDebito += d.final;
    else totales.finalCredito -= d.final;
  }

  const ordenadas = [...filas.values()]
    .filter((f) => f.saldoAnterior || f.debitos || f.creditos || f.saldoFinal)
    .sort((a, b) => (a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0));
  return { filas: ordenadas.map((f) => ({ ...f, terceros: [...f.terceros.values()] })), totales };
}

/** Códigos que tienen subcuentas (no reciben movimientos). */
export function codigosConHijas(codigos) {
  const ordenados = [...new Set(codigos)].sort();
  const padres = new Set();
  const todos = new Set(ordenados);
  for (const codigo of ordenados) {
    for (let largo = 1; largo < codigo.length; largo++) {
      const prefijo = codigo.slice(0, largo);
      if (todos.has(prefijo)) padres.add(prefijo);
    }
  }
  return padres;
}
