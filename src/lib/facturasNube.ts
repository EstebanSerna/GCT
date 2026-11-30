// Sube las facturas de un cliente: se leen en el navegador y el XML y el PDF
// quedan guardados en la nube.
import { contabilidad, mensajeDe } from "./contabilidad";
import { leerFacturas, type Adjunto, type Factura, type LecturaFacturas } from "./facturas";

export interface Subida {
  /** Las facturas del cliente que se pudieron leer (se hayan guardado o no). */
  facturas: Factura[];
  problemas: LecturaFacturas["problemas"];
  nuevas: number;
  completadas: number;
  yaEstaban: number;
  sinGuardar: number;
}

/** Cuántas se envían a la vez. */
const SIMULTANEAS = 3;

const archivo = (a: Adjunto, tipo: string, extension: string) =>
  [new Blob([a.bytes as BlobPart], { type: tipo }), `factura.${extension}`] as const;

export async function subirFacturasACliente(
  empresaId: string,
  archivos: File[],
  nit: string,
  nombreEmpresa: string,
  alAvanzar: (texto: string) => void
): Promise<Subida> {
  alAvanzar("Leyendo…");
  const lectura = await leerFacturas(archivos);
  const facturas = lectura.facturas.filter((f) => !nit || f.emisor === nit || f.receptor === nit);
  const problemas = [
    ...lectura.facturas.filter((f) => !facturas.includes(f)).map((f) => ({ archivo: f.archivo, motivo: `La factura ${f.numero} no es de ${nombreEmpresa}.` })),
    ...lectura.problemas,
  ];
  const resultado: Subida = { facturas, problemas, nuevas: 0, completadas: 0, yaEstaban: 0, sinGuardar: 0 };

  let siguiente = 0;
  let hechas = 0;
  const enviar = async () => {
    while (siguiente < facturas.length) {
      const { xml, pdf, archivo: nombre, ...datos } = facturas[siguiente++];
      try {
        const cuerpo = new FormData();
        cuerpo.set("datos", JSON.stringify(datos));
        cuerpo.set("xml", ...archivo(xml!, "application/xml", "xml"));
        if (pdf) cuerpo.set("pdf", ...archivo(pdf, "application/pdf", "pdf"));
        const { estado } = await contabilidad.guardarFactura(empresaId, cuerpo);
        if (estado === "nueva") resultado.nuevas++;
        else if (estado === "completada") resultado.completadas++;
        else resultado.yaEstaban++;
      } catch (e) {
        resultado.sinGuardar++;
        problemas.push({ archivo: nombre, motivo: `No se guardó: ${mensajeDe(e)}` });
      }
      alAvanzar(`Guardando ${++hechas} de ${facturas.length}…`);
    }
  };
  await Promise.all(Array.from({ length: SIMULTANEAS }, enviar));
  return resultado;
}

export function resumenDeSubida(r: Subida) {
  const partes = [
    r.nuevas && `${r.nuevas} ${r.nuevas === 1 ? "factura guardada" : "facturas guardadas"} en la nube`,
    r.completadas && `${r.completadas} ${r.completadas === 1 ? "completada" : "completadas"} con su PDF`,
    r.yaEstaban && `${r.yaEstaban} ${r.yaEstaban === 1 ? "ya estaba" : "ya estaban"}`,
    r.sinGuardar && `${r.sinGuardar} sin guardar (mira el detalle)`,
  ].filter(Boolean);
  return `${partes.join(" · ")}.`;
}
