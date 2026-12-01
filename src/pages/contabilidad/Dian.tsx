// Token de la DIAN de un cliente: se sube, entrega el informe preliminar y,
// si se quiere, guarda los documentos para causarlos con la propuesta que sale
// de la propia contabilidad del cliente.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Upload } from "lucide-react";
import { contabilidad, mensajeDe, pesos, type DocumentoDian, type EstadoDian, type ListadoDian } from "../../lib/contabilidad";
import { leerArchivo } from "../../lib/importacion";
import { guardarOriginal } from "../../lib/documentos";
import { formatoNit } from "../../lib/informes";
import { documentosDelInforme, esDeLaEmpresa, generarPreliminar, leerToken, nitDelCliente, type Lectura } from "../../lib/preliminar";
import type { DocumentoConocido } from "../../lib/pdf";
import type { Factura, LecturaFacturas, ValorIva } from "../../lib/facturas";
import { huboFacturas, resumenDeSubida, subirFacturasACliente } from "../../lib/facturasNube";
import { InformeDian } from "./InformeDian";
import { FacturasDian } from "./FacturasDian";
import { formatoFechaCorta } from "../../lib/obligaciones";
import type { DatosContables } from "./Empresa";
import { Aviso, Boton, Cargando, Vacio, entrada, tarjeta } from "./ui";

const ESTADO: Record<EstadoDian, { titulo: string; chip: string }> = {
  pendiente: { titulo: "Por causar", chip: "bg-magenta/10 text-magenta-deep" },
  en_revision: { titulo: "En revisión", chip: "bg-folio-amber/15 text-folio-amber" },
  causado: { titulo: "Causados", chip: "bg-folio-green/15 text-folio-green" },
  omitido: { titulo: "Omitidos", chip: "bg-ink/10 text-ink/60" },
};
const CLASE: Record<string, string> = {
  compra: "Compra", venta: "Venta", soporte: "Doc. soporte", nomina: "Nómina", nota_compra: "Nota crédito compra", nota_venta: "Nota crédito venta", otro: "Otro",
};
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const nombreMes = (m: string) => `${MESES[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const conArgumento = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

interface Token {
  archivo: string;
  lectura: Lectura;
  nit: string;
}

export default function Dian({ empresaId, cuentas, nombreEmpresa, nitEmpresa }: DatosContables & { nombreEmpresa: string; nitEmpresa: string }) {
  const [token, setToken] = useState<Token | null>(null);
  const [guardado, setGuardado] = useState(false);
  const [facturas, setFacturas] = useState<Factura[]>([]);
  const [problemas, setProblemas] = useState<LecturaFacturas["problemas"]>([]);
  const [avance, setAvance] = useState("");
  const [clave, setClave] = useState("");
  const [conPdf, setConPdf] = useState<Set<string>>(new Set());
  const marcarPdf = (cufes: string[]) => setConPdf((antes) => new Set([...antes, ...cufes.map((c) => c.toLowerCase())]));
  const informe = useMemo(() => token && generarPreliminar(token.lectura, token.nit, facturas), [token, facturas]);
  const [datos, setDatos] = useState<ListadoDian | null>(null);
  const [mes, setMes] = useState("");
  const [filtro, setFiltro] = useState<EstadoDian>("pendiente");
  const [elegidos, setElegidos] = useState<Set<string>>(new Set());
  /** Cuenta escrita a mano, por tercero: sirve para todos sus documentos. */
  const [cuentaDe, setCuentaDe] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);
  const [rechazos, setRechazos] = useState<{ documento: string; motivo: string }[]>([]);
  /** Qué pasó al guardar el archivo del token en los documentos del cliente. */
  const [archivado, setArchivado] = useState<{ texto: string; error: boolean } | null>(null);

  const cargar = useCallback(
    async (cual: string) => {
      const r = await contabilidad.dian(empresaId, cual);
      setDatos(r);
      setMes(r.mes ?? "");
      setElegidos(new Set());
    },
    [empresaId]
  );
  useEffect(() => {
    cargar("").catch((e) => setError(mensajeDe(e)));
  }, [cargar]);

  const limpiar = () => {
    setError(null);
    setExito(null);
    setRechazos([]);
  };

  /** Lee el token, comprueba que sea de este cliente y arma el informe. No guarda. */
  async function subir(archivo: File | undefined) {
    if (!archivo) return;
    limpiar();
    setToken(null);
    setArchivado(null);
    setGuardado(false);
    setOcupado("subiendo");
    try {
      const hoja = (await leerArchivo(archivo)).find((h) => h.filas.length > 1);
      if (!hoja) throw new Error("El archivo está vacío.");
      const lectura = leerToken(hoja.filas);
      const duena = lectura.candidatos[0];
      let nit = nitDelCliente(nitEmpresa);
      if (!nit) {
        const confirma = window.confirm(
          `${nombreEmpresa} no tiene NIT registrado. El archivo parece ser de ${duena.nombre} (NIT ${formatoNit(duena.nit)}). ¿Corresponde a este cliente?`
        );
        if (!confirma) return;
        nit = duena.nit;
      } else if (!esDeLaEmpresa(lectura, nit)) {
        throw new Error(
          `Este archivo no es de ${nombreEmpresa} (NIT ${formatoNit(nit)}). Parece ser de ${duena.nombre} (NIT ${formatoNit(duena.nit)}). Elige ese cliente o sube el archivo correcto.`
        );
      }
      const prueba = generarPreliminar(lectura, nit); // Si el archivo no sirve, que falle aquí y se explique.
      setToken({ archivo: archivo.name, lectura, nit });
      // El archivo queda guardado apenas se comprueba que es de este cliente.
      const fechas = documentosDelInforme(prueba).map((d) => d.fecha).filter(Boolean);
      void guardarOriginal(empresaId, archivo, "token_dian", fechas).then(setArchivado);
      // Las facturas que ya están en la nube se usan sin volver a subirlas.
      const cufes = lectura.filas.map((f) => String(f["CUFE/CUDE"] ?? "").trim()).filter(Boolean);
      const guardadas = await contabilidad.consultarFacturas(empresaId, cufes);
      // Una factura guardada solo como PDF puede no traer el IVA por tarifa.
      agregarFacturas(
        guardadas.facturas.flatMap(({ iva, origen, tienePdf: _, ...f }) => (iva ? [{ ...f, iva, origen: origen === "xml" ? undefined : origen }] : []))
      );
      marcarPdf(guardadas.facturas.filter((f) => f.tienePdf).map((f) => f.cufe));
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setOcupado(null);
    }
  }

  const agregarFacturas = (nuevas: Factura[]) =>
    setFacturas((antes) => [...new Map([...antes, ...nuevas].map((f) => [f.cufe.toLowerCase(), f])).values()]);

  /** Lee las facturas, las guarda en la nube y actualiza el informe. */
  async function subirFacturas(archivos: File[], destino?: DocumentoConocido) {
    if (!archivos.length) return;
    limpiar();
    setProblemas([]);
    setOcupado("facturas");
    try {
      const delToken = informe ? documentosDelInforme(informe) : [];
      const { documentos } = await contabilidad.documentosConocidos(empresaId);
      const conocidos = [...new Map([...documentos, ...delToken].map((d) => [d.cufe.toLowerCase(), d])).values()];
      const r = await subirFacturasACliente({
        empresaId, archivos, nit: token?.nit ?? nitDelCliente(nitEmpresa), nombreEmpresa, conocidos, clave, destino, alAvanzar: setAvance,
      });
      setProblemas(r.problemas);
      if (!huboFacturas(r)) throw new Error(r.problemas[0] ? `No se guardó ningún archivo. ${r.problemas[0].motivo}` : "No se encontraron facturas en esos archivos.");
      // Lo que vino de un XML o se escribió a mano no se reemplaza con lo leído de un PDF.
      const firmes = new Set(facturas.filter((f) => f.origen !== "pdf").map((f) => f.cufe.toLowerCase()));
      agregarFacturas(r.facturas.filter((f) => !f.origen || !firmes.has(f.cufe.toLowerCase())));
      marcarPdf(r.conPdf);
      if (datos?.meses.length) await cargar(mes);
      setExito(resumenDeSubida(r));
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setOcupado(null);
      setAvance("");
    }
  }

  /** Guarda el IVA por tarifa escrito (o confirmado) a mano para un documento. */
  async function escribirIva(doc: DocumentoConocido, valores: ValorIva[]) {
    if (!token) return;
    limpiar();
    const partes = {
      emisor: doc.emitida ? token.nit : doc.tercero,
      emisorNombre: doc.emitida ? nombreEmpresa : doc.nombre,
      receptor: doc.emitida ? doc.tercero : token.nit,
      receptorNombre: doc.emitida ? doc.nombre : nombreEmpresa,
    };
    const tipo = doc.nota ? ("nota_credito" as const) : ("factura" as const);
    const { desglose } = await contabilidad.escribirIva(empresaId, {
      cufe: doc.cufe, numero: doc.referencia, fecha: doc.fecha, tipo, ...partes,
      total: doc.total, consumo: doc.consumo, ivaDocumento: doc.iva, iva: valores,
    });
    agregarFacturas([
      { archivo: "", cufe: doc.cufe, numero: doc.referencia, fecha: doc.fecha, tipo, ...partes, moneda: "COP", ...desglose, total: doc.total, origen: "manual" },
    ]);
    if (datos?.meses.length) await cargar(mes);
  }

  /** Abre el PDF en otra pestaña (se pide antes de esperar, para que el navegador lo permita). */
  async function verPdf(cufe: string) {
    const ventana = window.open("", "_blank");
    try {
      if (!ventana) throw new Error("Permite las ventanas emergentes de esta página para ver el PDF.");
      ventana.opener = null;
      ventana.location.href = (await contabilidad.verPdf(empresaId, cufe)).url;
    } catch (e) {
      ventana?.close();
      setError(mensajeDe(e));
    }
  }

  async function guardar() {
    if (!token) return;
    limpiar();
    setOcupado("guardando");
    try {
      const filas = token.lectura.filas.map((f, i) => ({ fila: i + 2, ...f }));
      const r = await contabilidad.cargarDian(empresaId, { filas, archivoNombre: token.archivo });
      setGuardado(true);
      setExito(
        `Documentos guardados: ${conArgumento(r.nuevos, "nuevo", "nuevos")}` +
          (r.repetidos ? ` y ${conArgumento(r.repetidos, "ya estaba", "ya estaban")}.` : ".")
      );
      setFiltro("pendiente");
      await cargar(r.meses.at(-1) ?? "");
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setOcupado(null);
    }
  }

  async function causar() {
    if (!datos) return;
    limpiar();
    setOcupado("causando");
    try {
      const documentos = datos.documentos
        .filter((d) => elegidos.has(d.id))
        .map((d) => ({ id: d.id, cuenta: cuentaDe[d.tercero]?.split("·")[0].trim() || undefined }));
      const r = await contabilidad.causarDian(empresaId, documentos);
      if (r.creados.length) setExito(`${conArgumento(r.creados.length, "comprobante quedó", "comprobantes quedaron")} en revisión.`);
      setRechazos(r.rechazados);
      await cargar(mes);
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setOcupado(null);
    }
  }

  async function omitir(d: DocumentoDian, omitido: boolean) {
    limpiar();
    try {
      await contabilidad.omitirDian(empresaId, d.id, omitido);
      await cargar(mes);
    } catch (e) {
      setError(mensajeDe(e));
    }
  }

  const todos = datos?.documentos ?? [];
  const visibles = todos.filter((d) => d.estado === filtro);
  const listo = (d: DocumentoDian) => d.propuesta !== null || Boolean(cuentaDe[d.tercero]?.trim());
  const alternar = (ids: string[], marcar: boolean) =>
    setElegidos((actual) => {
      const nuevo = new Set(actual);
      for (const id of ids) if (marcar) nuevo.add(id);
      else nuevo.delete(id);
      return nuevo;
    });
  const sinAvisos = visibles.filter((d) => d.propuesta && !d.avisos.length).map((d) => d.id);
  const listos = visibles.filter(listo).map((d) => d.id);

  return (
    <div className="flex flex-col gap-4">
      <div className={`${tarjeta} flex flex-wrap items-end justify-between gap-3 p-4`}>
        <div className="max-w-xl">
          <h2 className="font-display text-lg font-semibold text-ink">Token de la DIAN de {nombreEmpresa}</h2>
          <p className="text-sm text-ash">
            Sube el Excel de documentos que se descarga de la DIAN para este cliente. El archivo queda guardado en sus documentos y obtienes el
            movimiento y el balance de prueba preliminares; no se contabiliza nada hasta que lo pidas.
          </p>
          {token && <p className="mt-1 text-xs text-ash">Archivo: {token.archivo}</p>}
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-magenta px-4 py-2 text-sm font-semibold text-white hover:bg-magenta-deep">
          <Upload size={14} /> {ocupado === "subiendo" ? "Leyendo…" : "Subir token (.xlsx)"}
          <input
            type="file"
            accept=".xlsx"
            className="sr-only"
            disabled={ocupado !== null}
            onChange={(e) => {
              void subir(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>

      {error && <Aviso>{error}</Aviso>}
      {archivado && (
        <Aviso tipo={archivado.error ? "error" : "ok"}>
          {archivado.texto}{" "}
          <Link className="underline" to={`/contabilidad/${empresaId}/documentos`}>
            Ver documentos
          </Link>
        </Aviso>
      )}
      {exito && (
        <Aviso tipo="ok">
          {exito}{" "}
          {exito.includes("revisión") && (
            <Link className="underline" to={`/contabilidad/${empresaId}/comprobantes`}>
              Revisarlos
            </Link>
          )}
        </Aviso>
      )}
      {rechazos.length > 0 && (
        <Aviso tipo="nota">
          <p className="font-semibold">No se causaron:</p>
          <ul className="mt-1 list-disc pl-5">
            {rechazos.map((r, i) => (
              <li key={i}>
                {r.documento}: {r.motivo}
              </li>
            ))}
          </ul>
        </Aviso>
      )}

      {(token || Boolean(datos?.meses.length)) && (
        <FacturasDian
          informe={informe}
          cargadas={facturas.length}
          problemas={problemas}
          ocupado={ocupado === "facturas"}
          avance={avance}
          empresaId={empresaId}
          bloqueado={ocupado !== null}
          onSubir={subirFacturas}
          clave={clave}
          onClave={setClave}
          conPdf={conPdf}
          onEscribirIva={escribirIva}
          onVerPdf={verPdf}
        />
      )}

      {informe && (
        <>
          <InformeDian informe={informe} nombreCliente={nombreEmpresa} empresaId={empresaId} />
          <div className={`${tarjeta} flex flex-wrap items-center justify-between gap-3 p-4`}>
            <p className="max-w-xl text-sm text-ash">
              ¿Quieres contabilizarlo? Guarda los documentos en este cliente para causarlos con sus cuentas.
            </p>
            <Boton variante="secundario" ocupado={ocupado === "guardando"} disabled={guardado || ocupado !== null} onClick={guardar}>
              {guardado ? "Documentos guardados" : "Guardar documentos para causar"}
            </Boton>
          </div>
        </>
      )}

      {datos === null && !error && <Cargando />}

      {datos && datos.meses.length > 0 && (
        <>
          <h3 className="mt-2 font-display text-lg font-semibold text-ink">Documentos guardados para causar</h3>
          {cuentas.length === 0 && (
            <Aviso tipo="nota">
              Antes de causar hace falta la contabilidad del cliente.{" "}
              <Link className="underline" to={`/contabilidad/${empresaId}/importar`}>
                Importa el balance y el movimiento
              </Link>
              : de ahí salen las propuestas.
            </Aviso>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Mes"
              className={`${entrada} w-auto capitalize`}
              value={mes}
              onChange={(e) => {
                limpiar();
                cargar(e.target.value).catch((err) => setError(mensajeDe(err)));
              }}
            >
              {datos.meses.map((m) => (
                <option key={m} value={m}>
                  {nombreMes(m)}
                </option>
              ))}
            </select>
            {(Object.keys(ESTADO) as EstadoDian[]).map((e) => (
              <button
                key={e}
                aria-pressed={filtro === e}
                onClick={() => {
                  setFiltro(e);
                  setElegidos(new Set());
                }}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium ${filtro === e ? "bg-magenta text-white" : "bg-ash-light/15 text-ash hover:bg-ash-light/25"}`}
              >
                {ESTADO[e].titulo} · {todos.filter((d) => d.estado === e).length}
              </button>
            ))}
            <span className="text-xs text-ash">{conArgumento(datos.eventos, "evento", "eventos")} de acuse</span>
          </div>

          <Resumen documentos={todos} />

          {filtro === "pendiente" && visibles.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Boton variante="secundario" disabled={!sinAvisos.length} onClick={() => setElegidos(new Set(sinAvisos))}>
                Elegir sin avisos ({sinAvisos.length})
              </Boton>
              <Boton variante="secundario" disabled={!listos.length} onClick={() => setElegidos(new Set(listos))}>
                Elegir todos los listos ({listos.length})
              </Boton>
              <Boton className="ml-auto" ocupado={ocupado === "causando"} disabled={!elegidos.size} onClick={causar}>
                Causar {elegidos.size || ""} y dejar en revisión
              </Boton>
            </div>
          )}

          <datalist id="dian-cuentas">
            {cuentas
              .filter((c) => c.esMovimiento && c.activa && /^[4-7]|^1[45]/.test(c.codigo))
              .map((c) => (
                <option key={c.id} value={`${c.codigo} · ${c.nombre}`} />
              ))}
          </datalist>

          {visibles.length === 0 && <Vacio>No hay documentos en “{ESTADO[filtro].titulo}” este mes.</Vacio>}
          <ul className="flex flex-col gap-2">
            {visibles.map((d) => (
              <li key={d.id} className={`${tarjeta} p-3.5`}>
                <div className="flex items-start gap-3">
                  {filtro === "pendiente" && (
                    <input
                      type="checkbox"
                      className="mt-1"
                      aria-label={`Elegir ${d.documento}`}
                      disabled={!listo(d)}
                      checked={elegidos.has(d.id)}
                      onChange={(e) => alternar([d.id], e.target.checked)}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <p className="min-w-0 truncate text-sm font-medium text-ink">{d.nombre}</p>
                      <p className="font-mono text-sm text-ink">{pesos(d.total)}</p>
                    </div>
                    <p className="text-xs text-ash">
                      {CLASE[d.clase] ?? d.clase} {d.documento} · {formatoFechaCorta(d.fecha)} · NIT {d.tercero}
                      {d.iva > 0 &&
                        (d.tarifas?.length
                          ? d.tarifas.map((t) => ` · IVA ${t.tarifa}% ${pesos(t.valor)}`).join("") + (d.aMano ? " (revisado a mano)" : d.delPdf ? " (leído del PDF)" : d.conFactura ? " (factura)" : "")
                          : ` · IVA ${pesos(d.iva)} (falta la factura)`)}
                      {d.comprobante && ` · en ${d.comprobante.referencia}`}
                    </p>
                    {d.avisos.length > 0 && (
                      <ul className="mt-1.5 text-xs text-folio-amber">
                        {d.avisos.map((a, i) => (
                          <li key={i}>• {a}</li>
                        ))}
                      </ul>
                    )}
                    {d.propuesta && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs text-magenta-deep">Ver asiento propuesto · {d.propuesta.origen}</summary>
                        <div className="overflow-x-auto">
                          <table className="mt-1.5 w-full min-w-[420px] text-xs">
                            <tbody>
                              {d.propuesta.lineas.map((l, i) => (
                                <tr key={i} className="border-b border-ink/5">
                                  <td className="py-1 pr-3">
                                    <span className="font-mono">{l.codigo}</span> {l.nombre}
                                  </td>
                                  <td className="py-1 pr-3 text-right font-mono">{l.debito ? pesos(l.debito) : ""}</td>
                                  <td className="py-1 text-right font-mono">{l.credito ? pesos(l.credito) : ""}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </details>
                    )}
                    {d.estado === "pendiente" && !d.propuesta && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="text-xs text-ash">{d.motivo}</span>
                        {d.clase !== "nomina" && d.clase !== "otro" && (
                          <input
                            list="dian-cuentas"
                            aria-label={`Cuenta de gasto o costo para ${d.nombre}`}
                            placeholder="Cuenta de gasto o costo"
                            className={`${entrada} max-w-sm py-1.5 text-xs`}
                            value={cuentaDe[d.tercero] ?? ""}
                            onChange={(e) => {
                              setCuentaDe({ ...cuentaDe, [d.tercero]: e.target.value });
                              if (!e.target.value.trim()) alternar(todos.filter((x) => x.tercero === d.tercero).map((x) => x.id), false);
                            }}
                          />
                        )}
                      </div>
                    )}
                  </div>
                  {(d.estado === "pendiente" || d.estado === "omitido") && (
                    <button className="shrink-0 text-xs text-ash underline hover:text-ink" onClick={() => omitir(d, d.estado === "pendiente")}>
                      {d.estado === "pendiente" ? "Omitir" : "Recuperar"}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Resumen({ documentos }: { documentos: DocumentoDian[] }) {
  const clases = [...new Set(documentos.map((d) => d.clase))];
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {clases.map((c) => {
        const propios = documentos.filter((d) => d.clase === c);
        const total = propios.reduce((s, d) => s + Math.round(d.total * 100), 0) / 100;
        const iva = propios.reduce((s, d) => s + Math.round(d.iva * 100), 0) / 100;
        return (
          <div key={c} className={`${tarjeta} p-3`}>
            <p className="font-mono text-[10px] uppercase tracking-wider text-ash">
              {CLASE[c] ?? c} · {propios.length}
            </p>
            <p className="font-mono text-sm font-semibold text-ink">{pesos(total)}</p>
            <p className="text-xs text-ash">IVA {pesos(iva)}</p>
          </div>
        );
      })}
    </div>
  );
}
