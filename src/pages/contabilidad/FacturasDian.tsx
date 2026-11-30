// Subida de las facturas para separar el IVA por tarifa, lista de las que
// faltan (con ingreso a mano) y revisión de las leídas de un PDF.
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Upload } from "lucide-react";
import { pesos } from "../../lib/contabilidad";
import type { LecturaFacturas, ValorIva } from "../../lib/facturas";
import type { DocumentoConocido } from "../../lib/pdf";
import { formatoFechaCorta } from "../../lib/obligaciones";
import { NOMBRE_CLASE, documentosDelInforme, type DetalleIva, type Preliminar } from "../../lib/preliminar";
import { ClavePdf } from "./ClavePdf";
import { IvaManual } from "./IvaManual";
import { tarjeta } from "./ui";

const enlace = "text-magenta-deep underline disabled:opacity-50";

export function FacturasDian({
  informe,
  cargadas,
  problemas,
  ocupado,
  avance,
  empresaId,
  bloqueado,
  onSubir,
  clave,
  onClave,
  conPdf,
  onEscribirIva,
  onVerPdf,
}: {
  informe: Preliminar | null;
  cargadas: number;
  problemas: LecturaFacturas["problemas"];
  ocupado: boolean;
  avance: string;
  empresaId: string;
  bloqueado: boolean;
  onSubir: (archivos: File[], destino?: DocumentoConocido) => void;
  clave: string;
  onClave: (clave: string) => void;
  /** CUFE de los documentos que ya tienen su PDF guardado. */
  conPdf: Set<string>;
  onEscribirIva: (doc: DocumentoConocido, iva: ValorIva[]) => Promise<void>;
  onVerPdf: (cufe: string) => void;
}) {
  const iva = informe?.iva;
  const documentos = informe ? new Map(documentosDelInforme(informe).map((d) => [d.cufe, d])) : new Map<string, DocumentoConocido>();
  const leidas = iva?.detalle.filter((d) => d.desglose.origen === "pdf" || d.desglose.origen === "manual") ?? [];
  const porRevisar = leidas.filter((d) => d.desglose.origen === "pdf").length;
  /** Documento con el formulario abierto. */
  const [abierto, setAbierto] = useState<string | null>(null);
  const [verRevision, setVerRevision] = useState(false);

  const renglon = (d: DetalleIva, acciones: ReactNode, detalle?: ReactNode) => {
    const doc = documentos.get(d.cufe);
    return (
      <li key={`${d.cufe}-${d.referencia}`} className="flex flex-wrap items-center justify-between gap-x-3 border-b border-ink/5 py-1.5">
        <span className="min-w-0">
          <span className="font-mono">{d.referencia}</span> · {d.nombre} · {NOMBRE_CLASE[d.clase]} · {formatoFechaCorta(d.fecha)}
          {detalle}
        </span>
        <span className="flex flex-wrap items-center gap-3">
          <span className="font-mono">IVA {pesos(d.iva / 100)}</span>
          {conPdf.has(d.cufe.toLowerCase()) && (
            <button type="button" className={enlace} onClick={() => onVerPdf(d.cufe)} aria-label={`Ver PDF de ${d.referencia}`}>
              Ver PDF
            </button>
          )}
          {acciones}
        </span>
        {doc && abierto === d.cufe && (
          <IvaManual doc={doc} inicial={d.desglose.tarifas} onGuardar={(valores) => onEscribirIva(doc, valores)} onCerrar={() => setAbierto(null)} />
        )}
      </li>
    );
  };
  const botonEscribir = (d: DetalleIva, texto: string) =>
    d.cufe &&
    abierto !== d.cufe && (
      <button type="button" className={enlace} disabled={bloqueado} onClick={() => setAbierto(d.cufe)} aria-label={`${texto} de ${d.referencia}`}>
        {texto}
      </button>
    );

  return (
    <div className={`${tarjeta} flex flex-col gap-3 p-4`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-xl">
          <h2 className="font-display text-lg font-semibold text-ink">Facturas para separar el IVA</h2>
          <p className="text-sm text-ash">
            Sube ZIP, XML o PDF, varios a la vez. Quedan guardados en la nube. El XML separa el IVA en 19 %, 5 % y lo que no causa IVA; de un PDF
            solo se toma cuando sus cifras cuadran con la DIAN. Si no se logra leer, escríbelo a mano.{" "}
            <Link className={enlace} to={`/contabilidad/${empresaId}/facturas`}>
              Ver las guardadas
            </Link>
          </p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-magenta px-4 py-2 text-sm font-semibold text-magenta-deep hover:bg-magenta/10">
          <Upload size={14} /> {ocupado ? avance || "Leyendo…" : "Subir facturas"}
          <input
            type="file"
            accept=".xml,.zip,.pdf"
            aria-label="Elegir facturas"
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

      <ClavePdf clave={clave} onClave={onClave} />

      {iva && (
        <p className="text-sm text-ink">
          <strong>{iva.conFactura}</strong> documentos con su factura
          {porRevisar > 0 && <span className="text-folio-amber"> ({porRevisar} leídos de PDF: revisar)</span>} ·{" "}
          <strong>{iva.deducidos}</strong> resueltos solo con el token ·{" "}
          <strong className={iva.pendientes.length ? "text-folio-amber" : ""}>{iva.pendientes.length}</strong> con IVA por separar
          {cargadas > 0 && iva.facturasSinDocumento > 0 && (
            <span className="text-ash"> · {iva.facturasSinDocumento} facturas cargadas no están en este token</span>
          )}
        </p>
      )}

      {iva && iva.pendientes.length > 0 && (
        <details open>
          <summary className="cursor-pointer text-sm font-semibold text-ink">Facturas que faltan ({iva.pendientes.length})</summary>
          <ul className="mt-2 max-h-[32rem] overflow-y-auto text-xs">
            {iva.pendientes.map((d) =>
              renglon(
                d,
                <>
                  {!conPdf.has(d.cufe.toLowerCase()) && documentos.has(d.cufe) && (
                    <label className={`cursor-pointer ${enlace}`}>
                      Adjuntar PDF
                      <input
                        type="file"
                        accept=".pdf"
                        className="sr-only"
                        aria-label={`Adjuntar PDF de ${d.referencia}`}
                        disabled={bloqueado}
                        onChange={(e) => {
                          onSubir([...(e.target.files ?? [])], documentos.get(d.cufe));
                          e.target.value = "";
                        }}
                      />
                    </label>
                  )}
                  {botonEscribir(d, "Escribir IVA")}
                </>,
                d.desglose.aviso && <span className="text-folio-red"> · {d.desglose.aviso}</span>
              )
            )}
          </ul>
        </details>
      )}

      {leidas.length > 0 && (
        <details onToggle={(e) => setVerRevision(e.currentTarget.open)}>
          <summary className="cursor-pointer text-sm font-semibold text-ink">
            Revisar las leídas de PDF y las escritas a mano ({leidas.length})
          </summary>
          {verRevision && (
            <ul className="mt-2 max-h-[32rem] overflow-y-auto text-xs">
              {leidas.map((d) => {
                const doc = documentos.get(d.cufe);
                const aMano = d.desglose.origen === "manual";
                return renglon(
                  d,
                  <>
                    {!aMano && doc && abierto !== d.cufe && (
                      <button
                        type="button"
                        className={enlace}
                        disabled={bloqueado}
                        aria-label={`Confirmar el IVA de ${d.referencia}`}
                        // Confirmar guarda lo leído como revisado; si falla, se abre para corregir.
                        onClick={() => onEscribirIva(doc, d.desglose.tarifas).catch(() => setAbierto(d.cufe))}
                      >
                        Está bien
                      </button>
                    )}
                    {botonEscribir(d, "Corregir")}
                  </>,
                  <span className={`block ${aMano ? "text-folio-green" : "text-folio-amber"}`}>
                    {d.desglose.tarifas.map((t) => `${t.tarifa} %: base ${pesos(t.base / 100)}, IVA ${pesos(t.valor / 100)}`).join(" · ")}
                    {d.desglose.sinIva > 0 && ` · sin IVA ${pesos(d.desglose.sinIva / 100)}`}
                    {aMano ? " · revisada" : " · leída del PDF"}
                  </span>
                );
              })}
            </ul>
          )}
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
