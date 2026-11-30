// Informe preliminar: token de la DIAN de cualquier empresa → movimiento y
// balance de prueba. No se envía ni se guarda nada.
import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, Download, Upload } from "lucide-react";
import { pesos, saldo, mensajeDe } from "../../lib/contabilidad";
import { descargarExcel } from "../../lib/excel";
import { leerArchivo } from "../../lib/importacion";
import { balancePorNit, formatoNit, movimientoPorComprobante } from "../../lib/informes";
import { formatoFechaCorta } from "../../lib/obligaciones";
import { NOMBRE_CLASE, generarPreliminar, leerToken, type Lectura, type Preliminar as Informe } from "../../lib/preliminar";
import { Aviso, Boton, Campo, entrada, tarjeta } from "./ui";

const celda = "py-1.5 pr-3 text-right font-mono whitespace-nowrap";
const titulo = "border-b border-ink/10 text-left font-mono text-[10px] uppercase tracking-wider text-ash";

export default function Preliminar() {
  const [lectura, setLectura] = useState<Lectura | null>(null);
  const [informe, setInforme] = useState<Informe | null>(null);
  const [archivo, setArchivo] = useState("");
  const [leyendo, setLeyendo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function subir(f: File | undefined) {
    if (!f) return;
    setError(null);
    setInforme(null);
    setLectura(null);
    setLeyendo(true);
    try {
      const hojas = await leerArchivo(f);
      const hoja = hojas.find((h) => h.filas.length > 1);
      if (!hoja) throw new Error("El archivo está vacío.");
      const leido = leerToken(hoja.filas);
      setArchivo(f.name);
      setLectura(leido);
      setInforme(generarPreliminar(leido, leido.candidatos[0].nit));
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setLeyendo(false);
    }
  }

  function cambiarEmpresa(nit: string) {
    if (!lectura) return;
    setError(null);
    try {
      setInforme(generarPreliminar(lectura, nit));
    } catch (e) {
      setInforme(null);
      setError(mensajeDe(e));
    }
  }

  async function descargar(cual: "movimiento" | "balance") {
    if (!informe) return;
    setError(null);
    try {
      const encabezado = {
        empresa: `${informe.empresa.nombre} (PRELIMINAR DIAN)`,
        nit: formatoNit(informe.empresa.nit),
      };
      const hoja =
        cual === "balance" ? balancePorNit(informe.balance, encabezado) : movimientoPorComprobante(informe.movimiento, informe.hasta, encabezado);
      const nombre = informe.empresa.nombre.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 60);
      await descargarExcel(hoja, `${cual}-preliminar-${nombre}-${informe.desde}-a-${informe.hasta}.xlsx`);
    } catch (e) {
      setError(mensajeDe(e));
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-10">
      <Link to="/contabilidad" className="mb-4 inline-flex items-center gap-1 font-mono text-xs uppercase tracking-wide text-ash hover:text-magenta-deep">
        <ChevronLeft size={14} /> Contabilidad
      </Link>
      <h1 className="font-display text-3xl font-semibold text-ink">Informe preliminar desde la DIAN</h1>
      <p className="mt-2 max-w-2xl text-sm text-ash">
        Sube el Excel de documentos descargado de la DIAN, de cualquier empresa, y obtén el movimiento y el balance de prueba. El archivo se procesa
        en tu navegador: no se envía ni se guarda en GCT.
      </p>

      <label className="mt-5 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-magenta px-4 py-2 text-sm font-semibold text-white hover:bg-magenta-deep">
        <Upload size={14} /> {leyendo ? "Leyendo…" : "Elegir token (.xlsx)"}
        <input
          type="file"
          accept=".xlsx"
          className="sr-only"
          disabled={leyendo}
          onChange={(e) => {
            void subir(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      {archivo && lectura && <p className="mt-2 text-xs text-ash">Archivo: {archivo}</p>}
      {error && (
        <div className="mt-4">
          <Aviso>{error}</Aviso>
        </div>
      )}

      {lectura && informe && (
        <div className="mt-6 flex flex-col gap-5">
          <div className={`${tarjeta} flex flex-wrap items-end justify-between gap-4 p-4`}>
            <Campo etiqueta="Empresa del reporte" className="min-w-[260px] flex-1">
              <select className={entrada} value={informe.empresa.nit} onChange={(e) => cambiarEmpresa(e.target.value)}>
                {lectura.candidatos.map((c) => (
                  <option key={c.nit} value={c.nit}>
                    {c.nombre} · {formatoNit(c.nit)} ({c.documentos} documentos)
                  </option>
                ))}
              </select>
            </Campo>
            <p className="pb-2 text-sm text-ink">
              Del {formatoFechaCorta(informe.desde)} al {formatoFechaCorta(informe.hasta)}
            </p>
            <div className="flex flex-wrap gap-2">
              <Boton onClick={() => descargar("movimiento")}>
                <Download size={14} /> Movimiento
              </Boton>
              <Boton onClick={() => descargar("balance")}>
                <Download size={14} /> Balance de prueba
              </Boton>
            </div>
          </div>

          <Aviso tipo="nota">
            <p className="font-semibold">Informe preliminar</p>
            <ul className="mt-1 list-disc pl-5">
              {informe.avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </Aviso>

          <section className={`${tarjeta} overflow-x-auto px-4 py-2`}>
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className={titulo}>
                  <th className="py-2 pr-3">Documentos incluidos</th>
                  <th className="py-2 pr-3 text-right">Cantidad</th>
                  <th className="py-2 pr-3 text-right">Base</th>
                  <th className="py-2 pr-3 text-right">IVA</th>
                  <th className="py-2 pr-3 text-right">Consumo</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {informe.resumen.map((r) => (
                  <tr key={r.clase} className="border-b border-ink/5">
                    <td className="py-1.5 pr-3">{NOMBRE_CLASE[r.clase]}</td>
                    <td className={celda}>{r.cantidad}</td>
                    <td className={celda}>{pesos(r.base)}</td>
                    <td className={celda}>{pesos(r.iva)}</td>
                    <td className={celda}>{pesos(r.consumo)}</td>
                    <td className={`${celda} pr-0`}>{pesos(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {informe.excluidos.length > 0 && (
              <p className="py-2 text-xs text-ash">No incluidos: {informe.excluidos.map((x) => `${x.cantidad} · ${x.motivo}`).join("; ")}.</p>
            )}
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-ink">Balance de prueba</h2>
            <p className="mt-1 text-sm text-ash">
              Débitos {pesos(informe.balance.totales.debitos)} · Créditos {pesos(informe.balance.totales.creditos)} · {informe.movimiento.length} líneas
              de movimiento
            </p>
            <div className={`${tarjeta} mt-3 overflow-x-auto px-4 py-2`}>
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className={titulo}>
                    <th className="py-2 pr-3">Cuenta</th>
                    <th className="py-2 pr-3 text-right">Débitos</th>
                    <th className="py-2 pr-3 text-right">Créditos</th>
                    <th className="py-2 text-right">Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {informe.balance.filas.map((f) => (
                    <tr key={f.codigo} className={`border-b border-ink/5 ${f.nivel <= 2 ? "font-semibold" : ""}`}>
                      <td className="py-1.5 pr-3">
                        <span className="font-mono">{f.codigo}</span> {f.nombre}
                      </td>
                      <td className={celda}>{pesos(f.debitos)}</td>
                      <td className={celda}>{pesos(f.creditos)}</td>
                      <td className={`${celda} pr-0`}>{saldo(f.saldoFinal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-ash">El Excel del balance trae además el detalle por NIT.</p>
          </section>
        </div>
      )}
    </div>
  );
}
