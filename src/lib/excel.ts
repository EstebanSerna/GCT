// Escribe un .xlsx sencillo (una hoja de textos y números) para descargar los
// informes con el mismo formato que usa la firma.

export interface HojaExcel {
  nombre: string;
  filas: (string | number)[][];
  /** Ancho de cada columna, en caracteres. */
  anchos?: number[];
  /** Cuántas filas de arriba van en negrilla (títulos y encabezados). */
  negrillas?: number;
}

const escapar = (t: string) =>
  t
    // Caracteres de control que XML no admite.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function columna(i: number): string {
  return i < 26 ? String.fromCharCode(65 + i) : columna(Math.floor(i / 26) - 1) + columna(i % 26);
}

function xmlHoja({ filas, anchos = [], negrillas = 0 }: HojaExcel): string {
  const cuerpo = filas
    .map((fila, r) => {
      const celdas = fila
        .map((v, c) => {
          if (v === "") return "";
          const ref = `${columna(c)}${r + 1}`;
          const negrilla = r < negrillas;
          if (typeof v === "number") return `<c r="${ref}" s="${negrilla ? 1 : 2}"><v>${v}</v></c>`;
          // Siempre como texto: un valor que empiece por "=" nunca es una fórmula.
          return `<c r="${ref}" t="inlineStr" s="${negrilla ? 1 : 0}"><is><t xml:space="preserve">${escapar(v)}</t></is></c>`;
        })
        .join("");
      return `<row r="${r + 1}">${celdas}</row>`;
    })
    .join("");
  const columnas = anchos.length
    ? `<cols>${anchos.map((a, i) => `<col min="${i + 1}" max="${i + 1}" width="${a}" customWidth="1"/>`).join("")}</cols>`
    : "";
  return `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${columnas}<sheetData>${cuerpo}</sheetData></worksheet>`;
}

export async function crearExcel(hoja: HojaExcel): Promise<Uint8Array> {
  const { zipSync, strToU8 } = await import("fflate");
  const xml = (s: string) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${s}`);
  const ns = "http://schemas.openxmlformats.org";
  // Fecha fija dentro del ZIP: el mismo informe produce el mismo archivo y no se guarda dos veces.
  return zipSync({
    "[Content_Types].xml": xml(
      `<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`
    ),
    "_rels/.rels": xml(
      `<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
    ),
    "xl/workbook.xml": xml(
      `<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets><sheet name="${escapar(hoja.nombre.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`
    ),
    "xl/_rels/workbook.xml.rels": xml(
      `<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
    ),
    "xl/styles.xml": xml(
      `<styleSheet xmlns="${ns}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" numFmtId="4" applyFont="1" applyNumberFormat="1"/><xf numFmtId="4" applyNumberFormat="1"/></cellXfs></styleSheet>`
    ),
    "xl/worksheets/sheet1.xml": xml(xmlHoja(hoja)),
  }, { mtime: new Date(2000, 0, 1) });
}

export async function descargarExcel(hoja: HojaExcel, nombreArchivo: string): Promise<File> {
  const bytes = await crearExcel(hoja);
  const archivo = new File([bytes as BlobPart], nombreArchivo);
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nombreArchivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return archivo;
}
