// Facturas guardadas de un cliente: subir, buscar y descargar.
import { useCallback, useEffect, useState } from "react";
import { Download, Search, Upload } from "lucide-react";
import { contabilidad, mensajeDe, pesos, type FacturaGuardada, type ListadoFacturas } from "../../lib/contabilidad";
import { huboFacturas, resumenDeSubida, subirFacturasACliente } from "../../lib/facturasNube";
import type { LecturaFacturas } from "../../lib/facturas";
import { formatoFechaCorta } from "../../lib/obligaciones";
import { nitDelCliente } from "../../lib/preliminar";
import type { DatosContables } from "./Empresa";
import { ClavePdf } from "./ClavePdf";
import { Aviso, Cargando, Vacio, entrada, tarjeta } from "./ui";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const nombreMes = (m: string) => (m ? `${MESES[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}` : "Sin fecha");
const TIPO = { factura: "Factura", nota_credito: "Nota crédito", nota_debito: "Nota débito" };

export default function Facturas({ empresaId, nombreEmpresa, nitEmpresa }: DatosContables & { nombreEmpresa: string; nitEmpresa: string }) {
  const [datos, setDatos] = useState<ListadoFacturas | null>(null);
  const [mes, setMes] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [avance, setAvance] = useState("");
  const [clave, setClave] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);
  const [problemas, setProblemas] = useState<LecturaFacturas["problemas"]>([]);

  const cargar = useCallback(
    async (filtros: { mes?: string; q?: string }) => {
      const r = await contabilidad.facturas(empresaId, filtros);
      setDatos(r);
      setMes(r.mes ?? "");
    },
    [empresaId]
  );
  useEffect(() => {
    // Mientras se escribe se espera un momento antes de buscar.
    const espera = window.setTimeout(() => {
      cargar({ mes, q: busqueda.trim() }).catch((e) => setError(mensajeDe(e)));
    }, busqueda ? 300 : 0);
    return () => window.clearTimeout(espera);
  }, [cargar, mes, busqueda]);

  async function subir(archivos: File[]) {
    if (!archivos.length) return;
    setError(null);
    setExito(null);
    setProblemas([]);
    setAvance("Leyendo…");
    try {
      const { documentos } = await contabilidad.documentosConocidos(empresaId);
      const r = await subirFacturasACliente({
        empresaId, archivos, nit: nitDelCliente(nitEmpresa), nombreEmpresa, conocidos: documentos, clave, alAvanzar: setAvance,
      });
      setProblemas(r.problemas);
      if (!huboFacturas(r)) throw new Error(r.problemas[0] ? `No se guardó ningún archivo. ${r.problemas[0].motivo}` : "No se encontraron facturas en esos archivos.");
      setExito(resumenDeSubida(r));
      await cargar({ mes, q: busqueda.trim() });
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setAvance("");
    }
  }

  async function descargar(f: FacturaGuardada, cual: "xml" | "pdf") {
    setError(null);
    try {
      const { url } = await contabilidad.urlFactura(empresaId, f.id, cual);
      window.location.assign(url); // El enlace obliga a descargar: la pantalla no cambia.
    } catch (e) {
      setError(mensajeDe(e));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className={`${tarjeta} flex flex-wrap items-end justify-between gap-3 p-4`}>
        <div className="max-w-xl">
          <h2 className="font-display text-lg font-semibold text-ink">Facturas de {nombreEmpresa}</h2>
          <p className="text-sm text-ash">
            Sube ZIP, XML o PDF. Quedan guardados en la nube, disponibles para el equipo, y su IVA se usa en el token de la DIAN.
          </p>
          <div className="mt-2">
            <ClavePdf clave={clave} onClave={setClave} />
          </div>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-magenta px-4 py-2 text-sm font-semibold text-white hover:bg-magenta-deep">
          <Upload size={14} /> {avance || "Subir facturas"}
          <input
            type="file"
            accept=".xml,.zip,.pdf"
            multiple
            className="sr-only"
            disabled={avance !== ""}
            onChange={(e) => {
              void subir([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
        </label>
      </div>

      {error && <Aviso>{error}</Aviso>}
      {exito && <Aviso tipo="ok">{exito}</Aviso>}
      {problemas.length > 0 && (
        <Aviso tipo="nota">
          <p className="font-semibold">{problemas.length} archivo(s) con observaciones:</p>
          <ul className="mt-1 max-h-48 list-disc overflow-y-auto pl-5">
            {problemas.map((p, i) => (
              <li key={i}>
                {p.archivo}: {p.motivo}
              </li>
            ))}
          </ul>
        </Aviso>
      )}

      {datos === null && !error && <Cargando />}
      {datos && datos.total === 0 && <Vacio>Todavía no hay facturas guardadas de este cliente.</Vacio>}
      {datos && datos.total > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Mes" className={`${entrada} w-auto capitalize`} value={mes} disabled={Boolean(busqueda.trim())} onChange={(e) => setMes(e.target.value)}>
              {datos.meses.map((m) => (
                <option key={m} value={m}>
                  {nombreMes(m)}
                </option>
              ))}
            </select>
            <label className="relative min-w-[220px] flex-1">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ash-light" />
              <input
                className={`${entrada} pl-8`}
                placeholder="Buscar por número, nombre o NIT en todos los meses"
                aria-label="Buscar facturas"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
              />
            </label>
            <span className="text-xs text-ash">
              {datos.facturas.length}
              {datos.hayMas ? "+" : ""} de {datos.total} guardadas
            </span>
          </div>
          {datos.facturas.length === 0 && <Vacio>No hay facturas que coincidan.</Vacio>}
          <ul className="flex flex-col gap-2">
            {datos.facturas.map((f) => (
              <li key={f.id} className={`${tarjeta} flex flex-wrap items-center justify-between gap-3 p-3.5`}>
                <div className="min-w-0 flex-1 basis-full sm:basis-0">
                  <p className="truncate text-sm font-medium text-ink">{f.nombre || f.numero}</p>
                  <p className="text-xs text-ash">
                    {TIPO[f.tipo]} {f.numero}
                    {f.tercero && ` · ${f.emitida ? "Venta" : "Compra"}`}
                    {f.fecha && ` · ${formatoFechaCorta(f.fecha)}`}
                    {f.tercero && ` · NIT ${f.tercero}`}
                    {f.iva.filter((t) => t.valor > 0).map((t) => ` · IVA ${t.tarifa}% ${pesos(t.valor)}`)}
                    {f.sinIva > 0 && ` · Sin IVA ${pesos(f.sinIva)}`}
                  </p>
                  {!f.tieneXml && (
                    <p className={`text-[11px] ${f.ivaManual ? "text-folio-green" : "text-folio-amber"}`}>
                      {f.tienePdf ? "Solo PDF" : "Sin archivo"} ·{" "}
                      {f.ivaManual
                        ? "IVA revisado a mano"
                        : !f.relacionada
                          ? "sin relacionar con la DIAN"
                          : f.conDesglose
                            ? "IVA leído del PDF: revisar"
                            : "sin IVA por tarifa"}
                    </p>
                  )}
                  {f.subidaPor && <p className="text-[11px] text-ash-light">Subida por {f.subidaPor}</p>}
                </div>
                <p className="font-mono text-sm text-ink">{f.total > 0 ? pesos(f.total) : ""}</p>
                <div className="flex gap-1.5">
                  {(["pdf", "xml"] as const)
                    .filter((cual) => (cual === "xml" ? f.tieneXml : f.tienePdf))
                    .map((cual) => (
                      <button
                        key={cual}
                        type="button"
                        onClick={() => descargar(f, cual)}
                        aria-label={`Descargar ${cual.toUpperCase()} de ${f.numero}`}
                        className="inline-flex items-center gap-1 rounded-full border border-ink/15 bg-white px-3 py-1.5 text-xs font-semibold uppercase text-ink/80 hover:border-magenta/40 hover:text-magenta-deep"
                      >
                        <Download size={11} /> {cual}
                      </button>
                    ))}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
