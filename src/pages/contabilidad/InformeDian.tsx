// Resultado del token de un cliente: resumen, movimiento y balance de prueba
// preliminares. Se calcula en el navegador; no guarda nada.
import { useState } from "react";
import { Download } from "lucide-react";
import { pesos, saldo, mensajeDe } from "../../lib/contabilidad";
import { descargarExcel } from "../../lib/excel";
import { guardarOriginal } from "../../lib/documentos";
import { balancePorNit, desgloseDeIva, formatoNit, movimientoPorComprobante } from "../../lib/informes";
import { formatoFechaCorta } from "../../lib/obligaciones";
import { NOMBRE_CLASE, type Preliminar } from "../../lib/preliminar";
import { Aviso, Boton, tarjeta } from "./ui";

const celda = "py-1.5 pr-3 text-right font-mono whitespace-nowrap";
const titulo = "border-b border-ink/10 text-left font-mono text-[10px] uppercase tracking-wider text-ash";

export function InformeDian({ informe, nombreCliente, empresaId }: { informe: Preliminar; nombreCliente: string; empresaId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [copia, setCopia] = useState<{ texto: string; error: boolean } | null>(null);

  async function descargar(cual: "movimiento" | "balance" | "iva") {
    setError(null);
    setCopia(null);
    try {
      const encabezado = { empresa: `${nombreCliente} (PRELIMINAR DIAN)`, nit: formatoNit(informe.empresa.nit) };
      const hoja =
        cual === "balance"
          ? balancePorNit(informe.balance, encabezado)
          : cual === "iva"
            ? desgloseDeIva(informe, NOMBRE_CLASE, encabezado)
            : movimientoPorComprobante(informe.movimiento, informe.hasta, encabezado);
      const nombre = nombreCliente.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 60);
      const archivo = await descargarExcel(hoja, `${cual === "iva" ? "desglose-iva" : cual}-preliminar-${nombre}-${informe.desde}-a-${informe.hasta}.xlsx`);
      setCopia(await guardarOriginal(empresaId, archivo, "informe", [informe.desde, informe.hasta], "Preliminar DIAN"));
    } catch (e) {
      setError(mensajeDe(e));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {copia && <Aviso tipo={copia.error ? "error" : "ok"}>{copia.texto}</Aviso>}
      <div className={`${tarjeta} flex flex-wrap items-center justify-between gap-3 p-4`}>
        <div>
          <h3 className="font-display text-lg font-semibold text-ink">Informe preliminar</h3>
          <p className="text-sm text-ash">
            Del {formatoFechaCorta(informe.desde)} al {formatoFechaCorta(informe.hasta)} · {informe.movimiento.length} líneas de movimiento
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Boton onClick={() => descargar("movimiento")}>
            <Download size={14} /> Movimiento
          </Boton>
          <Boton onClick={() => descargar("balance")}>
            <Download size={14} /> Balance de prueba
          </Boton>
          <Boton onClick={() => descargar("iva")}>
            <Download size={14} /> Desglose de IVA
          </Boton>
        </div>
      </div>
      {error && <Aviso>{error}</Aviso>}

      <Aviso tipo="nota">
        <ul className="list-disc pl-5">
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

      <section className={`${tarjeta} overflow-x-auto px-4 py-3`}>
        <h4 className="text-sm font-semibold text-ink">IVA por tarifa</h4>
        <table className="mt-1 w-full min-w-[520px] text-sm">
          <thead>
            <tr className={titulo}>
              <th className="py-2 pr-3">Documentos</th>
              <th className="py-2 pr-3">Tarifa</th>
              <th className="py-2 pr-3 text-right">Cantidad</th>
              <th className="py-2 pr-3 text-right">Base</th>
              <th className="py-2 text-right">IVA</th>
            </tr>
          </thead>
          <tbody>
            {informe.iva.resumen.map((r) => (
              <tr key={`${r.clase}-${r.concepto}`} className={`border-b border-ink/5 ${r.concepto === "Por separar" ? "text-folio-amber" : ""}`}>
                <td className="py-1.5 pr-3">{NOMBRE_CLASE[r.clase]}</td>
                <td className="py-1.5 pr-3">{r.concepto}</td>
                <td className={celda}>{r.cantidad}</td>
                <td className={celda}>{pesos(r.base)}</td>
                <td className={`${celda} pr-0`}>{pesos(r.iva)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="py-2 text-xs text-ash">Un documento con varias tarifas aparece en cada una de ellas.</p>
      </section>

      <details className={`${tarjeta} p-4`}>
        <summary className="cursor-pointer text-sm font-semibold text-ink">
          Ver balance de prueba · débitos {pesos(informe.balance.totales.debitos)} · créditos {pesos(informe.balance.totales.creditos)}
        </summary>
        <div className="mt-3 overflow-x-auto">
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
      </details>
    </div>
  );
}
