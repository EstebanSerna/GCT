// El expediente de un cliente en un ZIP, ordenado en carpetas por año, área y
// tipo, con un índice de todo lo que contiene.
import { once } from "node:events";
import { Zip, ZipPassThrough, strToU8 } from "fflate";
import { nombreSeguro, periodoDe, TIPOS } from "./archivo.mjs";
import { leerArchivo } from "./storage.mjs";

export const MAXIMO_EXPEDIENTE = 400 * 1024 * 1024;

/** Una celda de CSV que Excel nunca ejecuta como fórmula. */
const celda = (v) => {
  const t = String(v ?? "");
  return `"${(/^[=+\-@\t]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`;
};

/** Ruta de cada archivo dentro del ZIP, sin nombres repetidos. */
export function rutasDe(raiz, entradas) {
  const usadas = new Set();
  return entradas.map((e) => {
    const { area, nombre: tipo } = TIPOS.get(e.categoria);
    const carpeta = [raiz, e.anio ? String(e.anio) : "00 Permanentes", `${area.codigo} ${area.nombre}`, nombreSeguro(tipo, 40)].join("/");
    let nombre = nombreSeguro(e.nombreNormalizado, 110);
    for (let i = 2; usadas.has(`${carpeta}/${nombre}`.toLowerCase()); i++) {
      nombre = nombreSeguro(e.nombreNormalizado, 104).replace(/(\.[A-Za-z0-9]{1,5})?$/, ` (${i})$1`);
    }
    usadas.add(`${carpeta}/${nombre}`.toLowerCase());
    return { ...e, ruta: `${carpeta}/${nombre}` };
  });
}

export async function enviarExpediente(res, { raiz, nombreZip, entradas }) {
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(nombreZip)}`);
  const zip = new Zip((err, trozo, final) => {
    if (err) return res.destroy(err);
    res.write(trozo);
    if (final) res.end();
  });
  const agregar = (ruta, datos) => {
    const archivo = new ZipPassThrough(ruta);
    zip.add(archivo);
    archivo.push(datos, true);
  };
  const filas = [["Área", "Tipo documental", "Periodo", "Archivo en el expediente", "Nombre original", "Origen", "Subido por", "Fecha de carga"]];
  for (const e of rutasDe(raiz, entradas)) {
    if (res.destroyed) return;
    let datos;
    try {
      datos = await leerArchivo(e.key);
    } catch (err) {
      console.error("[expediente] no se pudo leer un archivo:", err.message);
    }
    if (datos) agregar(e.ruta, datos);
    const { area, nombre: tipo } = TIPOS.get(e.categoria);
    filas.push([
      `${area.codigo} ${area.nombre}`, tipo, periodoDe(e.anio, e.mes) || "Permanente",
      datos ? e.ruta.slice(raiz.length + 1) : "NO SE PUDO INCLUIR: descárgalo desde la plataforma",
      e.nombre, e.origenTexto, e.subidoPor ?? "", e.subidoEn.slice(0, 10),
    ]);
    // Si quien descarga va más lento, se espera antes de leer el siguiente.
    if (res.writableNeedDrain) await Promise.race([once(res, "drain"), once(res, "close")]);
  }
  agregar(`${raiz}/Indice del expediente.csv`, strToU8("﻿" + filas.map((f) => f.map(celda).join(";")).join("\r\n")));
  zip.end();
}
