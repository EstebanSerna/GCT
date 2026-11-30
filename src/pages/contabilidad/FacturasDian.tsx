// Subida de las facturas (XML o ZIP) para separar el IVA por tarifa, y lista de
// las que todavía faltan.
import { Link } from "react-router-dom";
import { Upload } from "lucide-react";
import { pesos } from "../../lib/contabilidad";
import type { LecturaFacturas } from "../../lib/facturas";
import { formatoFechaCorta } from "../../lib/obligaciones";
import { NOMBRE_CLASE, type Preliminar } from "../../lib/preliminar";
import { tarjeta } from "./ui";

export function FacturasDian({
  informe,
  cargadas,
  problemas,
  ocupado,
  avance,
  empresaId,
  bloqueado,
  onSubir,
}: {
  informe: Preliminar | null;
  cargadas: number;
  problemas: LecturaFacturas["problemas"];
  ocupado: boolean;
  avance: string;
  empresaId: string;
  bloqueado: boolean;
  onSubir: (archivos: File[]) => void;
}) {
  const iva = informe?.iva;
  return (
    <div className={`${tarjeta} flex flex-col gap-3 p-4`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-xl">
          <h2 className="font-display text-lg font-semibold text-ink">Facturas para separar el IVA</h2>
          <p className="text-sm text-ash">
            Sube los XML o los ZIP de las facturas (y sus PDF), varios a la vez. Quedan guardadas en la nube y separan el IVA en 19 %, 5 % y lo que
            no causa IVA.{" "}
            <Link className="text-magenta-deep underline" to={`/contabilidad/${empresaId}/facturas`}>
              Ver las guardadas
            </Link>
          </p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-magenta px-4 py-2 text-sm font-semibold text-magenta-deep hover:bg-magenta/10">
          <Upload size={14} /> {ocupado ? avance || "Leyendo…" : "Subir facturas"}
          <input
            type="file"
            accept=".xml,.zip,.pdf"
            multiple
            className="sr-only"
            disabled={bloqueado}
            onChange={(e) => {
              onSubir([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
        </label>
      </div>

      {iva && (
        <p className="text-sm text-ink">
          <strong>{iva.conFactura}</strong> documentos con su factura · <strong>{iva.deducidos}</strong> resueltos solo con el token ·{" "}
          <strong className={iva.pendientes.length ? "text-folio-amber" : ""}>{iva.pendientes.length}</strong> con IVA por separar
          {cargadas > 0 && iva.facturasSinDocumento > 0 && (
            <span className="text-ash"> · {iva.facturasSinDocumento} facturas cargadas no están en este token</span>
          )}
        </p>
      )}

      {iva && iva.pendientes.length > 0 && (
        <details open={iva.pendientes.length <= 12}>
          <summary className="cursor-pointer text-sm font-semibold text-ink">Facturas que faltan ({iva.pendientes.length})</summary>
          <ul className="mt-2 max-h-72 overflow-y-auto text-xs">
            {iva.pendientes.map((d) => (
              <li key={`${d.tercero}-${d.referencia}-${d.clase}`} className="flex flex-wrap justify-between gap-x-3 border-b border-ink/5 py-1.5">
                <span className="min-w-0">
                  <span className="font-mono">{d.referencia}</span> · {d.nombre} · {NOMBRE_CLASE[d.clase]} · {formatoFechaCorta(d.fecha)}
                  {d.desglose.aviso && <span className="text-folio-red"> · {d.desglose.aviso}</span>}
                </span>
                <span className="font-mono">IVA {pesos(d.desglose.porSeparar / 100)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {problemas.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-folio-red">{problemas.length} archivo(s) no se usaron</summary>
          <ul className="mt-1.5 max-h-48 list-disc overflow-y-auto pl-5 text-xs text-ash">
            {problemas.map((p, i) => (
              <li key={i}>
                {p.archivo}: {p.motivo}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
