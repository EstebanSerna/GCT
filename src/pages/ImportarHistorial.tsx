// Importar el historial del cronograma de trabajo (Excel) a la bitácora.
// Solo gerencia. Se elige el archivo ya preparado, se confirma de quién es cada
// hoja y a qué cliente corresponde cada empresa, se simula y luego se carga.
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Lock } from "lucide-react";
import { api, ApiError, type FilaHistorial, type ResultadoImportacion, type SugerenciaEmpresa } from "../lib/api";
import { duracion } from "../lib/bitacora";
import { formatoNombre } from "../lib/texto";
import { Aviso, Boton, entrada, tarjeta } from "./contabilidad/ui";

type FilaArchivo = FilaHistorial & { persona: string };
interface Preparacion {
  cuentas: { id: number; nombre: string; rol: string }[];
  clientes: { id: string; nombre: string }[];
  categorias: { id: string; nombre: string }[];
  sugerencias: SugerenciaEmpresa[];
}

const CHUNK = 400;
const sinTildes = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default function ImportarHistorial() {
  const entradaArchivo = useRef<HTMLInputElement>(null);
  const [filas, setFilas] = useState<FilaArchivo[] | null>(null);
  const [prep, setPrep] = useState<Preparacion | null>(null);
  const [cuenta, setCuenta] = useState<Record<string, string>>({}); // hoja → id de cuenta
  const [destino, setDestino] = useState<Record<string, string>>({}); // empresa → "c:id" | "k:cat"
  const [error, setError] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState<string | null>(null);
  const [resultados, setResultados] = useState<Record<string, ResultadoImportacion> | null>(null);
  const [simulacion, setSimulacion] = useState(true);

  const hojas = useMemo(() => [...new Set((filas ?? []).map((f) => f.persona))], [filas]);
  const empresas = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of filas ?? []) m.set(f.empresa.toLowerCase(), (m.get(f.empresa.toLowerCase()) ?? 0) + (f.fin - f.ini));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [filas]);

  async function leerArchivo(archivo: File) {
    setError(null);
    setResultados(null);
    try {
      const datos = JSON.parse(await archivo.text()) as { filas?: FilaArchivo[] };
      if (!Array.isArray(datos.filas) || datos.filas.length === 0 || !datos.filas.every((f) => f.persona && f.fecha && Number.isInteger(f.ini) && Number.isInteger(f.fin))) {
        throw new Error("Ese archivo no es el historial preparado. Usa el que te entregó Claude.");
      }
      const p = await api.sugerirImportacion([...new Set(datos.filas.map((f) => f.empresa.toLowerCase()))]);
      setFilas(datos.filas);
      setPrep(p);
      // Cada hoja se empareja con la cuenta cuyo nombre la contiene (solo si es una sola).
      const porHoja: Record<string, string> = {};
      for (const h of new Set(datos.filas.map((f) => f.persona))) {
        const coinciden = p.cuentas.filter((c) => sinTildes(c.nombre).split(/\s+/).includes(sinTildes(h)));
        if (coinciden.length === 1) porHoja[h] = String(coinciden[0].id);
      }
      setCuenta(porHoja);
      const porEmpresa: Record<string, string> = {};
      for (const s of p.sugerencias) porEmpresa[s.texto] = s.clienteId ? `c:${s.clienteId}` : s.categoria ? `k:${s.categoria}` : "k:otro";
      setDestino(porEmpresa);
    } catch (e) {
      setFilas(null);
      setPrep(null);
      setError(e instanceof ApiError || e instanceof Error ? e.message : "No se pudo leer el archivo.");
    }
  }

  async function correr(simular: boolean) {
    if (!filas) return;
    setError(null);
    setSimulacion(simular);
    const mapa: Record<string, { clienteId?: string; categoria?: string }> = {};
    for (const [texto, v] of Object.entries(destino)) mapa[texto] = v.startsWith("c:") ? { clienteId: v.slice(2) } : { categoria: v.slice(2) };
    const salida: Record<string, ResultadoImportacion> = {};
    try {
      for (const hoja of hojas) {
        const suyas = filas.filter((f) => f.persona === hoja).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.ini - b.ini);
        for (let i = 0; i < suyas.length; i += CHUNK) {
          setTrabajando(`${simular ? "Revisando" : "Importando"} ${hoja}… ${Math.min(i + CHUNK, suyas.length)} de ${suyas.length}`);
          const r = await api.importarHistorial(Number(cuenta[hoja]), suyas.slice(i, i + CHUNK), mapa, simular);
          const a = salida[hoja];
          salida[hoja] = a
            ? { ...a, recibidas: a.recibidas + r.recibidas, importables: a.importables + r.importables, importadas: a.importadas + r.importadas, invalidas: a.invalidas + r.invalidas, yaEstaban: a.yaEstaban + r.yaEstaban, cruzanConLoRegistrado: a.cruzanConLoRegistrado + r.cruzanConLoRegistrado, aOtraEmpresa: a.aOtraEmpresa + r.aOtraEmpresa }
            : r;
        }
      }
      setResultados(salida);
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : "No se pudo importar.");
      setResultados(Object.keys(salida).length ? salida : null);
    } finally {
      setTrabajando(null);
    }
  }

  const todasConCuenta = hojas.length > 0 && hojas.every((h) => cuenta[h]);
  const cuentasUsadas = hojas.map((h) => cuenta[h]).filter(Boolean);
  const repetidas = new Set(cuentasUsadas).size !== cuentasUsadas.length;
  const aOtra = empresas.filter(([t]) => destino[t] === "k:otro").length;

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 sm:px-8 sm:py-10">
      <Link to="/bitacora-equipo" className="flex items-center gap-1 text-xs font-semibold text-ash hover:text-ink">
        <ArrowLeft size={13} /> Bitácora del equipo
      </Link>
      <p className="mt-3 flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-ash">
        <Lock size={11} /> Solo gerencia
      </p>
      <h1 className="mt-1 font-display text-3xl font-semibold text-ink">Importar historial del Excel</h1>
      <p className="mt-2 text-sm text-ash">
        Pasa el cronograma de trabajo diario a la bitácora de cada persona. Primero se simula (no se guarda nada) y, si todo se ve bien, se carga. Si lo cargas dos veces no se duplica.
      </p>

      <section className={`${tarjeta} mt-6 p-4`}>
        <h2 className="font-display text-lg font-semibold text-ink">1. El archivo</h2>
        <p className="mt-1 text-sm text-ash">Elige el archivo <strong className="text-ink">historial-bitacora-gct.json</strong>.</p>
        <input ref={entradaArchivo} type="file" accept=".json,application/json" className="mt-3 text-sm" onChange={(e) => e.target.files?.[0] && void leerArchivo(e.target.files[0])} />
        {filas && <p className="mt-2 text-sm text-ink">{filas.length} actividades de {hojas.length} hojas leídas.</p>}
      </section>

      {error && (
        <div className="mt-4">
          <Aviso>{error}</Aviso>
        </div>
      )}

      {filas && prep && (
        <>
          <section className={`${tarjeta} mt-6 p-4`}>
            <h2 className="font-display text-lg font-semibold text-ink">2. ¿De quién es cada hoja?</h2>
            <div className="mt-3 flex flex-col gap-2.5">
              {hojas.map((h) => {
                const mias = filas.filter((f) => f.persona === h);
                const min = mias.reduce((n, f) => n + (f.fin - f.ini), 0);
                return (
                  <div key={h} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_18rem]">
                    <p className="text-sm text-ink">
                      <strong>Hoja «{h}»</strong> <span className="text-ash">· {mias.length} actividades · {duracion(min)}</span>
                    </p>
                    <select className={entrada} value={cuenta[h] ?? ""} onChange={(e) => setCuenta({ ...cuenta, [h]: e.target.value })}>
                      <option value="">Elige la cuenta…</option>
                      {prep.cuentas.map((c) => (
                        <option key={c.id} value={c.id}>
                          {formatoNombre(c.nombre)}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
            {repetidas && <p className="mt-3 text-xs text-folio-red">Dos hojas están asignadas a la misma cuenta. Revísalo.</p>}
          </section>

          <section className={`${tarjeta} mt-6 p-4`}>
            <h2 className="font-display text-lg font-semibold text-ink">3. ¿A qué cliente corresponde cada empresa?</h2>
            <p className="mt-1 text-sm text-ash">
              Está sugerido el cliente más parecido. Lo que no se reconoce queda como «Otro» y conserva el nombre escrito en el Excel dentro de la descripción.
              {aOtra > 0 && <strong className="text-ink"> {aOtra} sin cliente.</strong>}
            </p>
            <div className="mt-3 flex max-h-[28rem] flex-col gap-2 overflow-y-auto pr-1">
              {empresas.map(([texto, min]) => {
                const s = prep.sugerencias.find((x) => x.texto === texto);
                const dudosa = s && !s.clienteId && !!s.mejorOpcion;
                return (
                  <div key={texto} className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-[1fr_20rem]">
                    <p className="min-w-0 text-sm text-ink">
                      <span className="font-medium">{texto || "(sin empresa)"}</span> <span className="text-xs text-ash">· {duracion(min)}</span>
                      {dudosa && <span className="block text-xs text-folio-amber">¿Será {s.mejorOpcion!.nombre}?</span>}
                    </p>
                    <select className={`${entrada} py-1.5 text-xs`} value={destino[texto] ?? "k:otro"} onChange={(e) => setDestino({ ...destino, [texto]: e.target.value })}>
                      <optgroup label="Trabajo de GCT">
                        {prep.categorias.map((c) => (
                          <option key={c.id} value={`k:${c.id}`}>
                            {c.nombre}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Clientes">
                        {prep.clientes.map((c) => (
                          <option key={c.id} value={`c:${c.id}`}>
                            {c.nombre}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>
                );
              })}
            </div>
          </section>

          <section className={`${tarjeta} mt-6 p-4`}>
            <h2 className="font-display text-lg font-semibold text-ink">4. Simular y cargar</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              <Boton variante="secundario" onClick={() => void correr(true)} disabled={!todasConCuenta || repetidas || !!trabajando}>
                Simular (no guarda nada)
              </Boton>
              <Boton onClick={() => void correr(false)} disabled={!todasConCuenta || repetidas || !!trabajando || !resultados || !simulacion}>
                Cargar el historial
              </Boton>
            </div>
            {!resultados && <p className="mt-2 text-xs text-ash">Primero simula; después se habilita cargar.</p>}
            {trabajando && <p className="mt-3 text-sm text-ash">{trabajando}</p>}
            {resultados && (
              <div className="mt-4 overflow-x-auto">
                <p className="mb-2 text-sm font-semibold text-ink">{simulacion ? "Así quedaría (todavía no se guardó nada):" : "Listo, esto se cargó:"}</p>
                <table className="w-full min-w-[32rem] text-left text-sm">
                  <thead className="font-mono text-[10px] uppercase tracking-wider text-ash">
                    <tr>
                      <th className="py-1.5">Hoja</th>
                      <th className="py-1.5">{simulacion ? "Se cargarían" : "Cargadas"}</th>
                      <th className="py-1.5">Ya estaban</th>
                      <th className="py-1.5">Se cruzan</th>
                      <th className="py-1.5">Con datos inválidos</th>
                      <th className="py-1.5">Sin cliente</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(resultados).map(([hoja, r]) => (
                      <tr key={hoja} className="border-t border-ink/5">
                        <td className="py-1.5 font-medium text-ink">{hoja}</td>
                        <td className="py-1.5 font-mono">{simulacion ? r.importables : r.importadas}</td>
                        <td className="py-1.5 font-mono text-ash">{r.yaEstaban}</td>
                        <td className="py-1.5 font-mono text-ash">{r.cruzanConLoRegistrado}</td>
                        <td className="py-1.5 font-mono text-ash">{r.invalidas}</td>
                        <td className="py-1.5 font-mono text-ash">{r.aOtraEmpresa}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!simulacion && (
                  <div className="mt-4">
                    <Aviso tipo="ok">
                      Historial cargado. Mira el resultado en <Link to="/bitacora-equipo" className="font-semibold underline">Bitácora del equipo</Link>, eligiendo un rango de fechas desde el 26 de agosto.
                    </Aviso>
                  </div>
                )}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
