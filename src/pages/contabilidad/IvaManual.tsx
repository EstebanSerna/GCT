// IVA por tarifa escrito a mano, para las facturas que el lector no logra leer.
// Solo se deja guardar si coincide con el IVA que reporta la DIAN.
import { useState, type FormEvent } from "react";
import { mensajeDe, pesos } from "../../lib/contabilidad";
import type { ValorIva } from "../../lib/facturas";
import type { DocumentoConocido } from "../../lib/pdf";
import { Boton, entrada } from "./ui";

const TARIFAS = [19, 5] as const;
/** Redondeos aceptados, en centavos: los mismos que revisa el servidor. */
const MARGEN_IVA = 200;
const MARGEN_BASE = 1000;

/** "119.327,73", "119327.73" o "119.327" → centavos. */
export function leerPesos(texto: string): number {
  const t = texto.replace(/[$\s]/g, "");
  if (!t) return 0;
  const normal = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
  return /^\d+(\.\d+)?$/.test(normal) ? Math.round(Number(normal) * 100) : Number.NaN;
}

const escribir = (centavos: number) => (centavos > 0 ? pesos(centavos / 100) : "");
type Campos = Record<(typeof TARIFAS)[number], { base: string; valor: string }>;

export function IvaManual({
  doc,
  inicial = [],
  onGuardar,
  onCerrar,
}: {
  doc: DocumentoConocido;
  inicial?: ValorIva[];
  onGuardar: (iva: ValorIva[]) => Promise<void>;
  onCerrar: () => void;
}) {
  const [campos, setCampos] = useState<Campos>(() => {
    const de = (t: number) => inicial.find((x) => x.tarifa === t);
    return {
      19: { base: escribir(de(19)?.base ?? 0), valor: escribir(de(19)?.valor ?? 0) },
      5: { base: escribir(de(5)?.base ?? 0), valor: escribir(de(5)?.valor ?? 0) },
    };
  });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Valor de la factura sin impuestos. */
  const sinImpuestos = doc.total - doc.iva - doc.consumo;
  const filas = TARIFAS.map((tarifa) => ({ tarifa, base: leerPesos(campos[tarifa].base), valor: leerPesos(campos[tarifa].valor) }));
  const malEscrito = filas.some((f) => Number.isNaN(f.base) || Number.isNaN(f.valor));
  const usadas = filas.filter((f) => f.base > 0 || f.valor > 0);
  const suma = usadas.reduce((s, f) => s + f.valor, 0);
  const bases = usadas.reduce((s, f) => s + f.base, 0);
  const cuadra = !malEscrito && usadas.length > 0 && Math.abs(suma - doc.iva) <= MARGEN_IVA;
  const basesBien = bases <= sinImpuestos + MARGEN_BASE;

  // Al escribir la base se calcula su IVA, y al revés.
  function cambiar(tarifa: (typeof TARIFAS)[number], campo: "base" | "valor", texto: string) {
    const n = leerPesos(texto);
    const otro = campo === "base" ? "valor" : "base";
    const calculado = Number.isNaN(n) ? "" : escribir(Math.round(campo === "base" ? (n * tarifa) / 100 : (n * 100) / tarifa));
    setCampos((c) => ({ ...c, [tarifa]: { ...c[tarifa], [campo]: texto, [otro]: calculado } }));
  }
  const fila = (tarifa: number, valor: number) => ({ base: escribir(Math.round((valor * 100) / tarifa)), valor: escribir(valor) });
  const todoA = (tarifa: 19 | 5) => setCampos({ 19: { base: "", valor: "" }, 5: { base: "", valor: "" }, [tarifa]: fila(tarifa, doc.iva) });
  const cabe = (tarifa: number) => (doc.iva * 100) / tarifa <= sinImpuestos + MARGEN_BASE;
  const iva5 = filas[1].valor;
  const puedeCompletar = iva5 > 0 && iva5 < doc.iva && !cuadra;

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setGuardando(true);
    try {
      await onGuardar(usadas);
      onCerrar();
    } catch (x) {
      setError(mensajeDe(x));
      setGuardando(false);
    }
  }

  const chip = "rounded-full border border-ink/15 bg-white px-3 py-1 text-xs font-semibold text-ink/80 hover:border-magenta/40 hover:text-magenta-deep disabled:opacity-40";
  return (
    <form onSubmit={guardar} className="mt-2 w-full rounded-lg border border-magenta/25 bg-white p-3 text-xs">
      <p className="text-ash">
        La DIAN reporta <strong className="text-ink">IVA {pesos(doc.iva / 100)}</strong> sobre un valor sin impuestos de {pesos(sinImpuestos / 100)}.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {TARIFAS.map((t) => (
          <button key={t} type="button" className={chip} disabled={!cabe(t)} onClick={() => todoA(t)}>
            Todo el IVA es del {t} %
          </button>
        ))}
        {puedeCompletar && (
          <button type="button" className={chip} onClick={() => setCampos((c) => ({ ...c, 19: fila(19, doc.iva - iva5) }))}>
            Completar con el 19 %
          </button>
        )}
      </div>
      <div className="mt-2 grid max-w-md grid-cols-[auto_1fr_1fr] items-center gap-2">
        <span />
        <span className="font-mono text-[10px] uppercase tracking-wider text-ash">Base</span>
        <span className="font-mono text-[10px] uppercase tracking-wider text-ash">IVA</span>
        {TARIFAS.map((t) => (
          <div key={t} className="contents">
            <span className="font-semibold text-ink">{t} %</span>
            {(["base", "valor"] as const).map((campo) => (
              <input
                key={campo}
                inputMode="decimal"
                aria-label={`${campo === "base" ? "Base" : "IVA"} del ${t} %`}
                className={`${entrada} py-1.5 text-right font-mono text-xs`}
                value={campos[t][campo]}
                onChange={(e) => cambiar(t, campo, e.target.value)}
              />
            ))}
          </div>
        ))}
      </div>
      <p className="mt-2">
        <span className={cuadra ? "text-folio-green" : "text-folio-amber"}>
          IVA escrito {pesos(suma / 100)} {cuadra ? "· coincide con la DIAN" : `· faltan ${pesos((doc.iva - suma) / 100)}`}
        </span>
        <span className="text-ash"> · Sin IVA {pesos(Math.max(0, sinImpuestos - bases) / 100)}</span>
      </p>
      {malEscrito && <p className="mt-1 text-folio-red">Escribe los valores solo con números, por ejemplo 119.327,73.</p>}
      {!basesBien && <p className="mt-1 text-folio-red">Las bases suman más que el valor de la factura sin impuestos.</p>}
      {error && (
        <p role="alert" className="mt-1 text-folio-red">
          {error}
        </p>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <Boton variante="secundario" className="px-3 py-1.5 text-xs" onClick={onCerrar}>
          Cancelar
        </Boton>
        <Boton type="submit" className="px-3 py-1.5 text-xs" ocupado={guardando} disabled={!cuadra || !basesBien}>
          Guardar IVA
        </Boton>
      </div>
    </form>
  );
}
