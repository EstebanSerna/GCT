// Cargar muchas obligaciones desde un Excel (solo gerencia). Primero muestra
// qué pasaría; no cambia ni repite lo que ya está cargado.
import { useState, type ChangeEvent } from "react";
import { useApp } from "../context/AppContext";
import { api, type FilaObligacion, type ResultadoImportarObligaciones } from "../lib/api";
import { leerArchivo, normalizar, type Celda } from "../lib/importacion";
import { hoyISO } from "../lib/tareas";
import { Aviso, Boton, Campo, entrada, tarjeta } from "../pages/contabilidad/ui";

const COLUMNAS: Record<Exclude<keyof FilaObligacion, "fila">, string[]> = {
  cliente: ["cliente", "razon social", "nombre cliente"],
  nit: ["nit", "identificacion"],
  tipo: ["tipo de impuesto", "tipo de obligacion", "tipo"],
  obligacion: ["obligacion", "descripcion", "detalle"],
  vencimiento: ["vencimiento", "fecha de vencimiento", "fecha vencimiento"],
};

/** "05/01/2027" o "2027-01-05" → "2027-01-05"; lo demás se deja igual para que se reporte. */
function aFecha(v: Celda): string {
  const t = String(v ?? "").trim();
  const m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : t.slice(0, 10);
}

async function leerObligaciones(archivo: File): Promise<FilaObligacion[]> {
  for (const hoja of await leerArchivo(archivo)) {
    for (let i = 0; i < Math.min(hoja.filas.length, 10); i++) {
      const titulos = hoja.filas[i].map(normalizar);
      const en = Object.fromEntries(
        Object.entries(COLUMNAS).map(([campo, nombres]) => [campo, nombres.map((n) => titulos.indexOf(n)).find((x) => x >= 0) ?? -1])
      );
      if ((en.cliente < 0 && en.nit < 0) || en.tipo < 0 || en.vencimiento < 0) continue;
      const celda = (fila: Celda[], campo: string) => (en[campo] < 0 ? "" : String(fila[en[campo]] ?? "").trim());
      return hoja.filas
        .slice(i + 1)
        .map((fila, j) => ({
          fila: i + j + 2,
          cliente: celda(fila, "cliente"),
          nit: celda(fila, "nit"),
          tipo: celda(fila, "tipo"),
          obligacion: celda(fila, "obligacion"),
          vencimiento: aFecha(en.vencimiento < 0 ? "" : fila[en.vencimiento]),
        }))
        .filter((f) => f.cliente || f.nit || f.tipo);
    }
  }
  throw new Error("No encontré las columnas. El archivo necesita Cliente (o NIT), Tipo de Impuesto, Obligación y Vencimiento.");
}

export function ImportarObligaciones({ onCerrar }: { onCerrar: () => void }) {
  const { recargarClientes } = useApp();
  const [filas, setFilas] = useState<FilaObligacion[] | null>(null);
  const [desde, setDesde] = useState(() => `${hoyISO().slice(0, 8)}01`);
  const [resultado, setResultado] = useState<ResultadoImportarObligaciones | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function hacer(accion: () => Promise<void>) {
    setError(null);
    setOcupado(true);
    try {
      await accion();
    } catch (x) {
      setError(x instanceof Error ? x.message : "No se pudo leer el archivo.");
    } finally {
      setOcupado(false);
    }
  }

  function elegir(e: ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0];
    e.target.value = "";
    if (!archivo) return;
    setResultado(null);
    setFilas(null);
    void hacer(async () => {
      const leidas = await leerObligaciones(archivo);
      setFilas(leidas);
      setResultado(await api.importarObligaciones({ filas: leidas, desde, aplicar: false }));
    });
  }

  const revisar = (fecha: string) => {
    setDesde(fecha);
    setResultado(null);
    if (filas && fecha) void hacer(async () => setResultado(await api.importarObligaciones({ filas, desde: fecha, aplicar: false })));
  };

  const cargar = () =>
    void hacer(async () => {
      if (!filas) return;
      setResultado(await api.importarObligaciones({ filas, desde, aplicar: true }));
      await recargarClientes();
    });

  return (
    <div className={`${tarjeta} mt-5 flex flex-col gap-3 border-magenta/25 p-4`}>
      <p className="font-display text-base font-semibold text-ink">Cargar obligaciones desde Excel</p>
      <p className="text-xs text-ash">
        Columnas: Cliente (o NIT), Tipo de Impuesto, Obligación y Vencimiento. Las nuevas entran como pendientes; lo que ya está cargado no se
        cambia ni se repite.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Campo etiqueta="Cargar las que vencen desde">
          <input type="date" className={entrada} value={desde} onChange={(e) => revisar(e.target.value)} />
        </Campo>
        <label className="cursor-pointer rounded-full border border-ink/15 bg-white px-4 py-2 text-sm font-semibold text-ink hover:border-magenta/40 hover:text-magenta-deep">
          Escoger archivo
          <input type="file" accept=".xlsx,.csv" className="sr-only" onChange={elegir} disabled={ocupado} />
        </label>
      </div>
      {ocupado && <p className="text-xs text-ash">Revisando…</p>}
      {error && <Aviso>{error}</Aviso>}
      {resultado && (
        <div role="status" className="rounded-lg border border-ink/10 bg-white p-3 text-sm text-ink">
          <p className="font-semibold">
            {resultado.aplicado ? "Cargadas" : "Se van a cargar"}: {resultado.nuevas} obligaciones de {resultado.clientes} clientes
          </p>
          <ul className="mt-1 text-xs text-ash">
            <li>Ya estaban cargadas: {resultado.repetidas}</li>
            <li>Vencen antes de la fecha escogida: {resultado.anteriores}</li>
            {resultado.invalidas.total > 0 && (
              <li className="text-folio-red">
                Con datos incompletos o mal escritos: {resultado.invalidas.total} (filas {resultado.invalidas.filas.join(", ")}
                {resultado.invalidas.total > resultado.invalidas.filas.length ? "…" : ""})
              </li>
            )}
            {resultado.sinClienteTotal > 0 && <li className="text-folio-red">De clientes que no existen o están retirados: {resultado.sinClienteTotal}</li>}
          </ul>
          {resultado.sinCliente.length > 0 && (
            <details className="mt-1 text-xs text-ash">
              <summary className="cursor-pointer">Ver esos nombres</summary>
              <ul className="mt-1 list-disc pl-5">
                {resultado.sinCliente.map((c) => (
                  <li key={c.nombre}>
                    {c.nombre} ({c.filas})
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Boton variante="secundario" onClick={onCerrar}>
          {resultado?.aplicado ? "Cerrar" : "Cancelar"}
        </Boton>
        {resultado && !resultado.aplicado && (
          <Boton onClick={cargar} ocupado={ocupado} disabled={resultado.nuevas === 0}>
            Cargar {resultado.nuevas}
          </Boton>
        )}
      </div>
    </div>
  );
}
