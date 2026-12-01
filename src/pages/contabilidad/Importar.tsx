// Importador: archivo de cualquier software → columnas → revisión → carga.
import { useCallback, useEffect, useState } from "react";
import { Upload } from "lucide-react";
import {
  contabilidad,
  descargarTabla,
  pesos,
  type Importacion,
  type OpcionesImportacion,
  type Plantilla,
  type ResultadoImportacion,
  type TipoImportacion,
  mensajeDe,
} from "../../lib/contabilidad";
import { guardarOriginal } from "../../lib/documentos";
import { TIPOS, camposDe, construirFilas, detectarEncabezado, emparejar, leerArchivo, normalizar, plantillaGct, reconocer, type Hoja } from "../../lib/importacion";
import type { DatosContables } from "./Empresa";
import { Aviso, Boton, Campo, entrada, tarjeta } from "./ui";

const SOFTWARES = ["Siigo", "World Office", "Helisa", "Alegra", "Plantilla GCT", "Otro"];
const OPCIONES_INICIALES: OpcionesImportacion = { signo: "columnas", decimal: "auto", heredarCuenta: false, crearTerceros: true };

export default function Importar(datos: DatosContables) {
  const { empresaId, puedeAprobar, recargar } = datos;
  const [tipo, setTipo] = useState<TipoImportacion>(datos.cuentas.length ? "saldos" : "cuentas");
  const [origen, setOrigen] = useState("Siigo");
  const [archivo, setArchivo] = useState<{ nombre: string; hojas: Hoja[]; original: File } | null>(null);
  const [indiceHoja, setIndiceHoja] = useState(0);
  const [filaEncabezado, setFilaEncabezado] = useState(0);
  const [columnas, setColumnas] = useState<Record<string, number>>({});
  const [opciones, setOpciones] = useState<OpcionesImportacion>(OPCIONES_INICIALES);
  const [revision, setRevision] = useState<ResultadoImportacion | null>(null);
  const [exito, setExito] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [plantillas, setPlantillas] = useState<Plantilla[]>([]);
  const [nombrePlantilla, setNombrePlantilla] = useState("");
  const [historial, setHistorial] = useState<Importacion[]>([]);
  const [reconocido, setReconocido] = useState<string | null>(null);

  const cargarHistorial = useCallback(
    () => contabilidad.importaciones(empresaId).then((r) => setHistorial(r.importaciones)),
    [empresaId]
  );
  useEffect(() => {
    cargarHistorial().catch((e) => setError(mensajeDe(e)));
    contabilidad.plantillas().then((r) => setPlantillas(r.plantillas)).catch(() => {});
  }, [cargarHistorial]);

  const hoja = archivo?.hojas[indiceHoja];
  const campos = camposDe(tipo, opciones);
  const faltan = campos.filter((c) => c.obligatorio && columnas[c.id] === undefined);
  const aplicable = tipo === "terceros" || puedeAprobar;

  /** Cualquier cambio en lo que se va a leer invalida la revisión anterior. */
  const invalidar = () => {
    setRevision(null);
    setExito(null);
    setError(null);
  };

  function proponer(h: Hoja, t: TipoImportacion, o: OpcionesImportacion, encabezado?: number) {
    // Si es un reporte conocido (y no se está corrigiendo a mano), se empareja solo.
    const conocido = encabezado === undefined ? reconocer(h.filas, t) : null;
    setReconocido(conocido?.nombre ?? null);
    if (conocido) {
      setOpciones({ ...OPCIONES_INICIALES, ...conocido.opciones, fechaCorte: conocido.opciones.fechaCorte ?? o.fechaCorte });
      setFilaEncabezado(conocido.filaEncabezado);
      setColumnas(conocido.columnas);
      return;
    }
    const fila = encabezado ?? detectarEncabezado(h.filas, t);
    setFilaEncabezado(fila);
    setColumnas(emparejar(h.filas[fila] ?? [], camposDe(t, o)));
  }

  async function elegirArchivo(f: File | undefined) {
    if (!f) return;
    invalidar();
    setOcupado("leyendo");
    try {
      const hojas = await leerArchivo(f);
      if (!hojas.some((h) => h.filas.length > 1)) throw new Error("El archivo está vacío.");
      const primera = Math.max(0, hojas.findIndex((h) => h.filas.length > 1));
      setArchivo({ nombre: f.name, hojas, original: f });
      setIndiceHoja(primera);
      // Un reporte conocido decide también qué se está cargando.
      let destino = tipo;
      const filas = hojas[primera].filas;
      if (reconocer(filas, "movimientos")) destino = "movimientos";
      else if (reconocer(filas, "saldos") && (!reconocer(filas, tipo) || (tipo === "cuentas" && !datos.cuentas.length))) destino = "saldos";
      setTipo(destino);
      proponer(hojas[primera], destino, opciones);
    } catch (e) {
      setArchivo(null);
      setError(mensajeDe(e));
    } finally {
      setOcupado(null);
    }
  }

  function cambiarTipo(t: TipoImportacion) {
    invalidar();
    setTipo(t);
    if (hoja) proponer(hoja, t, opciones);
  }

  function cambiarOpciones(cambios: Partial<OpcionesImportacion>) {
    invalidar();
    const nuevas = { ...opciones, ...cambios };
    setOpciones(nuevas);
    if ((cambios.signo !== undefined || cambios.unaColumna !== undefined || cambios.crearCuentas !== undefined) && hoja) {
      proponer(hoja, tipo, nuevas, filaEncabezado);
    }
  }

  function usarPlantilla(id: string) {
    const p = plantillas.find((x) => x.id === id);
    if (!p || !hoja) return;
    invalidar();
    // La fecha de corte es de cada carga, no de la plantilla.
    const nuevas = { ...OPCIONES_INICIALES, ...p.config.opciones, fechaCorte: opciones.fechaCorte };
    const guardadas = Object.entries(p.config.columnas ?? {});
    const puntaje = (fila: Hoja["filas"][number]) => guardadas.filter(([, h]) => fila.some((c) => normalizar(c) === h)).length;
    let encabezado = filaEncabezado;
    hoja.filas.slice(0, 30).forEach((f, i) => {
      if (puntaje(f) > puntaje(hoja.filas[encabezado] ?? [])) encabezado = i;
    });
    const mapa: Record<string, number> = {};
    for (const [campo, nombre] of guardadas) {
      const i = (hoja.filas[encabezado] ?? []).findIndex((c) => normalizar(c) === nombre);
      if (i >= 0) mapa[campo] = i;
    }
    setOpciones(nuevas);
    setFilaEncabezado(encabezado);
    setColumnas(mapa);
    setNombrePlantilla(p.nombre);
  }

  async function guardarPlantilla() {
    if (!hoja) return;
    setError(null);
    try {
      const encabezados = hoja.filas[filaEncabezado] ?? [];
      const { fechaCorte: _fecha, ...resto } = opciones;
      void _fecha;
      const r = await contabilidad.guardarPlantilla({
        tipo,
        nombre: nombrePlantilla,
        config: { columnas: Object.fromEntries(Object.entries(columnas).map(([c, i]) => [c, normalizar(encabezados[i])])), opciones: resto },
      });
      setPlantillas(r.plantillas);
      setExito(`Plantilla “${nombrePlantilla}” guardada.`);
    } catch (e) {
      setError(mensajeDe(e));
    }
  }

  async function enviar(aplicar: boolean) {
    if (!hoja || !archivo) return;
    setError(null);
    setExito(null);
    setOcupado(aplicar ? "aplicando" : "revisando");
    try {
      const filas = construirFilas(hoja, filaEncabezado, columnas);
      if (!filas.length) throw new Error("No hay filas con datos debajo de los encabezados.");
      const r = await contabilidad.importar(empresaId, { tipo, filas, opciones, origen, archivoNombre: archivo.nombre, aplicar });
      if (aplicar) {
        setArchivo(null);
        setRevision(null);
        const copia = await guardarOriginal(empresaId, archivo.original, "importacion", [], TIPOS[tipo].titulo);
        setExito(`${TIPOS[tipo].titulo}: importación completada desde ${archivo.nombre}. ${copia.texto}`);
        await Promise.all([recargar(), cargarHistorial()]);
      } else setRevision(r);
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setOcupado(null);
    }
  }

  async function deshacer(i: Importacion) {
    if (!window.confirm(`¿Deshacer la importación de “${i.archivoNombre}”? Se elimina todo lo que cargó.`)) return;
    setError(null);
    setExito(null);
    try {
      await contabilidad.deshacerImportacion(empresaId, i.id);
      setExito("Importación deshecha.");
      setRevision(null);
      await Promise.all([recargar(), cargarHistorial()]);
    } catch (e) {
      setError(mensajeDe(e));
    }
  }

  const encabezados = hoja?.filas[filaEncabezado] ?? [];
  const delTipo = plantillas.filter((p) => p.tipo === tipo);

  return (
    <div className="flex flex-col gap-5">
      <section className={`${tarjeta} flex flex-col gap-4 p-4 sm:p-5`}>
        <h2 className="font-display text-lg font-semibold text-ink">1. Qué vas a cargar</h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {(Object.keys(TIPOS) as TipoImportacion[]).map((t, i) => (
            <button
              key={t}
              aria-pressed={tipo === t}
              onClick={() => cambiarTipo(t)}
              className={`rounded-lg border p-3 text-left ${tipo === t ? "border-magenta bg-magenta/5" : "border-ink/10 bg-white/60 hover:border-magenta/40"}`}
            >
              <span className="block text-sm font-semibold text-ink">
                {i + 1}. {TIPOS[t].titulo}
              </span>
              <span className="block text-xs text-ash">{TIPOS[t].ayuda}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Campo etiqueta="¿De qué programa sale?">
            <select className={entrada} value={origen} onChange={(e) => setOrigen(e.target.value)}>
              {SOFTWARES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Campo>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-magenta px-4 py-2 text-sm font-semibold text-white hover:bg-magenta-deep">
            <Upload size={14} /> {ocupado === "leyendo" ? "Leyendo…" : "Elegir archivo .xlsx o .csv"}
            <input
              type="file"
              accept=".xlsx,.csv,.txt,.xls"
              className="sr-only"
              onChange={(e) => {
                void elegirArchivo(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          <Boton
            variante="secundario"
            onClick={() => {
              const p = plantillaGct(tipo);
              descargarTabla(p.encabezado, [p.ejemplo], `plantilla-gct-${tipo}.csv`);
            }}
          >
            Descargar plantilla GCT
          </Boton>
        </div>
        {archivo && <p className="text-xs text-ash">Archivo: {archivo.nombre}</p>}
      </section>

      {hoja && archivo && (
        <section className={`${tarjeta} flex flex-col gap-4 p-4 sm:p-5`}>
          <h2 className="font-display text-lg font-semibold text-ink">2. Qué columna es cada dato</h2>
          {reconocido && <Aviso tipo="ok">Reconocí el formato “{reconocido}”: las columnas y opciones ya quedaron puestas.</Aviso>}
          <div className="flex flex-wrap items-end gap-3">
            {delTipo.length > 0 && (
              <Campo etiqueta="Usar una plantilla guardada">
                <select className={entrada} value="" onChange={(e) => usarPlantilla(e.target.value)}>
                  <option value="">Elegir…</option>
                  {delTipo.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
              </Campo>
            )}
            {archivo.hojas.length > 1 && (
              <Campo etiqueta="Hoja">
                <select
                  className={entrada}
                  value={indiceHoja}
                  onChange={(e) => {
                    invalidar();
                    const i = Number(e.target.value);
                    setIndiceHoja(i);
                    proponer(archivo.hojas[i], tipo, opciones);
                  }}
                >
                  {archivo.hojas.map((h, i) => (
                    <option key={i} value={i}>
                      {h.nombre}
                    </option>
                  ))}
                </select>
              </Campo>
            )}
            <Campo etiqueta="Fila de los títulos">
              <input
                type="number"
                min={1}
                max={hoja.filas.length}
                className={`${entrada} w-28`}
                value={filaEncabezado + 1}
                onChange={(e) => {
                  invalidar();
                  const i = Math.min(Math.max(Number(e.target.value) - 1, 0), hoja.filas.length - 1);
                  proponer(hoja, tipo, opciones, i);
                }}
              />
            </Campo>
            {tipo === "saldos" && (
              <>
                <Campo etiqueta="Fecha de corte">
                  <input type="date" className={entrada} value={opciones.fechaCorte ?? ""} onChange={(e) => cambiarOpciones({ fechaCorte: e.target.value })} />
                </Campo>
                <Campo etiqueta="Cómo vienen los saldos">
                  <select className={entrada} value={opciones.signo} onChange={(e) => cambiarOpciones({ signo: e.target.value as OpcionesImportacion["signo"] })}>
                    <option value="columnas">Una columna débito y otra crédito</option>
                    <option value="signo">Una columna: crédito en negativo</option>
                    <option value="naturaleza">Una columna: positivo según la cuenta</option>
                  </select>
                </Campo>
              </>
            )}
            {(tipo === "saldos" || tipo === "movimientos") && (
              <Campo etiqueta="Formato de números">
                <select className={entrada} value={opciones.decimal} onChange={(e) => cambiarOpciones({ decimal: e.target.value as OpcionesImportacion["decimal"] })}>
                  <option value="auto">Detectar</option>
                  <option value="coma">1.234,56</option>
                  <option value="punto">1,234.56</option>
                </select>
              </Campo>
            )}
          </div>
          {(tipo === "saldos" || tipo === "movimientos") && (
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={opciones.crearTerceros ?? false} onChange={(e) => cambiarOpciones({ crearTerceros: e.target.checked })} />
                Crear los terceros que falten
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={opciones.heredarCuenta ?? false} onChange={(e) => cambiarOpciones({ heredarCuenta: e.target.checked })} />
                Las filas sin cuenta usan la cuenta de arriba
              </label>
              {tipo === "saldos" ? (
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={opciones.crearCuentas ?? false} onChange={(e) => cambiarOpciones({ crearCuentas: e.target.checked })} />
                  Crear las cuentas que falten
                </label>
              ) : (
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={opciones.unaColumna ?? false} onChange={(e) => cambiarOpciones({ unaColumna: e.target.checked })} />
                  El valor viene en una sola columna con Db / Cr
                </label>
              )}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {campos.map((c) => (
              <Campo key={c.id} etiqueta={`${c.etiqueta}${c.obligatorio ? " *" : ""}`}>
                <select
                  className={`${entrada} ${c.obligatorio && columnas[c.id] === undefined ? "border-folio-red" : ""}`}
                  value={columnas[c.id] ?? ""}
                  onChange={(e) => {
                    invalidar();
                    setColumnas((actual) => {
                      const nuevo = { ...actual };
                      if (e.target.value === "") delete nuevo[c.id];
                      else nuevo[c.id] = Number(e.target.value);
                      return nuevo;
                    });
                  }}
                >
                  <option value="">No viene en el archivo</option>
                  {Array.from({ length: Math.max(encabezados.length, ...hoja.filas.slice(filaEncabezado, filaEncabezado + 20).map((f) => f.length)) }, (_, i) => (
                    <option key={i} value={i}>
                      {String(encabezados[i] ?? "").trim() || `Columna ${i + 1}`}
                      {hoja.filas[filaEncabezado + 1]?.[i] ? ` (ej.: ${String(hoja.filas[filaEncabezado + 1][i]).slice(0, 25)})` : ""}
                    </option>
                  ))}
                </select>
              </Campo>
            ))}
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3 border-t border-ink/10 pt-4">
            <div className="flex flex-wrap items-end gap-2">
              <Campo etiqueta="Guardar esta configuración como">
                <input className={entrada} placeholder={`${origen} · ${TIPOS[tipo].titulo}`} value={nombrePlantilla} maxLength={80} onChange={(e) => setNombrePlantilla(e.target.value)} />
              </Campo>
              <Boton variante="secundario" disabled={nombrePlantilla.trim().length < 2} onClick={guardarPlantilla}>
                Guardar plantilla
              </Boton>
            </div>
            <Boton ocupado={ocupado === "revisando"} disabled={faltan.length > 0 || (tipo === "saldos" && !opciones.fechaCorte)} onClick={() => enviar(false)}>
              Revisar archivo
            </Boton>
          </div>
          {faltan.length > 0 && <p className="text-xs text-folio-red">Falta indicar: {faltan.map((c) => c.etiqueta).join(", ")}.</p>}
          {tipo === "saldos" && !opciones.fechaCorte && <p className="text-xs text-folio-red">Falta la fecha de corte.</p>}
        </section>
      )}

      {error && <Aviso>{error}</Aviso>}
      {exito && <Aviso tipo="ok">{exito}</Aviso>}

      {revision && (
        <Revision
          tipo={tipo}
          revision={revision}
          aplicable={aplicable}
          ocupado={ocupado === "aplicando"}
          onAplicar={() => enviar(true)}
        />
      )}

      <section className={`${tarjeta} p-4 sm:p-5`}>
        <h2 className="font-display text-lg font-semibold text-ink">Importaciones anteriores</h2>
        {historial.length === 0 ? (
          <p className="mt-2 text-sm text-ash">Todavía no se ha importado nada para este cliente.</p>
        ) : (
          <ul className="mt-2 divide-y divide-ink/5">
            {historial.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className={`truncate text-sm ${i.estado === "deshecha" ? "text-ash line-through" : "text-ink"}`}>
                    {TIPOS[i.tipo].titulo} · {i.archivoNombre || "sin nombre"}
                    {i.origen && ` · ${i.origen}`}
                  </p>
                  <p className="text-xs text-ash">
                    {new Date(i.creadaEn).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })} · {i.creadaPorNombre ?? "cuenta eliminada"}
                    {i.estado === "deshecha" && ` · deshecha por ${i.deshechaPorNombre ?? "cuenta eliminada"}`}
                  </p>
                </div>
                {i.estado === "aplicada" && puedeAprobar && (
                  <Boton variante="peligro" onClick={() => deshacer(i)}>
                    Deshacer
                  </Boton>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

const RESUMEN: Record<string, string> = {
  nuevas: "Cuentas nuevas",
  nuevos: "Terceros nuevos",
  existentes: "Ya existían",
  comprobantes: "Comprobantes",
  lineas: "Líneas",
  debitos: "Total débitos",
  creditos: "Total créditos",
  tercerosNuevos: "Terceros que se crearán",
  cuentasNuevas: "Cuentas que se crearán",
  subtotales: "Subtotales ignorados",
  fechaCorte: "Fecha de corte",
};

function Revision({
  tipo,
  revision,
  aplicable,
  ocupado,
  onAplicar,
}: {
  tipo: TipoImportacion;
  revision: ResultadoImportacion;
  aplicable: boolean;
  ocupado: boolean;
  onAplicar: () => void;
}) {
  const sinErrores = revision.errores.length === 0;
  const lista = (mensajes: ResultadoImportacion["errores"]) => (
    <ul className="mt-1.5 max-h-60 list-disc overflow-y-auto pl-5">
      {mensajes.map((m, i) => (
        <li key={i}>
          {m.fila !== null && <span className="font-mono">Fila {m.fila}: </span>}
          {m.mensaje}
        </li>
      ))}
    </ul>
  );
  return (
    <section className={`${tarjeta} flex flex-col gap-4 p-4 sm:p-5`} aria-live="polite">
      <h2 className="font-display text-lg font-semibold text-ink">3. Revisión antes de cargar</h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Object.entries(revision.resumen).map(([k, v]) => (
          <div key={k} className="rounded-lg border border-ink/10 bg-white/60 p-3">
            <dt className="font-mono text-[10px] uppercase tracking-wider text-ash">{RESUMEN[k] ?? k}</dt>
            <dd className="mt-0.5 font-mono text-sm font-semibold text-ink">
              {(k === "debitos" || k === "creditos") && typeof v === "number" ? pesos(v) : v}
            </dd>
          </div>
        ))}
      </dl>
      {(tipo === "saldos" || tipo === "movimientos") && (
        <p className="text-sm text-ash">Compara los totales con los del reporte original antes de confirmar.</p>
      )}
      {revision.errores.length > 0 && (
        <Aviso>
          <p className="font-semibold">Hay que corregir esto antes de cargar:</p>
          {lista(revision.errores)}
        </Aviso>
      )}
      {revision.avisos.length > 0 && (
        <Aviso tipo="nota">
          <p className="font-semibold">Revisa estos avisos:</p>
          {lista(revision.avisos)}
        </Aviso>
      )}
      {revision.mensajesOmitidos > 0 && <p className="text-xs text-ash">Y {revision.mensajesOmitidos} mensajes más.</p>}

      <Muestra revision={revision} />

      {sinErrores &&
        (aplicable ? (
          <Boton className="self-start" ocupado={ocupado} onClick={onAplicar}>
            Confirmar e importar
          </Boton>
        ) : (
          <Aviso tipo="nota">El archivo está listo. Lo confirma un contador, líder de equipo o gerencia.</Aviso>
        ))}
    </section>
  );
}

function Muestra({ revision }: { revision: ResultadoImportacion }) {
  const { muestra, muestraCuentas, muestraTerceros } = revision;
  let encabezado: string[] = [];
  let filas: string[][] = [];
  if (muestra.length) {
    encabezado = ["Fila", "Fecha", "Origen", "Cuenta", "Tercero", "Débito", "Crédito"];
    filas = muestra.map((m) => [String(m.fila), m.fecha, m.referencia, m.cuenta, m.tercero, pesos(m.debito), pesos(m.credito)]);
  } else if (muestraCuentas.length) {
    encabezado = ["Código", "Nombre", "Naturaleza"];
    filas = muestraCuentas.map((c) => [c.codigo, c.nombre, c.naturaleza === "debito" ? "Débito" : "Crédito"]);
  } else if (muestraTerceros.length) {
    encabezado = ["Documento", "Nombre", "Tipo"];
    filas = muestraTerceros.map((t) => [t.documento, t.nombre, t.tipoDocumento]);
  }
  if (!filas.length) return null;
  return (
    <div className="overflow-x-auto">
      <p className="mb-1 text-xs text-ash">Primeros registros que se cargarían:</p>
      <table className="w-full min-w-[480px] text-xs">
        <thead>
          <tr className="border-b border-ink/10 text-left font-mono uppercase text-ash">
            {encabezado.map((e) => (
              <th key={e} className="py-1.5 pr-3">
                {e}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((f, i) => (
            <tr key={i} className="border-b border-ink/5">
              {f.map((v, j) => (
                <td key={j} className="py-1 pr-3 text-ink">
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
