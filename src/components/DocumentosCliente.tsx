// El expediente de un cliente: todo ordenado por año, área y tipo documental.
import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import { Archive, ArchiveRestore, ChevronRight, Download, FolderDown, FolderUp, Pencil, Search, Upload } from "lucide-react";
import { useApp } from "../context/AppContext";
import { contabilidad } from "../lib/contabilidad";
import {
  apiDocumentos,
  EXTENSIONES_DOCUMENTO,
  MAXIMO_DOCUMENTO,
  MESES_DOCUMENTO,
  reconocerPorNombre,
  type Area,
  type Clasificacion,
  type DocumentoCliente,
} from "../lib/documentos";
import { fechaHora, tamanoLegible } from "../lib/tareas";
import { formatoNombre } from "../lib/texto";
import { Aviso, Boton, Campo, Cargando, entrada, tarjeta, Vacio } from "../pages/contabilidad/ui";

const mensaje = (x: unknown, otro: string) => (x instanceof Error ? x.message : otro);
const MAXIMO_POR_TANDA = 500;
/** Archivos del sistema o temporales que vienen dentro de las carpetas. */
const sobra = (nombre: string) => nombre.startsWith(".") || nombre.startsWith("~$") || /^(thumbs\.db|desktop\.ini)$/i.test(nombre);
const llano = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const areaDeTipo = (areas: Area[], tipo: string) => areas.find((a) => tipo in a.tipos);

function CamposClasificacion({ areas, valor, onCambio }: { areas: Area[]; valor: Clasificacion; onCambio: (c: Clasificacion) => void }) {
  const area = areaDeTipo(areas, valor.categoria) ?? areas[0];
  return (
    <div className={`grid grid-cols-1 gap-3 ${area.permanente ? "sm:grid-cols-2" : "sm:grid-cols-[2fr_2fr_1fr_1.3fr]"}`}>
      <Campo etiqueta="Área">
        <select className={entrada} value={area.id} onChange={(e) => onCambio({ ...valor, categoria: Object.keys(areas.find((a) => a.id === e.target.value)!.tipos)[0] })}>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.codigo} · {a.nombre}
            </option>
          ))}
        </select>
      </Campo>
      <Campo etiqueta="Tipo de documento">
        <select className={entrada} value={valor.categoria} onChange={(e) => onCambio({ ...valor, categoria: e.target.value })}>
          {Object.entries(area.tipos).map(([id, nombre]) => (
            <option key={id} value={id}>
              {nombre}
            </option>
          ))}
        </select>
      </Campo>
      {!area.permanente && (
        <>
          <Campo etiqueta="Año">
            <input
              type="number"
              min={1990}
              max={2100}
              required
              className={entrada}
              value={valor.anio ?? ""}
              onChange={(e) => onCambio({ ...valor, anio: e.target.value ? Number(e.target.value) : null })}
            />
          </Campo>
          <Campo etiqueta="Mes">
            <select className={entrada} value={valor.mes ?? ""} onChange={(e) => onCambio({ ...valor, mes: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Todo el año</option>
              {MESES_DOCUMENTO.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
          </Campo>
        </>
      )}
    </div>
  );
}

export function DocumentosCliente({ clienteId }: { clienteId: string }) {
  const { usuarioActual } = useApp();
  const descargaTodo = usuarioActual?.rol !== "contador" && usuarioActual?.rol !== "auxiliar";
  const [datos, setDatos] = useState<{ areas: Area[]; documentos: DocumentoCliente[] } | null>(null);
  const [archivados, setArchivados] = useState(false);
  const [clasificacion, setClasificacion] = useState<Clasificacion>(() => ({ categoria: "otro", anio: new Date().getFullYear(), mes: null, descripcion: "" }));
  const [reconocer, setReconocer] = useState(true);
  const [avance, setAvance] = useState<string | null>(null);
  const [resultado, setResultado] = useState<{ guardados: number; repetidos: number; sinClasificar: number; fallos: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [area, setArea] = useState("");
  const [anio, setAnio] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [editando, setEditando] = useState<(Clasificacion & { id: string }) | null>(null);
  const [bajando, setBajando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setDatos(await apiDocumentos.listar(clienteId, archivados));
    } catch (x) {
      setError(mensaje(x, "No se pudieron cargar los documentos."));
      setDatos({ areas: [], documentos: [] });
    }
  }, [clienteId, archivados]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  /** La clasificación de un archivo: lo que diga su nombre y, si no, lo escogido arriba. */
  function clasificar(archivo: File): { c: Clasificacion; reconocido: boolean } {
    const ruta = archivo.webkitRelativePath || archivo.name;
    const pista = reconocer ? reconocerPorNombre(ruta) : {};
    const visibles = datos?.areas ?? [];
    const categoria = pista.categoria && areaDeTipo(visibles, pista.categoria) ? pista.categoria : clasificacion.categoria;
    const permanente = areaDeTipo(visibles, categoria)?.permanente ?? false;
    // De una carpeta se conserva la ruta, para no perder cómo estaba organizado.
    const carpeta = archivo.webkitRelativePath.split("/").slice(0, -1).join(" / ");
    return {
      reconocido: Boolean(pista.categoria),
      c: {
        categoria,
        anio: permanente ? null : (pista.anio ?? clasificacion.anio ?? new Date().getFullYear()),
        mes: permanente ? null : (pista.mes ?? (pista.anio ? null : clasificacion.mes)),
        descripcion: [clasificacion.descripcion.trim(), carpeta].filter(Boolean).join(" · "),
      },
    };
  }

  async function subir(e: ChangeEvent<HTMLInputElement>) {
    const elegidos = [...(e.target.files ?? [])].filter((f) => !sobra(f.name));
    e.target.value = "";
    if (!elegidos.length) return;
    setError(null);
    setResultado(null);
    if (elegidos.length > MAXIMO_POR_TANDA) {
      setError(`Son ${elegidos.length} archivos. Sube máximo ${MAXIMO_POR_TANDA} a la vez, por ejemplo una carpeta por año.`);
      return;
    }
    const r = { guardados: 0, repetidos: 0, sinClasificar: 0, fallos: [] as string[] };
    for (const [i, archivo] of elegidos.entries()) {
      setAvance(`Subiendo ${i + 1} de ${elegidos.length}: ${archivo.name}`);
      const extension = archivo.name.split(".").pop()?.toLowerCase() ?? "";
      if (!EXTENSIONES_DOCUMENTO.includes(extension)) r.fallos.push(`${archivo.name}: ese tipo de archivo no se admite.`);
      else if (archivo.size > MAXIMO_DOCUMENTO) r.fallos.push(`${archivo.name}: pesa más de 50 MB.`);
      else if (!archivo.size) r.fallos.push(`${archivo.name}: está vacío.`);
      else {
        const { c, reconocido } = clasificar(archivo);
        try {
          const { estado } = await apiDocumentos.subir(clienteId, archivo, c);
          if (estado === "guardado") {
            r.guardados++;
            if (c.categoria === "otro" && !reconocido) r.sinClasificar++;
          } else r.repetidos++;
        } catch (x) {
          r.fallos.push(`${archivo.name}: ${mensaje(x, "no se pudo subir.")}`);
        }
      }
    }
    setAvance(null);
    setResultado(r);
    await cargar();
  }

  async function hacer(accion: () => Promise<unknown>) {
    setError(null);
    try {
      await accion();
      await cargar();
      return true;
    } catch (x) {
      setError(mensaje(x, "No se pudo completar."));
      return false;
    }
  }

  async function descargar(d: DocumentoCliente) {
    setError(null);
    try {
      const { url } = d.facturaId ? await contabilidad.urlFactura(clienteId, d.facturaId, d.archivo!) : await apiDocumentos.descargar(d.id);
      window.location.assign(url);
    } catch (x) {
      setError(mensaje(x, "No se pudo descargar."));
    }
  }

  async function descargarExpediente() {
    setError(null);
    setBajando(true);
    try {
      const url = URL.createObjectURL(await apiDocumentos.expediente(clienteId, anio));
      const a = document.createElement("a");
      a.href = url;
      a.download = `Expediente${anio ? ` ${anio}` : ""}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (x) {
      setError(mensaje(x, "No se pudo descargar el expediente."));
    } finally {
      setBajando(false);
    }
  }

  if (!datos) return <Cargando />;
  const { areas, documentos } = datos;
  const tipoNombre = (tipo: string) => areaDeTipo(areas, tipo)?.tipos[tipo] ?? tipo;
  const q = llano(busqueda.trim());
  const visibles = documentos.filter(
    (d) =>
      (!area || d.area === area) &&
      // Al filtrar un año se siguen viendo los permanentes.
      (!anio || d.anio === null || String(d.anio) === anio) &&
      (!q || llano(`${d.nombre} ${d.nombreNormalizado} ${d.descripcion} ${d.detalleOrigen} ${tipoNombre(d.categoria)}`).includes(q))
  );
  const anios = [...new Set(documentos.map((d) => d.anio).filter((a): a is number => a !== null))].sort((a, b) => b - a);
  const basicos = ["rut", "camara", "representante", ...(areas.some((a) => a.id === "contrato") ? ["contrato"] : [])];
  const faltan = archivados ? [] : basicos.filter((t) => !documentos.some((d) => d.categoria === t)).map(tipoNombre);
  // Expediente: primero los permanentes y luego cada año, del más reciente al más antiguo.
  const grupos = [null, ...anios]
    .map((a) => ({
      anio: a,
      areas: areas
        .map((x) => ({
          area: x,
          lista: visibles
            .filter((d) => d.anio === a && d.area === x.id)
            .sort((m, n) => (n.mes ?? 0) - (m.mes ?? 0) || m.categoria.localeCompare(n.categoria) || m.nombreNormalizado.localeCompare(n.nombreNormalizado)),
        }))
        .filter((x) => x.lista.length),
    }))
    .filter((g) => g.areas.length);
  const abrirTodo = Boolean(q || area);
  const boton = "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold";

  const fila = (d: DocumentoCliente) => (
    <li key={d.id} className="border-t border-ink/10 px-3 py-2.5">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <p className="break-words text-sm font-semibold text-ink">{d.nombre}</p>
          <p className="mt-0.5 break-words text-xs text-ash">
            <span className="font-medium text-magenta-deep">{tipoNombre(d.categoria)}</span>
            {d.mes !== null && ` · ${MESES_DOCUMENTO[d.mes - 1]}`}
            {d.detalleOrigen && ` · ${d.detalleOrigen}`}
            {d.descripcion && ` · ${d.descripcion}`}
          </p>
          <p className="mt-0.5 text-[11px] text-ash-light">
            {d.subidoPor ? formatoNombre(d.subidoPor) : "Alguien del equipo"} · {fechaHora(d.subidoEn)}
            {tamanoLegible(d.tamanoBytes) && ` · ${tamanoLegible(d.tamanoBytes)}`}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-1.5">
          <Boton variante="secundario" className="px-3 py-1 text-xs" onClick={() => void descargar(d)}>
            <Download size={12} /> Descargar
          </Boton>
          {d.puedeArchivar && !d.archivado && (
            <Boton
              variante="secundario"
              className="px-2.5 py-1 text-xs"
              aria-label={`Reclasificar ${d.nombre}`}
              title="Reclasificar"
              onClick={() => setEditando({ id: d.id, categoria: d.categoria, anio: d.anio ?? new Date().getFullYear(), mes: d.mes, descripcion: d.descripcion })}
            >
              <Pencil size={12} />
            </Boton>
          )}
          {d.puedeArchivar && (
            <Boton
              variante="secundario"
              className="px-2.5 py-1 text-xs"
              aria-label={`${d.archivado ? "Restaurar" : "Archivar"} ${d.nombre}`}
              title={d.archivado ? "Restaurar" : "Archivar"}
              onClick={() => void hacer(() => (d.archivado ? apiDocumentos.restaurar(d.id) : apiDocumentos.archivar(d.id)))}
            >
              {d.archivado ? <ArchiveRestore size={12} /> : <Archive size={12} />}
            </Boton>
          )}
        </div>
      </div>
      {editando?.id === d.id && (
        <form
          className="mt-3 flex flex-col gap-3 border-t border-ink/10 pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void hacer(() => apiDocumentos.clasificar(d.id, editando)).then((ok) => ok && setEditando(null));
          }}
        >
          <CamposClasificacion areas={areas} valor={editando} onCambio={(c) => setEditando({ ...c, id: d.id })} />
          <Campo etiqueta="Descripción">
            <input className={entrada} maxLength={300} value={editando.descripcion} onChange={(e) => setEditando({ ...editando, descripcion: e.target.value })} />
          </Campo>
          <div className="flex justify-end gap-2">
            <Boton variante="secundario" className="px-3 py-1.5 text-xs" onClick={() => setEditando(null)}>
              Cancelar
            </Boton>
            <Boton type="submit" className="px-3 py-1.5 text-xs">
              Guardar
            </Boton>
          </div>
        </form>
      )}
    </li>
  );

  return (
    <section aria-label="Documentos del cliente" className="flex flex-col gap-4">
      {areas.length > 0 && (
        <details className={`${tarjeta} p-4`} open={documentos.length === 0}>
          <summary className="cursor-pointer font-display text-lg font-semibold text-ink">Subir documentos</summary>
          <div className="mt-3 flex flex-col gap-3">
            <p className="text-sm text-ash">
              Hasta 50 MB cada uno; el mismo archivo no se guarda dos veces. No subas contraseñas ni claves.
            </p>
            <label className="flex items-start gap-2 text-sm text-ink">
              <input type="checkbox" className="mt-0.5 accent-magenta" checked={reconocer} onChange={(e) => setReconocer(e.target.checked)} />
              <span>
                Clasificar por el nombre de archivos y carpetas <span className="text-ash">· lo que no se reconozca queda como escojas abajo</span>
              </span>
            </label>
            <CamposClasificacion areas={areas} valor={clasificacion} onCambio={setClasificacion} />
            <Campo etiqueta="Descripción (opcional)">
              <input className={entrada} maxLength={150} value={clasificacion.descripcion} onChange={(e) => setClasificacion({ ...clasificacion, descripcion: e.target.value })} />
            </Campo>
            <div className="flex flex-wrap gap-2">
              <label className={`${boton} bg-magenta text-white hover:bg-magenta-deep ${avance ? "pointer-events-none opacity-50" : ""}`}>
                <Upload size={14} /> Escoger archivos
                <input type="file" multiple className="sr-only" disabled={avance !== null} onChange={subir} accept={EXTENSIONES_DOCUMENTO.map((x) => `.${x}`).join(",")} />
              </label>
              <label className={`${boton} border border-ink/15 bg-white text-ink hover:border-magenta/40 hover:text-magenta-deep ${avance ? "pointer-events-none opacity-50" : ""}`}>
                <FolderUp size={14} /> Subir una carpeta
                <input type="file" multiple className="sr-only" disabled={avance !== null} onChange={subir} ref={(el) => el?.setAttribute("webkitdirectory", "")} />
              </label>
            </div>
            {avance && (
              <p role="status" className="break-words text-xs text-ash">
                {avance}. No cierres esta pantalla.
              </p>
            )}
            {resultado && (
              <Aviso tipo={resultado.fallos.length || resultado.sinClasificar ? "nota" : "ok"}>
                Guardados: {resultado.guardados}
                {resultado.repetidos > 0 && ` · Ya estaban: ${resultado.repetidos}`}
                {resultado.sinClasificar > 0 && ` · Quedaron en «Sin clasificar»: ${resultado.sinClasificar} (reclasifícalos con el lápiz)`}
                {resultado.fallos.length > 0 && (
                  <>
                    {" "}
                    · No se subieron: {resultado.fallos.length}
                    <ul className="mt-1 list-disc break-words pl-5 text-xs">
                      {resultado.fallos.slice(0, 20).map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  </>
                )}
              </Aviso>
            )}
          </div>
        </details>
      )}

      {error && <Aviso>{error}</Aviso>}
      {faltan.length > 0 && <p className="text-sm text-folio-amber">Documentos básicos que faltan: {faltan.join(", ")}.</p>}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_14rem_10rem]">
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ash-light" />
          <input type="search" aria-label="Buscar documentos" placeholder="Buscar en el expediente..." className={`${entrada} pl-9`} value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        </div>
        <select aria-label="Filtrar por área" className={entrada} value={area} onChange={(e) => setArea(e.target.value)}>
          <option value="">Todas las áreas</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.codigo} · {a.nombre}
            </option>
          ))}
        </select>
        <select aria-label="Filtrar por año" className={entrada} value={anio} onChange={(e) => setAnio(e.target.value)}>
          <option value="">Todos los años</option>
          {anios.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ash">
          {visibles.length} de {documentos.length} documento{documentos.length === 1 ? "" : "s"}
        </p>
        {descargaTodo && !archivados && documentos.length > 0 && (
          <Boton variante="secundario" ocupado={bajando} onClick={() => void descargarExpediente()}>
            <FolderDown size={14} /> Descargar expediente {anio || "completo"} (.zip)
          </Boton>
        )}
      </div>

      {grupos.length === 0 ? (
        <Vacio>{documentos.length ? "Ningún documento coincide." : archivados ? "No hay documentos archivados." : "Este cliente todavía no tiene documentos."}</Vacio>
      ) : (
        grupos.map((g, i) => (
          <div key={g.anio ?? "permanentes"}>
            <h3 className="mb-2 font-display text-lg font-semibold text-ink">{g.anio ?? "Permanentes"}</h3>
            <div className="flex flex-col gap-2">
              {g.areas.map(({ area: x, lista }) => (
                // La clave cambia al buscar, para abrir lo que coincide.
                <details key={`${x.id}-${abrirTodo}`} className={`${tarjeta} group`} open={abrirTodo || i === 0}>
                  <summary className="flex cursor-pointer items-center gap-2 px-3 py-2.5 text-sm font-semibold text-ink">
                    <ChevronRight size={14} className="shrink-0 text-ash transition-transform group-open:rotate-90" />
                    <span className="min-w-0 flex-1">
                      {x.codigo} · {x.nombre}
                    </span>
                    <span className="shrink-0 rounded-full bg-ink/10 px-2 py-0.5 font-mono text-[11px] text-ash">{lista.length}</span>
                  </summary>
                  <ul>{lista.map(fila)}</ul>
                </details>
              ))}
            </div>
          </div>
        ))
      )}
      <button
        type="button"
        aria-pressed={archivados}
        className="self-start text-xs text-ash underline underline-offset-4 hover:text-magenta-deep"
        onClick={() => {
          setDatos(null);
          setArchivados((v) => !v);
        }}
      >
        {archivados ? "Volver a los documentos activos" : "Ver archivados"}
      </button>
    </section>
  );
}
