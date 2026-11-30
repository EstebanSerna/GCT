// Cómo causar un documento de la DIAN: se APRENDE de lo que la contabilidad
// del cliente ya hizo con ese mismo tercero (cuentas, retenciones y
// contrapartida) y se propone igual. Funciones puras, sin base de datos.
// Todos los valores en centavos.
import { formatoPesos } from "./comun.mjs";

const alPeso = (c) => Math.round(c / 100) * 100;
const empieza = (codigo, ...prefijos) => prefijos.some((p) => codigo.startsWith(p));
const sumar = (lineas, campo) => lineas.reduce((s, l) => s + l[campo], 0);
const mayor = (lineas, campo) => [...lineas].sort((a, b) => b[campo] - a[campo])[0] ?? null;
const esConsumo = (l) => /consumo/i.test(l.nombre) && empieza(l.codigo, "5", "6");

/** "COMPRAS 19%" → 19. */
const tarifaDeNombre = (nombre) => {
  const m = String(nombre ?? "").match(/(\d{1,2}(?:[.,]\d+)?)\s*%/);
  return m ? Number(m[1].replace(",", ".")) : null;
};
/** Con qué tarifa se registró cada línea de IVA. */
const tarifasUsadas = (lineas, campo) =>
  lineas.map((l) => ({
    codigo: l.codigo,
    tarifa: l.valorBase ? Math.round((l[campo] / l.valorBase) * 100) : tarifaDeNombre(l.nombre),
  }));

/**
 * IVA del documento repartido por tarifa (centavos): el de su factura; sin
 * ella, solo cuando el total no deja dudas. null = hace falta la factura.
 */
export function ivaPorTarifa(doc) {
  if (doc.desglose) return doc.desglose.iva.filter((t) => t.valor > 0);
  const base = doc.total - doc.iva - doc.consumo;
  const tarifa = [19, 5].find((t) => Math.abs(doc.iva - (base * t) / 100) <= 200);
  return tarifa ? [{ tarifa, base, valor: doc.iva }] : null;
}

/** Más repetido; en empate, el más reciente (la lista llega en orden de fecha). */
function frecuente(valores) {
  const cuenta = new Map();
  for (const v of valores) if (v) cuenta.set(v, (cuenta.get(v) ?? 0) + 1);
  let mejor = null;
  for (const [v, n] of cuenta) if (mejor === null || n >= cuenta.get(mejor)) mejor = v;
  return mejor;
}

/** Clase contable de un documento del reporte de la DIAN. */
export function claseDe(tipo, grupo) {
  const t = String(tipo).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const emitido = String(grupo).toLowerCase() === "emitido";
  if (t.includes("application response")) return "evento";
  if (t.includes("nomina")) return "nomina";
  if (t.includes("documento soporte")) return "soporte";
  if (t.includes("nota de credito")) return emitido ? "nota_venta" : "nota_compra";
  if (t.includes("factura")) return emitido ? "venta" : "compra";
  return "otro";
}

/**
 * Descompone lo que se hizo con UN tercero en UN comprobante. Devuelve null si
 * no es una causación (un pago, un traslado…).
 * lineas: { codigo, nombre, debito, credito, valorBase, descripcion }
 */
export function analizar(lineas, clase) {
  if (clase === "venta") {
    const ingresos = lineas.filter((l) => empieza(l.codigo, "4") && l.credito > 0);
    if (!ingresos.length) return null;
    const base = sumar(ingresos, "credito");
    const iva = lineas.filter((l) => empieza(l.codigo, "2408") && l.credito > 0);
    const contra = mayor(lineas.filter((l) => empieza(l.codigo, "1305", "11") && l.debito > 0), "debito");
    if (!contra) return null;
    const ajustes = lineas
      .filter((l) => l.debito > 0 && l !== contra && empieza(l.codigo, "1355", "5"))
      .map((l) => {
        const sobreIva = empieza(l.codigo, "135517") && iva.length > 0;
        const referencia = sobreIva ? sumar(iva, "credito") : l.valorBase || base;
        return { codigo: l.codigo, sobre: sobreIva ? "iva" : "base", tasa: l.debito / referencia };
      });
    return {
      base,
      principal: mayor(ingresos, "credito").codigo,
      iva: mayor(iva, "credito")?.codigo ?? null,
      ivas: tarifasUsadas(iva, "credito"),
      consumo: null,
      ajustes,
      contrapartida: contra.codigo,
      detalle: contra.descripcion || ingresos[0].descripcion,
    };
  }

  const debitos = lineas.filter((l) => l.debito > 0);
  const costo = debitos.filter((l) => !empieza(l.codigo, "2", "11", "13") && !esConsumo(l));
  const contra = mayor(
    lineas.filter((l) => l.credito > 0 && empieza(l.codigo, "22", "23", "25", "11") && !empieza(l.codigo, "2365", "2367", "2368")),
    "credito"
  );
  if (!costo.length || !contra) return null;
  const base = sumar(costo, "debito");
  const iva = debitos.filter((l) => empieza(l.codigo, "2408"));
  const ajustes = lineas
    .filter((l) => l.credito > 0 && empieza(l.codigo, "2365", "2367", "2368"))
    .map((l) => {
      const sobreIva = empieza(l.codigo, "2367") && iva.length > 0;
      const referencia = sobreIva ? sumar(iva, "debito") : l.valorBase || base;
      return { codigo: l.codigo, sobre: sobreIva ? "iva" : "base", tasa: l.credito / referencia };
    });
  return {
    base,
    principal: mayor(costo, "debito").codigo,
    iva: mayor(iva, "debito")?.codigo ?? null,
    ivas: tarifasUsadas(iva, "debito"),
    consumo: debitos.find(esConsumo)?.codigo ?? null,
    ajustes,
    contrapartida: contra.codigo,
    detalle: mayor(costo, "debito").descripcion,
  };
}

// Las tarifas aprendidas vienen de valores redondeados: se ajustan a la milésima.
const redondearTasa = (t) => Math.round(t * 1000) / 1000;

/**
 * Arma la memoria del cliente a partir de sus causaciones contabilizadas.
 * historial: [{ fecha, referencia, documento, tercero, clase, fuente, lineas }] en orden de fecha.
 */
export function aprender(historial, cuentas) {
  const porTercero = new Map();
  const general = { compra: [], venta: [] };
  const minimos = new Map(); // cuenta de retención → base más baja a la que se aplicó
  for (const h of historial) {
    const clase = h.clase === "venta" ? "venta" : "compra";
    const a = analizar(h.lineas, clase);
    if (!a) continue;
    const caso = { ...a, ajustes: a.ajustes.map((x) => ({ ...x, tasa: redondearTasa(x.tasa) })), fecha: h.fecha, referencia: h.referencia, fuente: h.fuente };
    const clave = `${h.tercero}|${clase}`;
    if (!porTercero.has(clave)) porTercero.set(clave, []);
    porTercero.get(clave).push(caso);
    general[clase].push(caso);
    if (clase === "compra") {
      for (const x of caso.ajustes) minimos.set(x.codigo, Math.min(minimos.get(x.codigo) ?? Infinity, a.base));
    }
  }
  const consumo = cuentas.find((c) => c.esMovimiento && /consumo/i.test(c.nombre) && empieza(c.codigo, "5", "6"))?.codigo ?? null;
  return {
    porTercero,
    minimos,
    cuentasIva: cuentas.filter((c) => c.esMovimiento && c.activa !== false && c.codigo.startsWith("2408")),
    general,
    porDefecto: {
      compra: {
        iva: frecuente(general.compra.map((c) => c.iva)),
        contrapartida: frecuente(general.compra.map((c) => c.contrapartida)),
        consumo,
        fuente: frecuente(general.compra.map((c) => c.fuente && JSON.stringify(c.fuente))),
      },
      venta: {
        iva: frecuente(general.venta.map((c) => c.iva)),
        contrapartida: frecuente(general.venta.map((c) => c.contrapartida)),
        principal: frecuente(general.venta.map((c) => c.principal)),
        fuente: frecuente(general.venta.map((c) => c.fuente && JSON.stringify(c.fuente))),
      },
    },
  };
}

/** Qué retenciones corresponden hoy, según lo que se hizo antes con ese tercero. */
function elegirAjustes(casos, base, memoria, avisos) {
  const vistas = new Map();
  for (const caso of casos) {
    for (const a of caso.ajustes) {
      const v = vistas.get(a.codigo) ?? { ...a, minimo: Infinity };
      vistas.set(a.codigo, { ...v, tasa: a.tasa, sobre: a.sobre, minimo: Math.min(v.minimo, caso.base) });
    }
  }
  const elegidos = [];
  for (const v of vistas.values()) {
    const sin = casos.filter((c) => !c.ajustes.some((a) => a.codigo === v.codigo)).map((c) => c.base);
    const piso = memoria.minimos.get(v.codigo) ?? v.minimo;
    if (base >= v.minimo) elegidos.push(v);
    else if (base >= piso && !sin.some((b) => b >= base)) {
      elegidos.push(v);
      avisos.push(`Retención ${v.codigo}: base menor a las anteriores de este tercero; confirmar.`);
    } else {
      avisos.push(`No se aplicó la retención ${v.codigo}: la base está por debajo de las usadas antes (mínima vista ${formatoPesos(v.minimo)}).`);
    }
  }
  if (!vistas.size) {
    const usual = retencionUsual(memoria, casos.at(-1).principal);
    if (usual && base >= usual.minimo) {
      // Si todas sus compras anteriores eran pequeñas, no dicen nada sobre este
      // tercero: se usa la retención habitual. Si ya hubo una grande sin ella, no.
      if (casos.every((c) => c.base < usual.minimo)) {
        elegidos.push(usual);
        avisos.push(`Se aplicó la retención usual ${usual.codigo} (sus compras anteriores eran inferiores a la base); confirmar.`);
      } else avisos.push("A este tercero no se le ha practicado retención en compras similares; confirmar.");
    }
  }
  return elegidos;
}

/** La retención en la fuente más usada con esa cuenta de gasto (o en general). */
function retencionUsual(memoria, cuentaGasto) {
  const todos = [...memoria.porTercero].filter(([k]) => k.endsWith("|compra")).flatMap(([, v]) => v);
  const deRetencion = (casos) => casos.flatMap((c) => c.ajustes.filter((a) => a.codigo.startsWith("2365")));
  let usadas = deRetencion(todos.filter((c) => c.principal === cuentaGasto));
  if (!usadas.length) usadas = deRetencion(todos);
  const codigo = frecuente(usadas.map((a) => a.codigo));
  if (!codigo) return null;
  const ejemplo = usadas.filter((a) => a.codigo === codigo).at(-1);
  return { ...ejemplo, minimo: memoria.minimos.get(codigo) };
}

/**
 * La cuenta de IVA para una tarifa: la usada antes con ese tercero; si no, la
 * del plan que lleve esa tarifa en el nombre (respetando ventas o compras,
 * devoluciones y servicios); si no, la más usada del cliente con esa tarifa.
 */
function cuentaDeIva(tarifa, { casos, memoria, lado, nota, preferida }) {
  const usada = (lista) => frecuente(lista.flatMap((c) => c.ivas).filter((x) => x.tarifa === tarifa).map((x) => x.codigo));
  const propia = casos.flatMap((c) => c.ivas).filter((x) => x.tarifa === tarifa).at(-1)?.codigo;
  if (propia && !nota) return propia;
  const grupo = preferida?.slice(0, 6) ?? (lado === "venta" ? "240805" : "240810");
  const nombreDe = (codigo) => memoria.cuentasIva.find((c) => c.codigo === codigo)?.nombre ?? "";
  const esDevolucion = (n) => /\bdev/i.test(n);
  const esServicio = (n) => /\bser(v|\b)/i.test(n);
  let opciones = memoria.cuentasIva.filter((c) => c.codigo.startsWith(grupo) && tarifaDeNombre(c.nombre) === tarifa);
  const preferir = (condicion) => {
    const cumplen = opciones.filter(condicion);
    if (cumplen.length) opciones = cumplen;
  };
  preferir((c) => esDevolucion(c.nombre) === nota);
  const referencia = propia ?? preferida;
  preferir((c) => esServicio(c.nombre) === esServicio(nombreDe(referencia)));
  return opciones[0]?.codigo ?? propia ?? usada(memoria.general[lado]) ?? null;
}

/**
 * Propuesta de asiento. doc: { clase, tercero, nombre, iva, consumo, total }.
 * cuentaElegida reemplaza la cuenta de gasto o ingreso.
 * Devuelve { lineas, avisos, origen, fuente, detalle } o { motivo }.
 */
export function proponer(doc, memoria, cuentaElegida = null) {
  const venta = doc.clase === "venta" || doc.clase === "nota_venta";
  const lado = venta ? "venta" : "compra";
  const casos = memoria.porTercero.get(`${doc.tercero}|${lado}`) ?? [];
  const ultimo = casos.at(-1) ?? null;
  const defecto = memoria.porDefecto[lado];
  const avisos = [];

  const principal = cuentaElegida ?? ultimo?.principal ?? (venta ? defecto.principal : null);
  if (!principal) return { motivo: "Tercero sin historial: elige la cuenta de gasto o costo." };
  const contrapartida = ultimo?.contrapartida ?? defecto.contrapartida;
  if (!contrapartida) return { motivo: "Todavía no hay causaciones de donde tomar la cuenta por pagar o por cobrar." };

  const total = doc.total;
  const iva = Math.min(alPeso(doc.iva), total);
  const consumo = doc.consumo ? Math.min(alPeso(doc.consumo), total - iva) : 0;
  const base = total - iva - consumo;
  const cuentaIva = ultimo?.iva ?? defecto.iva;
  const cuentaConsumo = ultimo?.consumo ?? defecto.consumo;
  // Una línea de IVA por tarifa; si no se puede separar, queda en una sola.
  const separado = iva > 0 ? ivaPorTarifa(doc) : [];
  let lineasIva = [];
  if (separado?.length) {
    for (const t of separado) {
      let codigo = cuentaDeIva(t.tarifa, { casos, memoria, lado, nota: doc.clase.startsWith("nota_"), preferida: cuentaIva });
      // Planes cuyos nombres no dicen la tarifa siguen usando la cuenta de siempre.
      if (!codigo && separado.length === 1 && cuentaIva && tarifaDeNombre(memoria.cuentasIva.find((c) => c.codigo === cuentaIva)?.nombre) === null) {
        codigo = cuentaIva;
      }
      if (!codigo) {
        return { motivo: `No encontré una cuenta de IVA al ${t.tarifa}% para ${lado}s en el plan de cuentas: créala con la tarifa en el nombre.` };
      }
      lineasIva.push({ codigo, valor: alPeso(t.valor), base: t.base });
    }
    const mayorLinea = [...lineasIva].sort((a, b) => b.valor - a.valor)[0];
    mayorLinea.valor += iva - lineasIva.reduce((s, l) => s + l.valor, 0);
  } else if (iva > 0) {
    if (!cuentaIva) return { motivo: "No hay una cuenta de IVA conocida para este cliente." };
    lineasIva = [{ codigo: cuentaIva, valor: iva, base }];
  }

  // En ventas, lo que retiene el cliente se repite igual sin importar el tamaño;
  // en compras, la retención depende de la base.
  const ajustes = !ultimo ? [] : venta ? ultimo.ajustes : elegirAjustes(casos, base, memoria, avisos);
  if (!ultimo) avisos.push("Tercero nuevo: revisar retenciones y cuentas.");
  if (new Set(casos.map((c) => c.principal)).size > 1) avisos.push("Con este tercero se han usado varias cuentas; se tomó la más reciente.");
  if (iva > 0 && !separado) avisos.push("IVA con tarifas mezcladas: sube la factura (XML) para separarlo.");

  const lineas = [];
  const agregar = (codigo, valor, esDebito, valorBase = null) => {
    if (valor !== 0) lineas.push({ codigo, debito: esDebito ? valor : 0, credito: esDebito ? 0 : valor, valorBase });
  };
  const valores = ajustes.map((a) => {
    const referencia = a.sobre === "iva" ? iva : base;
    return { ...a, referencia, valor: alPeso(referencia * a.tasa) };
  });
  const totalAjustes = valores.reduce((s, a) => s + a.valor, 0);

  if (venta) {
    agregar(principal, base + consumo, false);
    for (const l of lineasIva) agregar(l.codigo, l.valor, false, l.base);
    for (const a of valores) agregar(a.codigo, a.valor, true, a.referencia);
    agregar(contrapartida, total - totalAjustes, true);
  } else {
    agregar(principal, base + (cuentaConsumo ? 0 : consumo), true);
    if (cuentaConsumo) agregar(cuentaConsumo, consumo, true);
    for (const l of lineasIva) agregar(l.codigo, l.valor, true, l.base);
    for (const a of valores) agregar(a.codigo, a.valor, false, a.referencia);
    agregar(contrapartida, total - totalAjustes, false);
  }
  const nota = doc.clase.startsWith("nota_");
  if (nota) {
    for (const l of lineas) [l.debito, l.credito] = [l.credito, l.debito];
    avisos.push("Nota crédito: se propone el asiento contrario; confirmar contra la factura que corrige.");
  }

  return {
    lineas,
    avisos,
    origen: ultimo ? `Igual que ${ultimo.referencia}` : cuentaElegida ? "Cuenta elegida" : "Valores usuales del cliente",
    // El concepto anterior solo se repite si ese tercero siempre usa el mismo;
    // si no, se describe el documento, para no afirmar qué se compró.
    detalle: conceptoRepetido(casos) ?? `${nota ? "Nota crédito" : "Factura"} ${doc.documento} ${doc.nombre}`.slice(0, 300),
    fuente: ultimo?.fuente ?? (defecto.fuente ? JSON.parse(defecto.fuente) : null),
  };
}

function conceptoRepetido(casos) {
  const conceptos = casos.map((c) => (c.detalle ?? "").trim());
  return conceptos.length >= 2 && conceptos[0] && new Set(conceptos).size === 1 ? conceptos[0] : null;
}

/** La nómina se repite: copia la última causación de esa persona si el neto coincide. */
export function proponerNomina(doc, nominas) {
  const anterior = nominas.filter((n) => n.tercero === doc.tercero).at(-1);
  if (!anterior) return { motivo: "No hay una causación de nómina anterior de esta persona." };
  const neto = anterior.lineas.filter((l) => l.codigo.startsWith("2505")).reduce((s, l) => s + l.credito - l.debito, 0);
  if (Math.abs(neto - doc.total) > 100) {
    return { motivo: `El neto cambió (antes ${formatoPesos(neto)}, ahora ${formatoPesos(doc.total)}): causar manualmente.` };
  }
  return {
    lineas: anterior.lineas.map((l) => ({ codigo: l.codigo, debito: l.debito, credito: l.credito, valorBase: l.valorBase || null })),
    avisos: ["Nómina copiada del periodo anterior: confirmar novedades, aportes y provisiones."],
    origen: `Igual que ${anterior.referencia}`,
    // "P10-2026 NOMINA" pasa al periodo del documento.
    detalle: (anterior.lineas[0]?.descripcion || "Causación de nómina").replace(/P\d{1,2}-\d{4}/i, `P${doc.fecha.slice(5, 7)}-${doc.fecha.slice(0, 4)}`),
    fuente: anterior.fuente,
  };
}
