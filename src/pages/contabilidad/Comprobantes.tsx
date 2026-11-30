// Registro de comprobantes: lista, captura en partida doble y revisión.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, Download, Paperclip, Plus, Trash2 } from "lucide-react";
import {
  contabilidad,
  ESTADO_COMPROBANTE,
  TIPO_COMPROBANTE,
  TIPOS_MANUALES,
  leerValor,
  pesos,
  type AccionComprobante,
  type Comprobante,
  type ComprobanteDetalle,
  type Cuenta,
  type EntradaComprobante,
  type Tercero,
  type TipoComprobante,
  mensajeDe,
} from "../../lib/contabilidad";
import { formatoFechaCorta } from "../../lib/obligaciones";
import { hoyISO } from "../../lib/tareas";
import type { DatosContables } from "./Empresa";
import { Aviso, Boton, Campo, Cargando, Vacio, entrada, tarjeta } from "./ui";

type Mensaje = { tipo: "error" | "ok"; texto: string } | null;

const nombreDe = (c: Comprobante) =>
  c.fuenteCodigo ? `${c.fuenteCodigo}-${c.documento}` : c.numero === null ? `${c.tipo} (sin número)` : `${c.tipo}-${c.numero}`;
const claseDe = (c: Comprobante) => c.fuenteNombre || TIPO_COMPROBANTE[c.tipo];

const FILTROS = [
  { id: "", titulo: "Todos" },
  { id: "borrador", titulo: "Borradores" },
  { id: "por_revisar", titulo: "Por revisar" },
  { id: "contabilizado", titulo: "Contabilizados" },
];

export default function Comprobantes(datos: DatosContables) {
  const [abierto, setAbierto] = useState<string | "nuevo" | null>(null);
  const [mensaje, setMensaje] = useState<Mensaje>(null);
  const abrir = (id: string | null, nuevoMensaje: Mensaje = null) => {
    setAbierto(id);
    setMensaje(nuevoMensaje);
  };
  const [filtro, setFiltro] = useState("");
  const [lista, setLista] = useState<Comprobante[] | null>(null);
  const [hayMas, setHayMas] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [contabilizando, setContabilizando] = useState(false);
  const [resultado, setResultado] = useState<string | null>(null);
  const enBloque = filtro === "por_revisar" && datos.puedeAprobar;

  const cargar = useCallback(async () => {
    try {
      const r = await contabilidad.comprobantes(datos.empresaId, { estado: filtro });
      setLista(r.comprobantes);
      setHayMas(r.hayMas);
      setMarcados(new Set());
      setError(null);
    } catch (e) {
      setError(mensajeDe(e));
    }
  }, [datos.empresaId, filtro]);

  useEffect(() => {
    if (abierto === null) void cargar();
  }, [abierto, cargar]);

  async function contabilizarMarcados() {
    if (!window.confirm(`¿Contabilizar ${marcados.size} comprobantes? Después solo se pueden corregir reversándolos.`)) return;
    setError(null);
    setResultado(null);
    setContabilizando(true);
    try {
      const r = await contabilidad.contabilizarVarios(datos.empresaId, [...marcados]);
      setResultado(
        `Se contabilizaron ${r.contabilizados}.` + (r.rechazados.length ? ` No se pudieron ${r.rechazados.length}: ${r.rechazados[0].motivo}` : "")
      );
      await cargar();
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setContabilizando(false);
    }
  }

  if (datos.cuentas.length === 0) {
    return (
      <Vacio>
        Para registrar contabilidad primero hace falta el plan de cuentas.{" "}
        <Link to={`/contabilidad/${datos.empresaId}/importar`} className="text-magenta-deep underline">
          Impórtalo
        </Link>{" "}
        o créalo en la pestaña “Plan de cuentas”.
      </Vacio>
    );
  }

  if (abierto !== null) {
    return (
      <Detalle key={abierto} datos={datos} id={abierto} mensaje={mensaje} onMensaje={setMensaje} onAbrir={abrir} onVolver={() => abrir(null)} />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {FILTROS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFiltro(f.id)}
              aria-pressed={filtro === f.id}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium ${filtro === f.id ? "bg-magenta text-white" : "bg-ash-light/15 text-ash hover:bg-ash-light/25"}`}
            >
              {f.titulo}
            </button>
          ))}
        </div>
        <Boton onClick={() => abrir("nuevo")}>
          <Plus size={15} /> Nuevo comprobante
        </Boton>
      </div>

      {error && <Aviso>{error}</Aviso>}
      {resultado && <Aviso tipo="ok">{resultado}</Aviso>}
      {enBloque && lista && lista.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={marcados.size === lista.length}
              onChange={(e) => setMarcados(new Set(e.target.checked ? lista.map((c) => c.id) : []))}
            />
            Marcar todos
          </label>
          <Boton ocupado={contabilizando} disabled={!marcados.size} onClick={contabilizarMarcados}>
            Contabilizar {marcados.size || ""} marcados
          </Boton>
        </div>
      )}
      {lista === null && !error && <Cargando />}
      {lista?.length === 0 && <Vacio>No hay comprobantes en esta vista.</Vacio>}
      {lista && lista.length > 0 && (
        <div className="flex flex-col gap-2">
          {lista.map((c) => (
            <div key={c.id} className="flex items-center gap-2.5">
            {enBloque && (
              <input
                type="checkbox"
                aria-label={`Marcar ${nombreDe(c)}`}
                checked={marcados.has(c.id)}
                onChange={(e) =>
                  setMarcados((actual) => {
                    const nuevo = new Set(actual);
                    if (e.target.checked) nuevo.add(c.id);
                    else nuevo.delete(c.id);
                    return nuevo;
                  })
                }
              />
            )}
            <button
              onClick={() => abrir(c.id)}
              className={`${tarjeta} grid min-w-0 flex-1 grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:border-magenta/40`}
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-ink">
                  {nombreDe(c)} · {c.descripcion}
                </span>
                <span className="block truncate text-xs text-ash">
                  {formatoFechaCorta(c.fecha)} · {claseDe(c)}
                  {c.referencia && ` · origen ${c.referencia}`}
                  {c.reversadoPor && " · reversado"}
                  {c.reversaDe && " · es una reversión"}
                </span>
              </span>
              <span className="flex flex-col items-end gap-1">
                <span className="font-mono text-sm text-ink">{pesos(c.debitos)}</span>
                <span className={`rounded-full px-2 py-0.5 font-mono text-[10px] uppercase ${ESTADO_COMPROBANTE[c.estado].chip}`}>
                  {ESTADO_COMPROBANTE[c.estado].label}
                </span>
              </span>
            </button>
            </div>
          ))}
          {hayMas && <p className="text-center text-xs text-ash">Se muestran los 500 más recientes. Usa los libros para consultar el resto.</p>}
        </div>
      )}
    </div>
  );
}

function Detalle({
  datos,
  id,
  mensaje,
  onMensaje,
  onAbrir,
  onVolver,
}: {
  datos: DatosContables;
  id: string;
  mensaje: Mensaje;
  onMensaje: (mensaje: Mensaje) => void;
  onAbrir: (id: string, mensaje?: Mensaje) => void;
  onVolver: () => void;
}) {
  const nuevo = id === "nuevo";
  const [comprobante, setComprobante] = useState<ComprobanteDetalle | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (nuevo) return;
    contabilidad
      .comprobante(datos.empresaId, id)
      .then((r) => setComprobante(r.comprobante))
      .catch((e) => setError(mensajeDe(e)));
  }, [datos.empresaId, id, nuevo]);

  const editable = nuevo || comprobante?.estado === "borrador" || (comprobante?.estado === "por_revisar" && datos.puedeAprobar);

  return (
    <div className="flex flex-col gap-4">
      <button onClick={onVolver} className="inline-flex items-center gap-1 self-start font-mono text-xs uppercase tracking-wide text-ash hover:text-magenta-deep">
        <ChevronLeft size={14} /> Todos los comprobantes
      </button>
      {error && <Aviso>{error}</Aviso>}
      {!nuevo && !comprobante && !error && <Cargando />}
      {(nuevo || comprobante) &&
        (editable ? (
          // La clave reinicia el formulario con lo que devuelve el servidor.
          <Editor
            key={comprobante ? `${comprobante.id}-${comprobante.eventos.length}` : "nuevo"}
            datos={datos}
            comprobante={comprobante}
            mensaje={mensaje}
            onGuardado={(c, nuevoMensaje) => {
              if (nuevo) onAbrir(c.id, nuevoMensaje);
              else {
                setComprobante(c);
                onMensaje(nuevoMensaje);
              }
            }}
            onVolver={onVolver}
          />
        ) : (
          comprobante && <Lectura datos={datos} comprobante={comprobante} onCambio={setComprobante} onAbrir={onAbrir} onVolver={onVolver} />
        ))}
      {comprobante && <Anexos datos={datos} comprobante={comprobante} onCambio={setComprobante} />}
    </div>
  );
}

interface Renglon {
  clave: number;
  cuenta: string;
  tercero: string;
  descripcion: string;
  documentoRef: string;
  centroCosto: string;
  valorBase: string;
  debito: string;
  credito: string;
}

const etiquetaCuenta = (c: Cuenta) => `${c.codigo} · ${c.nombre}`;
const etiquetaTercero = (t: Tercero) => `${t.documento} · ${t.nombre}`;
/** Lo escrito puede ser la etiqueta completa o solo el código/documento. */
const primeraParte = (texto: string) => texto.split("·")[0].trim();

// Identificador estable de cada renglón del formulario.
let consecutivo = 0;
const renglon = (base: Partial<Renglon> = {}): Renglon => ({
  clave: ++consecutivo,
  cuenta: "",
  tercero: "",
  descripcion: "",
  documentoRef: "",
  centroCosto: "",
  valorBase: "",
  debito: "",
  credito: "",
  ...base,
});

function Editor({
  datos,
  comprobante,
  mensaje,
  onGuardado,
  onVolver,
}: {
  datos: DatosContables;
  comprobante: ComprobanteDetalle | null;
  mensaje: Mensaje;
  onGuardado: (c: ComprobanteDetalle, mensaje: Mensaje) => void;
  onVolver: () => void;
}) {
  const [tipo, setTipo] = useState<TipoComprobante>(comprobante?.tipo ?? "CC");
  const [fecha, setFecha] = useState(comprobante?.fecha ?? hoyISO());
  const [descripcion, setDescripcion] = useState(comprobante?.descripcion ?? "");
  const [renglones, setRenglones] = useState<Renglon[]>(() =>
    comprobante?.lineas.length
      ? comprobante.lineas.map((l) =>
          renglon({
            cuenta: `${l.codigo} · ${l.cuentaNombre}`,
            tercero: l.terceroId ? `${l.terceroDocumento} · ${l.terceroNombre}` : "",
            descripcion: l.descripcion,
            documentoRef: l.documentoRef,
            centroCosto: l.centroCosto,
            valorBase: l.valorBase ? pesos(l.valorBase) : "",
            debito: l.debito ? pesos(l.debito) : "",
            credito: l.credito ? pesos(l.credito) : "",
          })
        )
      : [renglon(), renglon()]
  );
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [motivo, setMotivo] = useState<string | null>(null);

  const movimientos = datos.cuentas.filter((c) => c.esMovimiento && c.activa);
  const cuentaDe = (texto: string) => datos.cuentas.find((c) => c.codigo === primeraParte(texto));
  const suma = (campo: "debito" | "credito") =>
    renglones.reduce((total, r) => total + Math.round((leerValor(r[campo]) || 0) * 100), 0);
  const debitos = suma("debito");
  const creditos = suma("credito");
  const diferencia = debitos - creditos;

  function cambiar(clave: number, cambios: Partial<Renglon>) {
    setRenglones((actuales) => actuales.map((r) => (r.clave === clave ? { ...r, ...cambios } : r)));
  }

  function agregar() {
    // El nuevo renglón propone el valor que falta para cuadrar.
    const falta = diferencia > 0 ? { credito: pesos(diferencia / 100) } : diferencia < 0 ? { debito: pesos(-diferencia / 100) } : {};
    setRenglones((actuales) => [...actuales, renglon(falta)]);
  }

  function armar(): EntradaComprobante {
    const usados = renglones.filter((r) => r.cuenta.trim() || r.debito.trim() || r.credito.trim());
    return {
      tipo,
      fecha,
      descripcion,
      lineas: usados.map((r, i) => {
        const cuenta = cuentaDe(r.cuenta);
        if (!cuenta) throw new Error(`Línea ${i + 1}: elige una cuenta del plan.`);
        const documento = primeraParte(r.tercero);
        const tercero = documento ? datos.terceros.find((t) => t.documento === documento) : null;
        if (documento && !tercero) throw new Error(`Línea ${i + 1}: el tercero "${r.tercero}" no existe. Créalo en la pestaña Terceros.`);
        const debito = leerValor(r.debito);
        const credito = leerValor(r.credito);
        const valorBase = leerValor(r.valorBase);
        if (Number.isNaN(debito) || Number.isNaN(credito) || Number.isNaN(valorBase)) throw new Error(`Línea ${i + 1}: hay un valor que no es un número.`);
        return {
          cuentaId: cuenta.id,
          terceroId: tercero?.id ?? null,
          descripcion: r.descripcion,
          documentoRef: r.documentoRef,
          centroCosto: r.centroCosto,
          valorBase,
          debito,
          credito,
        };
      }),
    };
  }

  async function ejecutar(nombre: string, accion?: AccionComprobante, extra?: { motivo: string }) {
    setError(null);
    setOcupado(nombre);
    try {
      let actual: ComprobanteDetalle;
      // Descartar y devolver no guardan lo escrito.
      if ((accion === "descartar" || accion === "devolver") && comprobante) actual = comprobante;
      else {
        const entradaComprobante = armar();
        actual = comprobante
          ? (await contabilidad.actualizarComprobante(datos.empresaId, comprobante.id, entradaComprobante)).comprobante
          : (await contabilidad.crearComprobante(datos.empresaId, entradaComprobante)).comprobante;
      }
      if (accion) {
        try {
          const r = await contabilidad.accion(datos.empresaId, actual.id, accion, extra);
          if (r.comprobante === null) return onVolver();
          actual = r.comprobante;
        } catch (e) {
          // Lo escrito quedó guardado aunque la acción no se pudiera completar.
          onGuardado(actual, { tipo: "error", texto: mensajeDe(e) });
          return;
        }
      }
      onGuardado(actual, accion ? null : { tipo: "ok", texto: "Borrador guardado." });
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setOcupado(null);
    }
  }

  const enRevision = comprobante?.estado === "por_revisar";
  const devuelto = comprobante?.estado === "borrador" ? [...comprobante.eventos].reverse().find((e) => e.accion === "devuelto" || e.accion === "enviado_a_revision") : undefined;

  return (
    <div className={`${tarjeta} flex flex-col gap-4 p-4 sm:p-5`}>
      <h2 className="font-display text-lg font-semibold text-ink">
        {comprobante ? `${TIPO_COMPROBANTE[comprobante.tipo]} · ${ESTADO_COMPROBANTE[comprobante.estado].label}` : "Nuevo comprobante"}
      </h2>
      {devuelto?.accion === "devuelto" && <Aviso tipo="nota">Devuelto para corregir: {devuelto.detalle}</Aviso>}
      <div className="grid gap-3 sm:grid-cols-[220px_170px_1fr]">
        <Campo etiqueta="Tipo">
          <select className={entrada} value={tipo} onChange={(e) => setTipo(e.target.value as TipoComprobante)}>
            {TIPOS_MANUALES.map((t) => (
              <option key={t} value={t}>
                {TIPO_COMPROBANTE[t]}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="Fecha">
          <input type="date" className={entrada} value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </Campo>
        <Campo etiqueta="Descripción">
          <input className={entrada} value={descripcion} maxLength={300} onChange={(e) => setDescripcion(e.target.value)} placeholder="Ej.: Causación arriendo de octubre" />
        </Campo>
      </div>

      <datalist id="lista-cuentas">
        {movimientos.map((c) => (
          <option key={c.id} value={etiquetaCuenta(c)} />
        ))}
      </datalist>
      <datalist id="lista-terceros">
        {datos.terceros.map((t) => (
          <option key={t.id} value={etiquetaTercero(t)} />
        ))}
      </datalist>

      <div className="flex flex-col gap-3">
        {renglones.map((r, i) => {
          const cuenta = cuentaDe(r.cuenta);
          const n = `línea ${i + 1}`;
          return (
            <div key={r.clave} className="grid grid-cols-2 gap-2 rounded-lg border border-ink/10 bg-white/50 p-2.5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(130px,0.7fr)_minmax(130px,0.7fr)_auto]">
              <input
                list="lista-cuentas"
                aria-label={`Cuenta, ${n}`}
                placeholder="Cuenta"
                className={`${entrada} col-span-2 md:col-span-1`}
                value={r.cuenta}
                onChange={(e) => cambiar(r.clave, { cuenta: e.target.value })}
              />
              <input
                list="lista-terceros"
                aria-label={`Tercero, ${n}`}
                placeholder={cuenta?.exigeTercero ? "Tercero (obligatorio)" : "Tercero"}
                className={`${entrada} col-span-2 md:col-span-1 ${cuenta?.exigeTercero && !r.tercero.trim() ? "border-folio-amber" : ""}`}
                value={r.tercero}
                onChange={(e) => cambiar(r.clave, { tercero: e.target.value })}
              />
              {(["debito", "credito"] as const).map((campo) => (
                <input
                  key={campo}
                  inputMode="decimal"
                  aria-label={`${campo === "debito" ? "Débito" : "Crédito"}, ${n}`}
                  placeholder={campo === "debito" ? "Débito" : "Crédito"}
                  className={`${entrada} text-right font-mono`}
                  value={r[campo]}
                  onChange={(e) => cambiar(r.clave, campo === "debito" ? { debito: e.target.value, credito: "" } : { credito: e.target.value, debito: "" })}
                  onBlur={() => {
                    const v = leerValor(r[campo]);
                    if (r[campo] && !Number.isNaN(v)) cambiar(r.clave, campo === "debito" ? { debito: pesos(v) } : { credito: pesos(v) });
                  }}
                />
              ))}
              <button
                type="button"
                aria-label={`Quitar ${n}`}
                disabled={renglones.length <= 2}
                onClick={() => setRenglones((a) => a.filter((x) => x.clave !== r.clave))}
                className="col-span-2 justify-self-end rounded-lg p-2 text-ash hover:text-folio-red disabled:opacity-30 xl:col-span-1"
              >
                <Trash2 size={15} />
              </button>
              <input
                aria-label={`Detalle, ${n}`}
                placeholder="Detalle (opcional)"
                className={`${entrada} col-span-2 text-xs`}
                value={r.descripcion}
                onChange={(e) => cambiar(r.clave, { descripcion: e.target.value })}
              />
              <input
                aria-label={`Factura o documento, ${n}`}
                placeholder="Factura / documento"
                className={`${entrada} text-xs`}
                value={r.documentoRef}
                onChange={(e) => cambiar(r.clave, { documentoRef: e.target.value })}
              />
              <input
                aria-label={`Centro de costo, ${n}`}
                placeholder="Centro de costo"
                className={`${entrada} text-xs`}
                value={r.centroCosto}
                onChange={(e) => cambiar(r.clave, { centroCosto: e.target.value })}
              />
              <input
                inputMode="decimal"
                aria-label={`Base gravable, ${n}`}
                placeholder="Base gravable"
                className={`${entrada} text-right text-xs`}
                value={r.valorBase}
                onChange={(e) => cambiar(r.clave, { valorBase: e.target.value })}
              />
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Boton variante="secundario" onClick={agregar}>
          <Plus size={14} /> Agregar línea
        </Boton>
        <div className="text-right font-mono text-sm" role="status">
          <p className="text-ink">
            Débitos {pesos(debitos / 100)} · Créditos {pesos(creditos / 100)}
          </p>
          <p className={diferencia === 0 && debitos > 0 ? "text-folio-green" : "text-folio-red"}>
            {diferencia === 0 ? (debitos > 0 ? "Cuadrado" : "Sin valores") : `Diferencia ${pesos(Math.abs(diferencia) / 100)}`}
          </p>
        </div>
      </div>

      {error && <Aviso>{error}</Aviso>}
      {!error && mensaje && <Aviso tipo={mensaje.tipo}>{mensaje.texto}</Aviso>}

      {motivo !== null ? (
        <div className="flex flex-wrap items-end gap-2">
          <Campo etiqueta="¿Qué hay que corregir?" className="flex-1">
            <input autoFocus className={entrada} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </Campo>
          <Boton variante="peligro" ocupado={ocupado === "devolver"} onClick={() => ejecutar("devolver", "devolver", { motivo })}>
            Devolver
          </Boton>
          <Boton variante="secundario" onClick={() => setMotivo(null)}>
            Cancelar
          </Boton>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2 border-t border-ink/10 pt-4">
          {datos.puedeAprobar && (
            <Boton ocupado={ocupado === "contabilizar"} disabled={ocupado !== null} onClick={() => ejecutar("contabilizar", "contabilizar")}>
              Contabilizar
            </Boton>
          )}
          {!enRevision && (
            <Boton
              variante={datos.puedeAprobar ? "secundario" : "principal"}
              ocupado={ocupado === "enviar"}
              disabled={ocupado !== null}
              onClick={() => ejecutar("enviar", "enviar")}
            >
              Enviar a revisión
            </Boton>
          )}
          <Boton variante="secundario" ocupado={ocupado === "guardar"} disabled={ocupado !== null} onClick={() => ejecutar("guardar")}>
            Guardar
          </Boton>
          {enRevision && (
            <Boton variante="secundario" onClick={() => setMotivo("")}>
              Devolver para corregir
            </Boton>
          )}
          {comprobante && (
            <Boton
              variante="peligro"
              className="ml-auto"
              ocupado={ocupado === "descartar"}
              onClick={() => {
                if (window.confirm("¿Descartar este borrador? Se elimina y no se puede recuperar.")) void ejecutar("descartar", "descartar");
              }}
            >
              Descartar
            </Boton>
          )}
        </div>
      )}
    </div>
  );
}

function Lectura({
  datos,
  comprobante: c,
  onCambio,
  onAbrir,
  onVolver,
}: {
  datos: DatosContables;
  comprobante: ComprobanteDetalle;
  onCambio: (c: ComprobanteDetalle) => void;
  onAbrir: (id: string) => void;
  onVolver: () => void;
}) {
  const [reversando, setReversando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [fecha, setFecha] = useState(hoyISO() > c.fecha ? hoyISO() : c.fecha);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reversable = c.estado === "contabilizado" && !c.reversadoPor && !c.reversaDe && c.tipo !== "SI" && datos.puedeAprobar;

  async function reversar() {
    setError(null);
    setOcupado(true);
    try {
      const r = await contabilidad.accion(datos.empresaId, c.id, "reversar", { motivo, fecha });
      if (r.comprobante) onAbrir(r.comprobante.id);
      else onVolver();
    } catch (e) {
      setError(mensajeDe(e));
      // Por si otra persona ya lo cambió.
      contabilidad.comprobante(datos.empresaId, c.id).then((r) => onCambio(r.comprobante)).catch(() => {});
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className={`${tarjeta} flex flex-col gap-4 p-4 sm:p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-semibold text-ink">
            {nombreDe(c)} · {c.descripcion}
          </h2>
          <p className="text-sm text-ash">
            {formatoFechaCorta(c.fecha)} · {claseDe(c)}
            {c.referencia && ` · origen ${c.referencia}`}
            {c.contabilizadoPorNombre && ` · contabilizó ${c.contabilizadoPorNombre}`}
          </p>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] uppercase ${ESTADO_COMPROBANTE[c.estado].chip}`}>
          {ESTADO_COMPROBANTE[c.estado].label}
        </span>
      </div>
      {c.reversadoPor && (
        <Aviso tipo="nota">
          Este comprobante fue reversado.{" "}
          <button className="underline" onClick={() => onAbrir(c.reversadoPor!)}>
            Ver la reversión
          </button>
        </Aviso>
      )}
      {c.reversaDe && (
        <Aviso tipo="nota">
          Es la reversión de otro comprobante.{" "}
          <button className="underline" onClick={() => onAbrir(c.reversaDe!)}>
            Ver el original
          </button>
        </Aviso>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-ink/10 text-left font-mono text-[10px] uppercase tracking-wider text-ash">
              <th className="py-2 pr-3">Cuenta</th>
              <th className="py-2 pr-3">Tercero y detalle</th>
              <th className="py-2 pr-3 text-right">Débito</th>
              <th className="py-2 text-right">Crédito</th>
            </tr>
          </thead>
          <tbody>
            {c.lineas.map((l, i) => (
              <tr key={i} className="border-b border-ink/5 align-top">
                <td className="py-2 pr-3">
                  <span className="font-mono">{l.codigo}</span> {l.cuentaNombre}
                </td>
                <td className="py-2 pr-3 text-ash">
                  {[l.terceroNombre, l.descripcion, l.documentoRef && `Doc. ${l.documentoRef}`, l.centroCosto && `CC ${l.centroCosto}`].filter(Boolean).join(" · ")}
                </td>
                <td className="py-2 pr-3 text-right font-mono">{l.debito ? pesos(l.debito) : ""}</td>
                <td className="py-2 text-right font-mono">{l.credito ? pesos(l.credito) : ""}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td className="py-2" colSpan={2}>
                Totales
              </td>
              <td className="py-2 pr-3 text-right font-mono">{pesos(c.debitos)}</td>
              <td className="py-2 text-right font-mono">{pesos(c.creditos)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {c.estado === "por_revisar" && <Aviso tipo="nota">Enviado a revisión. Lo contabiliza un contador, líder de equipo o gerencia.</Aviso>}
      {error && <Aviso>{error}</Aviso>}
      {reversable &&
        (reversando ? (
          <div className="flex flex-wrap items-end gap-2 border-t border-ink/10 pt-4">
            <Campo etiqueta="Fecha de la reversión">
              <input type="date" className={entrada} value={fecha} min={c.fecha} onChange={(e) => setFecha(e.target.value)} />
            </Campo>
            <Campo etiqueta="Motivo" className="flex-1">
              <input autoFocus className={entrada} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            </Campo>
            <Boton variante="peligro" ocupado={ocupado} onClick={reversar}>
              Confirmar reversión
            </Boton>
            <Boton variante="secundario" onClick={() => setReversando(false)}>
              Cancelar
            </Boton>
          </div>
        ) : (
          <Boton variante="secundario" className="self-start" onClick={() => setReversando(true)}>
            Reversar
          </Boton>
        ))}
    </div>
  );
}

const ACCIONES: Record<string, string> = {
  creado: "Creó el comprobante",
  editado: "Lo editó",
  enviado_a_revision: "Lo envió a revisión",
  devuelto: "Lo devolvió",
  contabilizado: "Lo contabilizó",
  reversado: "Lo reversó",
  soporte_adjunto: "Adjuntó un soporte",
};

function Anexos({ datos, comprobante, onCambio }: { datos: DatosContables; comprobante: ComprobanteDetalle; onCambio: (c: ComprobanteDetalle) => void }) {
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function subir(archivo: File | undefined) {
    if (!archivo) return;
    setError(null);
    setSubiendo(true);
    try {
      onCambio((await contabilidad.subirSoporte(datos.empresaId, comprobante.id, archivo)).comprobante);
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setSubiendo(false);
    }
  }

  async function descargar(documentoId: string) {
    try {
      const { url } = await contabilidad.urlSoporte(datos.empresaId, documentoId);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (e) {
      setError(mensajeDe(e));
    }
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className={`${tarjeta} p-4`}>
        <h3 className="font-display text-base font-semibold text-ink">Soportes</h3>
        <div className="mt-2 flex flex-col items-start gap-1.5">
          {comprobante.soportes.length === 0 && <p className="text-sm text-ash">Sin soportes adjuntos.</p>}
          {comprobante.soportes.map((s) => (
            <button key={s.id} onClick={() => descargar(s.id)} className="flex max-w-full items-center gap-1.5 rounded-md bg-ink/5 px-2 py-1 text-xs text-ink/70 hover:bg-ink/10">
              <Download size={11} /> <span className="truncate">{s.nombreArchivo}</span>
            </button>
          ))}
          <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-ink/15 bg-white/80 px-3.5 py-1.5 text-xs font-semibold text-ink/80 hover:border-magenta/40">
            <Paperclip size={12} /> {subiendo ? "Subiendo…" : "Adjuntar PDF, XML o imagen"}
            <input
              type="file"
              className="sr-only"
              disabled={subiendo}
              accept=".pdf,.xml,.jpg,.jpeg,.png,.webp"
              onChange={(e) => {
                void subir(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          {error && <p className="text-xs text-folio-red">{error}</p>}
        </div>
      </section>
      <section className={`${tarjeta} p-4`}>
        <h3 className="font-display text-base font-semibold text-ink">Historial</h3>
        <ul className="mt-2 flex flex-col gap-1.5 text-xs text-ash">
          {comprobante.eventos.map((e, i) => (
            <li key={i}>
              <span className="font-medium text-ink">{e.empleadoNombre ?? "Cuenta eliminada"}</span> · {ACCIONES[e.accion] ?? e.accion}
              {e.detalle && `: ${e.detalle}`} · {new Date(e.creadoEn).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })}
            </li>
          ))}
          {comprobante.importado && <li>Cargado desde una importación.</li>}
        </ul>
      </section>
    </div>
  );
}
