// Crear o corregir una nota de un cliente, con su alerta.
import { useEffect, useState, type FormEvent } from "react";
import { useApp } from "../context/AppContext";
import { apiNotas, REPETICIONES, TEMAS, type Nota, type PersonaAviso, type Repeticion } from "../lib/notas";
import { hoyISO } from "../lib/tareas";
import { formatoNombre } from "../lib/texto";
import { Aviso, Boton, Campo, entrada, tarjeta } from "../pages/contabilidad/ui";

const ANTICIPACION: Record<number, string> = {
  0: "El mismo día",
  1: "1 día antes",
  3: "3 días antes",
  7: "1 semana antes",
  15: "15 días antes",
  30: "1 mes antes",
};

export function FormularioNota({ clienteId, nota, onCerrar }: { clienteId: string; nota?: Nota; onCerrar: () => void }) {
  const { guardarNota } = useApp();
  const [titulo, setTitulo] = useState(nota?.titulo ?? "");
  const [detalle, setDetalle] = useState(nota?.detalle ?? "");
  const [tema, setTema] = useState(nota?.tema ?? "general");
  const [destacada, setDestacada] = useState(nota?.destacada ?? false);
  const [conAlerta, setConAlerta] = useState(Boolean(nota?.alerta));
  const [fecha, setFecha] = useState(nota?.alerta?.fecha ?? "");
  const [diasAntes, setDiasAntes] = useState(nota?.alerta?.diasAntes ?? 7);
  const [repite, setRepite] = useState<Repeticion>(nota?.alerta?.repite ?? "no");
  const [personas, setPersonas] = useState<PersonaAviso[] | null>(null);
  const [avisarA, setAvisarA] = useState<Set<string>>(new Set(nota?.alerta?.avisarA.map((p) => p.id) ?? []));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const teniaAlerta = Boolean(nota?.alerta);
  useEffect(() => {
    apiNotas
      .personas(clienteId)
      .then(({ personas: lista }) => {
        setPersonas(lista);
        // Una alerta nueva empieza avisando al responsable, al revisor y a quien escribe.
        if (!teniaAlerta) setAvisarA(new Set(lista.filter((p) => p.porDefecto).map((p) => p.id)));
      })
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudo cargar el equipo."));
  }, [clienteId, teniaAlerta]);

  const hoy = hoyISO();
  const anterior = nota?.alerta?.fecha;

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const elegidas = (personas ?? []).filter((p) => avisarA.has(p.id)).map((p) => Number(p.id));
    if (conAlerta && !elegidas.length) {
      setError("Escoge al menos una persona a quien avisar.");
      return;
    }
    setGuardando(true);
    const r = await guardarNota(
      clienteId,
      { titulo, detalle, tema, destacada, alerta: conAlerta ? { fecha, diasAntes, repite, avisarA: elegidas } : null },
      nota?.id
    );
    setGuardando(false);
    if (r.ok) onCerrar();
    else setError(r.error ?? "No se pudo guardar.");
  }

  function alternar(id: string) {
    setAvisarA((actual) => {
      const copia = new Set(actual);
      if (!copia.delete(id)) copia.add(id);
      return copia;
    });
  }

  const dias = ANTICIPACION[diasAntes] ? ANTICIPACION : { ...ANTICIPACION, [diasAntes]: `${diasAntes} días antes` };

  return (
    <form onSubmit={guardar} className={`${tarjeta} flex flex-col gap-3 border-magenta/25 p-4`}>
      <p className="font-display text-base font-semibold text-ink">{nota ? "Editar nota" : "Nueva nota"}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_11rem]">
        <Campo etiqueta="Título">
          <input
            className={entrada}
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            maxLength={160}
            required
            autoFocus
            placeholder="Ej.: Revisar saldo a favor antes de presentar"
          />
        </Campo>
        <Campo etiqueta="Tema">
          <select className={entrada} value={tema} onChange={(e) => setTema(e.target.value)}>
            {Object.entries(TEMAS).map(([clave, texto]) => (
              <option key={clave} value={clave}>
                {texto}
              </option>
            ))}
          </select>
        </Campo>
      </div>
      <Campo etiqueta="Apuntes">
        <textarea
          className={`${entrada} min-h-24`}
          value={detalle}
          onChange={(e) => setDetalle(e.target.value)}
          maxLength={4000}
          placeholder="Lo que hay que tener presente de este cliente (sin contraseñas ni claves)."
        />
      </Campo>
      <label className="flex items-start gap-2 text-sm text-ink">
        <input type="checkbox" className="mt-0.5 accent-magenta" checked={destacada} onChange={(e) => setDestacada(e.target.checked)} />
        <span>
          Tener presente <span className="text-ash">· queda visible cada vez que se trabaje este cliente</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm text-ink">
        <input type="checkbox" className="mt-0.5 accent-magenta" checked={conAlerta} onChange={(e) => setConAlerta(e.target.checked)} />
        <span>
          Ponerle alerta <span className="text-ash">· avisa en una fecha hasta que alguien la atienda</span>
        </span>
      </label>

      {conAlerta && (
        <div className="flex flex-col gap-3 rounded-lg border border-ink/10 bg-paper p-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Campo etiqueta="Fecha">
              <input
                type="date"
                className={entrada}
                value={fecha}
                min={anterior && anterior < hoy ? anterior : hoy}
                onChange={(e) => setFecha(e.target.value)}
                required
              />
            </Campo>
            <Campo etiqueta="Empezar a avisar">
              <select className={entrada} value={diasAntes} onChange={(e) => setDiasAntes(Number(e.target.value))}>
                {Object.entries(dias).map(([n, texto]) => (
                  <option key={n} value={n}>
                    {texto}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo etiqueta="Se repite">
              <select className={entrada} value={repite} onChange={(e) => setRepite(e.target.value as Repeticion)}>
                {Object.entries(REPETICIONES).map(([clave, texto]) => (
                  <option key={clave} value={clave}>
                    {texto}
                  </option>
                ))}
              </select>
            </Campo>
          </div>
          <fieldset>
            <legend className="font-mono text-[10px] uppercase tracking-wider text-ash">Avisar a</legend>
            {!personas ? (
              <p className="mt-1 text-xs text-ash">Cargando el equipo…</p>
            ) : (
              <div className="mt-1.5 flex flex-wrap gap-2">
                {personas.map((p) => (
                  <label
                    key={p.id}
                    className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                      avisarA.has(p.id) ? "border-magenta/50 bg-magenta/10 text-magenta-deep" : "border-ink/15 bg-white text-ash"
                    }`}
                  >
                    <input type="checkbox" className="accent-magenta" checked={avisarA.has(p.id)} onChange={() => alternar(p.id)} />
                    {formatoNombre(p.nombre)}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        </div>
      )}

      {error && <Aviso>{error}</Aviso>}
      <div className="flex justify-end gap-2">
        <Boton variante="secundario" onClick={onCerrar}>
          Cancelar
        </Boton>
        <Boton type="submit" ocupado={guardando}>
          Guardar nota
        </Boton>
      </div>
    </form>
  );
}
