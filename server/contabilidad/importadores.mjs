// Importadores: funciones puras que reciben las filas ya mapeadas a campos
// (venga el archivo de Siigo, World Office, Helisa o la plantilla de GCT) y
// el estado actual de la contabilidad del cliente, y devuelven qué se
// crearía, qué errores bloquean y qué avisos conviene revisar. No escriben.
import {
  codigosConHijas,
  detectarDecimal,
  digitoVerificacion,
  formatoPesos,
  leerCodigo,
  leerDocumento,
  leerFecha,
  leerNumero,
  naturalezaPorCodigo,
  nombreComparable,
  texto,
} from "./comun.mjs";

export const TIPOS_IMPORTACION = ["cuentas", "terceros", "saldos", "movimientos"];
export const MAX_FILAS = 50_000;
const MAX_MENSAJES = 100;

function bitacora() {
  const errores = [];
  const avisos = [];
  let omitidos = 0;
  const agregar = (lista, fila, mensaje) => {
    if (lista.length < MAX_MENSAJES) lista.push({ fila, mensaje });
    else omitidos++;
  };
  return {
    errores,
    avisos,
    get omitidos() {
      return omitidos;
    },
    error: (fila, mensaje) => agregar(errores, fila, mensaje),
    aviso: (fila, mensaje) => agregar(avisos, fila, mensaje),
  };
}

/** "1 fila se ignoró" / "3 filas se ignoraron". */
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

const cerrar = (log, extra) => ({ errores: log.errores, avisos: log.avisos, mensajesOmitidos: log.omitidos, ...extra });

function formatoNumeros(filas, campos, pedido, log) {
  if (pedido === "coma" || pedido === "punto") return pedido;
  const { decimal, conflicto, ambiguo } = detectarDecimal(filas.flatMap((f) => campos.map((c) => f[c])));
  if (conflicto) {
    log.error(null, "El archivo mezcla coma y punto como decimal. Elige el formato de números en las opciones.");
    return "coma";
  }
  if (ambiguo) log.aviso(null, "Se asumió punto como separador de miles (ej.: 1.234 = mil doscientos treinta y cuatro). Verifica los totales.");
  return decimal;
}

function numero(f, campo, decimal, log, etiqueta) {
  const c = leerNumero(f[campo], decimal);
  if (c === null) {
    log.error(f.fila, `${etiqueta} no es un número: "${texto(f[campo]).slice(0, 30)}".`);
    return 0;
  }
  return c;
}

const filaVacia = (f) => Object.entries(f).every(([k, v]) => k === "fila" || texto(v) === "");

function leerNaturaleza(v) {
  const t = nombreComparable(v);
  if (!t) return null;
  if (["D", "DB", "DEBITO", "DEUDORA", "DEBIT"].includes(t)) return "debito";
  if (["C", "CR", "CREDITO", "ACREEDORA", "CREDIT"].includes(t)) return "credito";
  return undefined;
}

const esSi = (v) => ["S", "SI", "X", "1", "TRUE", "VERDADERO"].includes(nombreComparable(v));

/** Plan de cuentas. Las que ya existen se dejan como están. */
export function prepararCuentas(filas, ctx) {
  const log = bitacora();
  const nuevas = new Map();
  let existentes = 0;
  let repetidas = 0;
  for (const f of filas) {
    if (filaVacia(f)) continue;
    const codigo = leerCodigo(f.codigo);
    const nombre = texto(f.nombre).slice(0, 200);
    if (!codigo) {
      log.error(f.fila, `Código de cuenta inválido: "${texto(f.codigo).slice(0, 30)}".`);
      continue;
    }
    if (!nombre) {
      log.error(f.fila, `La cuenta ${codigo} no tiene nombre.`);
      continue;
    }
    const naturaleza = leerNaturaleza(f.naturaleza);
    if (naturaleza === undefined) log.aviso(f.fila, `Cuenta ${codigo}: naturaleza no reconocida; se asignó según el código.`);
    if (ctx.cuentas.has(codigo)) {
      existentes++;
      continue;
    }
    const previa = nuevas.get(codigo);
    if (previa) {
      if (nombreComparable(previa.nombre) !== nombreComparable(nombre)) {
        log.error(f.fila, `La cuenta ${codigo} está repetida con nombres distintos.`);
      } else repetidas++;
      continue;
    }
    nuevas.set(codigo, { codigo, nombre, naturaleza: naturaleza || naturalezaPorCodigo(codigo), exigeTercero: esSi(f.exigeTercero), fila: f.fila });
  }
  // No se puede abrir una subcuenta debajo de una cuenta que ya tiene movimientos.
  for (const c of nuevas.values()) {
    for (let largo = 1; largo < c.codigo.length; largo++) {
      const superior = ctx.cuentas.get(c.codigo.slice(0, largo));
      if (superior?.tieneMovimientos) {
        log.error(c.fila, `La cuenta ${superior.codigo} ya tiene movimientos; no se puede crear la subcuenta ${c.codigo}.`);
      }
    }
  }
  if (existentes) log.aviso(null, `${plural(existentes, "cuenta ya existía y no se modifica", "cuentas ya existían y no se modifican")}.`);
  if (repetidas) log.aviso(null, `${plural(repetidas, "fila repite una cuenta", "filas repiten una cuenta")}; cada cuenta se toma una sola vez.`);
  if (!nuevas.size && !log.errores.length) log.error(null, "No hay cuentas nuevas para importar.");
  return cerrar(log, { cuentas: [...nuevas.values()], resumen: { nuevas: nuevas.size, existentes } });
}

function armarTercero(f, doc, log) {
  const tipo = nombreComparable(f.tipoDocumento);
  const alias = { NIT: "NIT", "31": "NIT", CC: "CC", "13": "CC", "CEDULA": "CC", "CEDULA DE CIUDADANIA": "CC", CE: "CE", "22": "CE", PAS: "PAS", PASAPORTE: "PAS", "41": "PAS", TI: "TI", "12": "TI" };
  const dvArchivo = doc.dv ?? (/^\d$/.test(texto(f.dv)) ? texto(f.dv) : null);
  // Sin tipo en el archivo: los NIT de empresas son 9 dígitos que empiezan por 8 o 9.
  const pareceNit = dvArchivo !== null || /^[89]\d{8}$/.test(doc.documento);
  const tipoDocumento = alias[tipo] ?? (!tipo && pareceNit ? "NIT" : "OTRO");
  const calculado = tipoDocumento === "NIT" ? digitoVerificacion(doc.documento) : null;
  if (calculado !== null && dvArchivo !== null && calculado !== dvArchivo) {
    log.aviso(f.fila, `El dígito de verificación de ${doc.documento} no coincide (archivo: ${dvArchivo}, calculado: ${calculado}).`);
  }
  return {
    documento: doc.documento,
    dv: dvArchivo ?? calculado,
    tipoDocumento,
    direccion: texto(f.direccion).slice(0, 200) || null,
    ciudad: texto(f.ciudad).slice(0, 80) || null,
    correo: texto(f.correo).slice(0, 120) || null,
    telefono: texto(f.telefono).slice(0, 40) || null,
    fila: f.fila,
  };
}

/** Terceros. Un mismo documento con dos nombres distintos bloquea. */
export function prepararTerceros(filas, ctx) {
  const log = bitacora();
  const nuevos = new Map();
  let existentes = 0;
  for (const f of filas) {
    if (filaVacia(f)) continue;
    const doc = leerDocumento(f.documento);
    const nombre = texto(f.nombre).slice(0, 200);
    if (!doc) {
      log.error(f.fila, `Documento vacío o inválido: "${texto(f.documento).slice(0, 30)}".`);
      continue;
    }
    if (!nombre) {
      log.error(f.fila, `El tercero ${doc.documento} no tiene nombre.`);
      continue;
    }
    const ya = ctx.terceros.get(doc.documento);
    if (ya) {
      existentes++;
      if (nombreComparable(ya.nombre) !== nombreComparable(nombre)) {
        log.aviso(f.fila, `${doc.documento} ya existe como "${ya.nombre}"; no se cambia a "${nombre}".`);
      }
      continue;
    }
    const previo = nuevos.get(doc.documento);
    if (previo) {
      if (nombreComparable(previo.nombre) !== nombreComparable(nombre)) {
        log.error(f.fila, `El documento ${doc.documento} aparece con dos nombres: "${previo.nombre}" y "${nombre}".`);
      }
      continue;
    }
    nuevos.set(doc.documento, { ...armarTercero(f, doc, log), nombre });
  }
  if (existentes) log.aviso(null, `${plural(existentes, "fila corresponde a un tercero que ya existía", "filas corresponden a terceros que ya existían")}.`);
  if (!nuevos.size && !log.errores.length) log.error(null, "No hay terceros nuevos para importar.");
  return cerrar(log, { terceros: [...nuevos.values()], resumen: { nuevos: nuevos.size, existentes } });
}

/** Resuelve el tercero de una línea; si no existe y se permite, lo deja para crear. */
function resolverTercero(f, ctx, nuevos, opciones, log) {
  if (!texto(f.terceroDocumento)) {
    if (texto(f.terceroNombre)) log.aviso(f.fila, `"${texto(f.terceroNombre).slice(0, 60)}" no trae documento; la línea queda sin tercero.`);
    return null;
  }
  const doc = leerDocumento(f.terceroDocumento);
  if (!doc) {
    log.error(f.fila, `Documento de tercero inválido: "${texto(f.terceroDocumento).slice(0, 30)}".`);
    return null;
  }
  const nombre = texto(f.terceroNombre).slice(0, 200);
  const conocido = ctx.terceros.get(doc.documento) ?? nuevos.get(doc.documento);
  if (conocido) {
    if (nombre && nombreComparable(conocido.nombre) !== nombreComparable(nombre)) {
      log.aviso(f.fila, `${doc.documento} aparece como "${nombre}"; se usa "${conocido.nombre}".`);
    }
  } else if (!opciones.crearTerceros) {
    log.error(f.fila, `El tercero ${doc.documento} no existe. Impórtalo antes o activa "crear los terceros que falten".`);
  } else if (!nombre) {
    log.error(f.fila, `El tercero ${doc.documento} no existe y el archivo no trae su nombre.`);
  } else {
    nuevos.set(doc.documento, { ...armarTercero({ fila: f.fila }, doc, log), nombre });
  }
  return doc.documento;
}

/** Cuenta del plan que puede recibir movimientos; reporta una sola vez cada falla. */
function resolverCuenta(codigo, fila, ctx, padres, reportadas, log) {
  const cuenta = ctx.cuentas.get(codigo);
  const fallar = (mensaje) => {
    if (!reportadas.has(codigo)) log.error(fila, mensaje);
    reportadas.add(codigo);
    return null;
  };
  if (!cuenta) return fallar(`La cuenta ${codigo} no está en el plan de cuentas. Impórtala o créala primero.`);
  if (padres.has(codigo)) return fallar(`La cuenta ${codigo} tiene subcuentas en el plan; el archivo debe traer el detalle.`);
  if (!cuenta.activa) return fallar(`La cuenta ${codigo} está inactiva.`);
  return cuenta;
}

/**
 * Saldos iniciales desde un balance de prueba (idealmente por tercero) a una
 * fecha de corte. Los reportes traen subtotales (clase, grupo, cuenta): se
 * detectan e ignoran para no sumar dos veces.
 */
export function prepararSaldos(filas, ctx, opciones) {
  const log = bitacora();
  const signo = opciones.signo ?? "columnas";
  const fechaCorte = leerFecha(opciones.fechaCorte);
  if (!fechaCorte) log.error(null, "Indica la fecha de corte de los saldos.");
  if (ctx.fechaSaldos) {
    log.error(null, `Este cliente ya tiene saldos iniciales al ${ctx.fechaSaldos}. Deshaz esa importación antes de cargar otros.`);
  }
  if (fechaCorte && ctx.primerMovimiento && ctx.primerMovimiento <= fechaCorte) {
    log.error(null, `Ya hay movimientos desde el ${ctx.primerMovimiento}, que quedarían contados dos veces con un corte al ${fechaCorte}.`);
  }
  const campos = signo === "columnas" ? ["debito", "credito"] : ["saldo"];
  const decimal = formatoNumeros(filas, campos, opciones.decimal, log);

  const leidas = [];
  let sinCuenta = 0;
  let cuentaAnterior = null;
  for (const f of filas) {
    if (filaVacia(f)) continue;
    let codigo = leerCodigo(f.cuenta);
    if (codigo) cuentaAnterior = codigo;
    else if (opciones.heredarCuenta && !texto(f.cuenta) && texto(f.terceroDocumento)) codigo = cuentaAnterior;
    if (!codigo) {
      sinCuenta++;
      continue;
    }
    let neto;
    if (signo === "columnas") neto = numero(f, "debito", decimal, log, "El débito") - numero(f, "credito", decimal, log, "El crédito");
    else neto = numero(f, "saldo", decimal, log, "El saldo");
    leidas.push({ f, codigo, neto, conTercero: texto(f.terceroDocumento) !== "" });
  }

  const padresArchivo = codigosConHijas(leidas.map((l) => l.codigo));
  const sumaTerceros = new Map();
  for (const l of leidas) if (l.conTercero) sumaTerceros.set(l.codigo, (sumaTerceros.get(l.codigo) ?? 0) + l.neto);

  // Un balance trae todo el plan con sus nombres: se puede crear de una vez.
  const cuentasNuevas = new Map();
  if (opciones.crearCuentas) {
    for (const l of leidas) {
      const nombre = texto(l.f.nombreCuenta).slice(0, 200);
      if (!nombre || ctx.cuentas.has(l.codigo) || cuentasNuevas.has(l.codigo)) continue;
      cuentasNuevas.set(l.codigo, { codigo: l.codigo, nombre, naturaleza: naturalezaPorCodigo(l.codigo), exigeTercero: false, fila: l.f.fila });
    }
    for (const c of cuentasNuevas.values()) {
      for (let largo = 1; largo < c.codigo.length; largo++) {
        const superior = ctx.cuentas.get(c.codigo.slice(0, largo));
        if (superior?.tieneMovimientos) log.error(c.fila, `La cuenta ${superior.codigo} ya tiene movimientos; no se puede crear la subcuenta ${c.codigo}.`);
      }
    }
    const plan = new Map(ctx.cuentas);
    for (const [codigo, c] of cuentasNuevas) plan.set(codigo, { ...c, id: null, activa: true });
    ctx = { ...ctx, cuentas: plan };
  }

  const padresPlan = codigosConHijas([...ctx.cuentas.keys()]);
  const reportadas = new Set();
  const terceros = new Map();
  // Todos los terceros del balance, aunque su saldo sea cero: el movimiento
  // posterior solo trae el NIT y necesita que ya existan con su nombre.
  if (opciones.crearTerceros) {
    for (const l of leidas) if (l.conTercero && texto(l.f.terceroNombre)) resolverTercero(l.f, ctx, terceros, opciones, log);
  }
  const lineas = [];
  let subtotales = 0;
  let enCero = 0;
  for (const l of leidas) {
    if (padresArchivo.has(l.codigo)) {
      subtotales++;
      continue;
    }
    const cuentaPlan = ctx.cuentas.get(l.codigo);
    // En la convención "positivo según la naturaleza", un saldo crédito viene positivo.
    const factor = signo === "naturaleza" && (cuentaPlan?.naturaleza ?? naturalezaPorCodigo(l.codigo)) === "credito" ? -1 : 1;
    if (!l.conTercero && sumaTerceros.has(l.codigo)) {
      if (l.neto === sumaTerceros.get(l.codigo)) subtotales++;
      else {
        log.error(l.f.fila, `Cuenta ${l.codigo}: la fila sin tercero (${formatoPesos(l.neto)}) no coincide con la suma de sus terceros (${formatoPesos(sumaTerceros.get(l.codigo))}). Revisa el reporte.`);
      }
      continue;
    }
    if (l.neto === 0) {
      enCero++;
      continue;
    }
    const cuenta = resolverCuenta(l.codigo, l.f.fila, ctx, padresPlan, reportadas, log);
    const documento = resolverTercero(l.f, ctx, terceros, opciones, log);
    if (!cuenta) continue;
    if (cuenta.exigeTercero && !documento) log.error(l.f.fila, `La cuenta ${l.codigo} exige tercero.`);
    const neto = l.neto * factor;
    lineas.push({
      cuentaId: cuenta.id,
      codigo: l.codigo,
      terceroDocumento: documento,
      descripcion: "Saldo inicial",
      documentoRef: texto(l.f.documentoRef).slice(0, 60) || null,
      debito: neto > 0 ? neto : 0,
      credito: neto < 0 ? -neto : 0,
      fila: l.f.fila,
    });
  }

  const debitos = lineas.reduce((s, l) => s + l.debito, 0);
  const creditos = lineas.reduce((s, l) => s + l.credito, 0);
  if (sinCuenta) log.aviso(null, `${plural(sinCuenta, "fila sin código de cuenta se ignoró", "filas sin código de cuenta se ignoraron")} (títulos o totales).`);
  if (subtotales) log.aviso(null, `${plural(subtotales, "fila de subtotal se ignoró", "filas de subtotal se ignoraron")} para no sumar dos veces.`);
  if (enCero) log.aviso(null, `${plural(enCero, "fila con saldo cero se ignoró", "filas con saldo cero se ignoraron")}.`);
  if (!lineas.length) log.error(null, "No quedó ninguna línea con saldo para importar.");
  else if (debitos !== creditos) {
    log.error(null, `No cuadra: débitos ${formatoPesos(debitos)} y créditos ${formatoPesos(creditos)} (diferencia ${formatoPesos(Math.abs(debitos - creditos))}). Revisa la convención de signos y las columnas.`);
  }
  const comprobantes = lineas.length
    ? [{ tipo: "SI", fecha: fechaCorte, referencia: null, descripcion: `Saldos iniciales al ${fechaCorte}`, lineas }]
    : [];
  return cerrar(log, {
    comprobantes,
    cuentas: [...cuentasNuevas.values()],
    terceros: [...terceros.values()],
    resumen: { lineas: lineas.length, debitos, creditos, subtotales, cuentasNuevas: cuentasNuevas.size, tercerosNuevos: terceros.size, fechaCorte },
  });
}

/** Movimiento auxiliar: agrupa por tipo, número y fecha, y exige que cada grupo cuadre. */
export function prepararMovimientos(filas, ctx, opciones) {
  const log = bitacora();
  // Algunos programas entregan una sola columna de valor y otra que dice Db o Cr.
  const unaColumna = filas.some((f) => texto(f.naturaleza) !== "");
  const decimal = formatoNumeros(filas, unaColumna ? ["valor", "valorBase"] : ["debito", "credito", "valorBase"], opciones.decimal, log);
  const padres = codigosConHijas([...ctx.cuentas.keys()]);
  const reportadas = new Set();
  const terceros = new Map();
  const grupos = new Map();
  let ignoradas = 0;
  let invertidas = 0;
  if (!ctx.fechaSaldos) log.aviso(null, "Este cliente no tiene saldos iniciales: los saldos solo reflejarán lo que importes aquí.");

  let cuentaAnterior = null;
  for (const f of filas) {
    if (filaVacia(f)) continue;
    let codigo = leerCodigo(f.cuenta);
    const fecha = leerFecha(f.fecha);
    // Reportes agrupados por cuenta: el código solo viene en la fila de título.
    if (codigo) cuentaAnterior = codigo;
    else if (opciones.heredarCuenta && !texto(f.cuenta) && fecha) codigo = cuentaAnterior;
    if (!codigo && fecha && texto(f.cuenta)) {
      log.error(f.fila, `Código de cuenta inválido: "${texto(f.cuenta).slice(0, 30)}".`);
      continue;
    }
    // Títulos, "saldo anterior" y totales no traen cuenta y fecha a la vez.
    if (!codigo || (!fecha && !texto(f.fecha))) {
      ignoradas++;
      continue;
    }
    if (!fecha) {
      log.error(f.fila, `Fecha inválida: "${texto(f.fecha).slice(0, 30)}".`);
      continue;
    }
    let debito = 0;
    let credito = 0;
    if (unaColumna) {
      const lado = leerNaturaleza(f.naturaleza);
      if (!lado) {
        log.error(f.fila, `No se reconoce si es débito o crédito: "${texto(f.naturaleza).slice(0, 20)}".`);
        continue;
      }
      const valor = numero(f, "valor", decimal, log, "El valor");
      if (lado === "debito") debito = valor;
      else credito = valor;
    } else {
      debito = numero(f, "debito", decimal, log, "El débito");
      credito = numero(f, "credito", decimal, log, "El crédito");
    }
    if (debito < 0) {
      credito -= debito;
      debito = 0;
      invertidas++;
    }
    if (credito < 0) {
      debito -= credito;
      credito = 0;
      invertidas++;
    }
    if (debito === 0 && credito === 0) {
      ignoradas++;
      continue;
    }
    if (debito > 0 && credito > 0) {
      log.error(f.fila, "La fila trae valor en débito y en crédito a la vez.");
      continue;
    }
    const numeroOrigen = texto(f.numero).slice(0, 40);
    if (!numeroOrigen) {
      log.error(f.fila, "Falta el número del comprobante.");
      continue;
    }
    if (ctx.fechaSaldos && fecha <= ctx.fechaSaldos) {
      log.error(f.fila, `Movimiento del ${fecha}: ya está incluido en los saldos iniciales al ${ctx.fechaSaldos}.`);
      continue;
    }
    const cuenta = resolverCuenta(codigo, f.fila, ctx, padres, reportadas, log);
    const documento = resolverTercero(f, ctx, terceros, opciones, log);
    if (!cuenta) continue;
    if (cuenta.exigeTercero && !documento) log.error(f.fila, `La cuenta ${codigo} exige tercero.`);
    const referencia = [texto(f.tipoComprobante).slice(0, 20), numeroOrigen].filter(Boolean).join(" ");
    const clave = `${fecha}|${referencia}`;
    let grupo = grupos.get(clave);
    if (!grupo) {
      grupo = {
        tipo: "IM",
        fecha,
        referencia,
        fuenteCodigo: texto(f.tipoComprobante).slice(0, 20) || null,
        fuenteNombre: texto(f.tipoNombre).slice(0, 80) || null,
        documento: numeroOrigen,
        descripcion: texto(f.descripcion).slice(0, 300) || texto(f.tipoNombre).slice(0, 80) || `Importado ${referencia}`,
        lineas: [],
        fila: f.fila,
      };
      grupos.set(clave, grupo);
    }
    grupo.lineas.push({
      cuentaId: cuenta.id,
      codigo,
      terceroDocumento: documento,
      descripcion: texto(f.descripcion).slice(0, 300) || null,
      documentoRef: texto(f.documentoRef).slice(0, 60) || null,
      valorBase: leerNumero(f.valorBase, decimal) || null,
      debito,
      credito,
      fila: f.fila,
    });
  }

  let debitos = 0;
  let creditos = 0;
  let lineas = 0;
  for (const [clave, g] of grupos) {
    const d = g.lineas.reduce((s, l) => s + l.debito, 0);
    const c = g.lineas.reduce((s, l) => s + l.credito, 0);
    debitos += d;
    creditos += c;
    lineas += g.lineas.length;
    if (d !== c) log.error(g.fila, `El comprobante ${g.referencia} del ${g.fecha} no cuadra: diferencia ${formatoPesos(Math.abs(d - c))}.`);
    if (ctx.referencias.has(clave)) log.error(g.fila, `El comprobante ${g.referencia} del ${g.fecha} ya se había importado.`);
  }
  if (ignoradas) log.aviso(null, `${plural(ignoradas, "fila sin cuenta, fecha o valor se ignoró", "filas sin cuenta, fecha o valor se ignoraron")}.`);
  if (invertidas) log.aviso(null, `${plural(invertidas, "valor negativo se pasó", "valores negativos se pasaron")} a la columna contraria.`);
  if (!grupos.size) log.error(null, "No quedó ningún movimiento para importar.");
  return cerrar(log, {
    comprobantes: [...grupos.values()],
    terceros: [...terceros.values()],
    resumen: { comprobantes: grupos.size, lineas, debitos, creditos, tercerosNuevos: terceros.size },
  });
}

export function preparar(tipo, filas, ctx, opciones = {}) {
  if (tipo === "cuentas") return prepararCuentas(filas, ctx);
  if (tipo === "terceros") return prepararTerceros(filas, ctx);
  if (tipo === "saldos") return prepararSaldos(filas, ctx, opciones);
  return prepararMovimientos(filas, ctx, opciones);
}
