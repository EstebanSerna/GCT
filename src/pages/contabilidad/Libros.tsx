// Libros contables: balance de prueba, diario y auxiliar por cuenta.
import { useState, type FormEvent } from "react";
import { contabilidad, descargarTabla, pesos, saldo, type Auxiliar, type Balance, type Diario, type LineaMovimiento, mensajeDe } from "../../lib/contabilidad";
import { descargarExcel } from "../../lib/excel";
import { guardarOriginal } from "../../lib/documentos";
import { balancePorNit, formatoNit, movimientoPorComprobante } from "../../lib/informes";
import { hoyISO } from "../../lib/tareas";
import type { DatosContables } from "./Empresa";
import { Aviso, Boton, Campo, Vacio, entrada, tarjeta } from "./ui";

type Libro = "balance" | "movimiento" | "diario" | "auxiliar";
type Movimientos = { hasta: string; lineas: LineaMovimiento[]; hayMas: boolean };
type Resultado =
  | { libro: "balance"; datos: Balance }
  | { libro: "movimiento"; datos: Movimientos }
  | { libro: "diario"; datos: Diario }
  | { libro: "auxiliar"; datos: Auxiliar };

const LIBROS: { id: Libro; titulo: string }[] = [
  { id: "balance", titulo: "Balance de prueba" },
  { id: "movimiento", titulo: "Movimiento por comprobante" },
  { id: "diario", titulo: "Libro diario" },
  { id: "auxiliar", titulo: "Auxiliar / mayor" },
];

const NIVELES = [
  { valor: 0, titulo: "Todas las cuentas" },
  { valor: 1, titulo: "Hasta clase (1 dígito)" },
  { valor: 2, titulo: "Hasta grupo (2 dígitos)" },
  { valor: 4, titulo: "Hasta cuenta (4 dígitos)" },
  { valor: 6, titulo: "Hasta subcuenta (6 dígitos)" },
];

const celda = "py-1.5 pr-3 text-right font-mono whitespace-nowrap";
const titulo = "border-b border-ink/10 text-left font-mono text-[10px] uppercase tracking-wider text-ash";

export default function Libros({ empresaId, cuentas, terceros, nombreEmpresa, nitEmpresa }: DatosContables & { nombreEmpresa: string; nitEmpresa: string }) {
  const hoy = hoyISO();
  const encabezado = { empresa: nombreEmpresa, nit: nitEmpresa };
  const [libro, setLibro] = useState<Libro>("balance");
  const [desde, setDesde] = useState(`${hoy.slice(0, 4)}-01-01`);
  const [hasta, setHasta] = useState(hoy);
  const [porTercero, setPorTercero] = useState(false);
  const [nivel, setNivel] = useState(0);
  const [cuenta, setCuenta] = useState("");
  const [tercero, setTercero] = useState("");
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function consultar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setOcupado(true);
    try {
      if (libro === "balance") {
        setResultado({ libro, datos: await contabilidad.balance(empresaId, { desde, hasta, porTercero: porTercero ? "1" : "" }) });
      } else if (libro === "movimiento") {
        setResultado({ libro, datos: await contabilidad.movimiento(empresaId, { desde, hasta }) });
      } else if (libro === "diario") {
        setResultado({ libro, datos: await contabilidad.diario(empresaId, { desde, hasta }) });
      } else {
        const codigo = cuenta.split("·")[0].trim();
        const documento = tercero.split("·")[0].trim();
        const elegido = terceros.find((t) => t.documento === documento);
        if (documento && !elegido) throw new Error("Ese tercero no existe.");
        setResultado({ libro, datos: await contabilidad.auxiliar(empresaId, { desde, hasta, cuenta: codigo, tercero: elegido?.id }) });
      }
    } catch (err) {
      setResultado(null);
      setError(mensajeDe(err));
    } finally {
      setOcupado(false);
    }
  }

  const archivo = (nombre: string) => `${nombre}-${nombreEmpresa.replace(/[^\p{L}\p{N}]+/gu, "-")}-${desde}-a-${hasta}.csv`;

  /** Cada informe que se descarga deja copia en el archivo del cliente. */
  const archivar = async (informe: File) => {
    const copia = await guardarOriginal(empresaId, informe, "informe", [desde, hasta].filter(Boolean), "Libros");
    if (copia.error) setError(copia.texto);
  };

  async function excelPorNit() {
    setError(null);
    try {
      const datos = await contabilidad.balance(empresaId, { desde, hasta, porTercero: "1" });
      await archivar(await descargarExcel(balancePorNit(datos, encabezado), archivo("balance-por-nit").replace(/csv$/, "xlsx")));
    } catch (err) {
      setError(mensajeDe(err));
    }
  }

  function descargar() {
    if (!resultado) return;
    if (resultado.libro === "movimiento") {
      descargarExcel(movimientoPorComprobante(resultado.datos.lineas, resultado.datos.hasta, encabezado), archivo("movimiento").replace(/csv$/, "xlsx"))
        .then(archivar)
        .catch((e) => setError(mensajeDe(e)));
    } else if (resultado.libro === "balance") {
      const filas = resultado.datos.filas.flatMap((f) => [
        [f.codigo, f.nombre, "", "", f.saldoAnterior, f.debitos, f.creditos, f.saldoFinal],
        ...f.terceros.map((t) => [f.codigo, f.nombre, t.documento, t.nombre, t.saldoAnterior, t.debitos, t.creditos, t.saldoFinal]),
      ]);
      void archivar(descargarTabla(["Código", "Cuenta", "NIT", "Tercero", "Saldo anterior", "Débitos", "Créditos", "Saldo final"], filas, archivo("balance")));
    } else {
      const informe = descargarTabla(
        ["Fecha", "Comprobante", "Origen", "Código", "Cuenta", "NIT", "Tercero", "Detalle", "Documento", "Débito", "Crédito", ...(resultado.libro === "auxiliar" ? ["Saldo"] : [])],
        resultado.datos.movimientos.map((m) => [
          m.fecha, m.comprobante, m.referencia, m.codigo, m.cuentaNombre, m.terceroDocumento, m.terceroNombre, m.descripcion, m.documentoRef, m.debito, m.credito,
          ...(resultado.libro === "auxiliar" ? [m.saldo ?? 0] : []),
        ]),
        archivo(resultado.libro)
      );
      void archivar(informe);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        {LIBROS.map((l) => (
          <button
            key={l.id}
            aria-pressed={libro === l.id}
            onClick={() => {
              setLibro(l.id);
              setResultado(null);
              setError(null);
            }}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium ${libro === l.id ? "bg-magenta text-white" : "bg-ash-light/15 text-ash hover:bg-ash-light/25"}`}
          >
            {l.titulo}
          </button>
        ))}
      </div>

      <form onSubmit={consultar} className={`${tarjeta} flex flex-wrap items-end gap-3 p-4`}>
        <Campo etiqueta="Desde">
          <input type="date" required className={entrada} value={desde} onChange={(e) => setDesde(e.target.value)} />
        </Campo>
        <Campo etiqueta="Hasta">
          <input type="date" required className={entrada} value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </Campo>
        {libro === "balance" && (
          <>
            <Campo etiqueta="Nivel de detalle">
              <select className={entrada} value={nivel} onChange={(e) => setNivel(Number(e.target.value))}>
                {NIVELES.map((n) => (
                  <option key={n.valor} value={n.valor}>
                    {n.titulo}
                  </option>
                ))}
              </select>
            </Campo>
            <label className="flex items-center gap-2 pb-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={porTercero}
                onChange={(e) => {
                  setPorTercero(e.target.checked);
                  setResultado(null);
                }}
              />{" "}
              Por tercero
            </label>
          </>
        )}
        {libro === "auxiliar" && (
          <>
            <Campo etiqueta="Cuenta (incluye subcuentas)" className="min-w-[220px] flex-1">
              <input required list="libro-cuentas" className={entrada} value={cuenta} onChange={(e) => setCuenta(e.target.value)} />
              <datalist id="libro-cuentas">
                {cuentas.map((c) => (
                  <option key={c.id} value={`${c.codigo} · ${c.nombre}`} />
                ))}
              </datalist>
            </Campo>
            <Campo etiqueta="Tercero (opcional)" className="min-w-[220px] flex-1">
              <input list="libro-terceros" className={entrada} value={tercero} onChange={(e) => setTercero(e.target.value)} />
              <datalist id="libro-terceros">
                {terceros.map((t) => (
                  <option key={t.id} value={`${t.documento} · ${t.nombre}`} />
                ))}
              </datalist>
            </Campo>
          </>
        )}
        <Boton type="submit" ocupado={ocupado}>
          Consultar
        </Boton>
        {resultado && (
          <Boton variante="secundario" onClick={descargar}>
            {resultado.libro === "movimiento" ? "Descargar Excel" : "Descargar"}
          </Boton>
        )}
        {libro === "balance" && (
          <Boton variante="secundario" onClick={excelPorNit}>
            Excel por NIT
          </Boton>
        )}
      </form>

      {error && <Aviso>{error}</Aviso>}
      {resultado?.libro === "balance" && <TablaBalance datos={resultado.datos} nivel={nivel} />}
      {resultado?.libro === "movimiento" && <TablaComprobantes datos={resultado.datos} />}
      {(resultado?.libro === "diario" || resultado?.libro === "auxiliar") && (
        <TablaMovimientos datos={resultado.datos} auxiliar={resultado.libro === "auxiliar" ? resultado.datos : null} />
      )}
    </div>
  );
}

function TablaBalance({ datos, nivel }: { datos: Balance; nivel: number }) {
  if (datos.filas.length === 0) return <Vacio>No hay movimientos contabilizados hasta esa fecha.</Vacio>;
  const t = datos.totales;
  const cuadra = t.debitos === t.creditos && t.finalDebito === t.finalCredito;
  const visibles = nivel ? datos.filas.filter((f) => f.nivel <= nivel) : datos.filas;
  return (
    <div className="flex flex-col gap-3">
      <Aviso tipo={cuadra ? "ok" : "error"}>
        {cuadra ? "El balance cuadra." : "El balance no cuadra."} Movimientos del periodo: débitos {pesos(t.debitos)} · créditos {pesos(t.creditos)}. Saldos
        finales: débito {pesos(t.finalDebito)} · crédito {pesos(t.finalCredito)}.
      </Aviso>
      <div className={`${tarjeta} overflow-x-auto px-4 py-2`}>
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className={titulo}>
              <th className="py-2 pr-3">Cuenta</th>
              <th className="py-2 pr-3 text-right">Saldo anterior</th>
              <th className="py-2 pr-3 text-right">Débitos</th>
              <th className="py-2 pr-3 text-right">Créditos</th>
              <th className="py-2 text-right">Saldo final</th>
            </tr>
          </thead>
          {visibles.map((f) => (
            <tbody key={f.codigo}>
              <tr className={`border-b border-ink/5 ${f.nivel <= 2 ? "font-semibold" : ""}`}>
                <td className="py-1.5 pr-3">
                  <span className="font-mono">{f.codigo}</span> {f.nombre}
                </td>
                <td className={celda}>{saldo(f.saldoAnterior)}</td>
                <td className={celda}>{pesos(f.debitos)}</td>
                <td className={celda}>{pesos(f.creditos)}</td>
                <td className={`${celda} pr-0`}>{saldo(f.saldoFinal)}</td>
              </tr>
              {f.terceros.map((x) => (
                <tr key={x.documento || "sin"} className="border-b border-ink/5 text-xs text-ash">
                  <td className="py-1 pl-6 pr-3">
                    {x.nombre} {x.documento}
                  </td>
                  <td className={celda}>{saldo(x.saldoAnterior)}</td>
                  <td className={celda}>{pesos(x.debitos)}</td>
                  <td className={celda}>{pesos(x.creditos)}</td>
                  <td className={`${celda} pr-0`}>{saldo(x.saldoFinal)}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <p className="text-xs text-ash">Db = saldo débito · Cr = saldo crédito. Solo incluye comprobantes contabilizados.</p>
    </div>
  );
}

function TablaComprobantes({ datos }: { datos: Movimientos }) {
  if (!datos.lineas.length) return <Vacio>No hay movimientos contabilizados en ese periodo.</Vacio>;
  const filas = datos.lineas.slice(0, 1000);
  const total = (n: "Db" | "Cr") => datos.lineas.filter((l) => l.naturaleza === n).reduce((s, l) => s + Math.round(l.valor * 100), 0) / 100;
  return (
    <div className="flex flex-col gap-3">
      <p className="font-mono text-xs text-ink">
        {datos.lineas.length} líneas · Débitos {pesos(total("Db"))} · Créditos {pesos(total("Cr"))}
      </p>
      <div className={`${tarjeta} overflow-x-auto px-4 py-2`}>
        <table className="w-full min-w-[900px] text-xs">
          <thead>
            <tr className={titulo}>
              {["Comprobante", "Documento", "Fecha", "Cuenta", "NIT", "Detalle", "Id"].map((t) => (
                <th key={t} className="py-2 pr-3">
                  {t}
                </th>
              ))}
              <th className="py-2 pr-3 text-right">Valor</th>
              <th className="py-2 text-right">Base</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((l, i) => (
              <tr key={i} className="border-b border-ink/5">
                <td className="py-1 pr-3">
                  {l.comprobante} {l.nombre}
                </td>
                <td className="py-1 pr-3 font-mono">{l.documento}</td>
                <td className="whitespace-nowrap py-1 pr-3 font-mono">{l.fecha}</td>
                <td className="py-1 pr-3 font-mono">{l.cuenta}</td>
                <td className="whitespace-nowrap py-1 pr-3 font-mono">{formatoNit(l.nit, l.dv)}</td>
                <td className="py-1 pr-3 text-ash">{l.detalle}</td>
                <td className="py-1 pr-3 font-mono">{l.naturaleza}</td>
                <td className={celda}>{pesos(l.valor)}</td>
                <td className={`${celda} pr-0`}>{l.valorBase ? pesos(l.valorBase) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {datos.lineas.length > filas.length && <p className="text-center text-xs text-ash">Se muestran 1.000 líneas; el Excel incluye todas las consultadas.</p>}
      {datos.hayMas && <p className="text-center text-xs text-folio-red">Hay más de 60.000 líneas: acorta el periodo.</p>}
    </div>
  );
}

function TablaMovimientos({ datos, auxiliar }: { datos: Diario; auxiliar: Auxiliar | null }) {
  const filas = datos.movimientos.slice(0, 1000);
  return (
    <div className="flex flex-col gap-3">
      <p className="font-mono text-xs text-ink">
        {auxiliar && `Saldo anterior ${saldo(auxiliar.saldoAnterior)} · `}Débitos {pesos(datos.debitos)} · Créditos {pesos(datos.creditos)}
        {auxiliar && ` · Saldo final ${saldo(auxiliar.saldoFinal)}`}
      </p>
      {filas.length === 0 ? (
        <Vacio>No hay movimientos contabilizados en ese periodo.</Vacio>
      ) : (
        <div className={`${tarjeta} overflow-x-auto px-4 py-2`}>
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className={titulo}>
                <th className="py-2 pr-3">Fecha</th>
                <th className="py-2 pr-3">Comprobante</th>
                <th className="py-2 pr-3">Cuenta</th>
                <th className="py-2 pr-3">Tercero y detalle</th>
                <th className="py-2 pr-3 text-right">Débito</th>
                <th className="py-2 pr-3 text-right">Crédito</th>
                {auxiliar && <th className="py-2 text-right">Saldo</th>}
              </tr>
            </thead>
            <tbody>
              {filas.map((m, i) => (
                <tr key={i} className="border-b border-ink/5 align-top">
                  <td className="whitespace-nowrap py-1.5 pr-3 font-mono text-xs">{m.fecha}</td>
                  <td className="whitespace-nowrap py-1.5 pr-3 font-mono text-xs">{m.comprobante}</td>
                  <td className="py-1.5 pr-3">
                    <span className="font-mono">{m.codigo}</span> {m.cuentaNombre}
                  </td>
                  <td className="py-1.5 pr-3 text-xs text-ash">{[m.terceroNombre, m.descripcion, m.documentoRef].filter(Boolean).join(" · ")}</td>
                  <td className={celda}>{m.debito ? pesos(m.debito) : ""}</td>
                  <td className={celda}>{m.credito ? pesos(m.credito) : ""}</td>
                  {auxiliar && <td className={`${celda} pr-0`}>{saldo(m.saldo ?? 0)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(datos.hayMas || datos.movimientos.length > filas.length) && (
        <p className="text-center text-xs text-ash">
          Se muestran {filas.length} movimientos. {datos.hayMas ? "Hay más de 5.000: acorta el periodo. " : "El archivo descargado incluye todos los consultados."}
        </p>
      )}
    </div>
  );
}
