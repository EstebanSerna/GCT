// El resumen del día (tareas y horarios) listo para enviar por WhatsApp.
import { useCallback, useEffect, useState } from "react";
import { Copy, MessageCircle, RefreshCw } from "lucide-react";
import { api, type ResumenDiario as Datos } from "../lib/api";
import { hoyISO } from "../lib/tareas";
import { enlaceWhatsApp } from "../lib/whatsapp";
import { Aviso, Boton, Cargando, entrada } from "../pages/contabilidad/ui";

/** WhatsApp usa *asteriscos* para la negrilla; aquí se muestran igual. */
function conNegrillas(linea: string) {
  return linea.split(/\*([^*]+)\*/).map((parte, i) => (i % 2 ? <strong key={i}>{parte}</strong> : parte));
}

export function ResumenDiario() {
  const [fecha, setFecha] = useState(hoyISO);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  const cargar = useCallback((dia: string) => {
    setCargando(true);
    setError(null);
    setCopiado(false);
    api
      .resumenDiario(dia)
      .then(setDatos)
      .catch((x) => setError(x instanceof Error ? x.message : "No se pudo armar el resumen."))
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => {
    cargar(fecha);
  }, [fecha, cargar]);

  async function copiar() {
    if (!datos) return;
    try {
      await navigator.clipboard.writeText(datos.texto);
      setCopiado(true);
    } catch {
      setError("No se pudo copiar. Selecciona el texto y cópialo a mano.");
    }
  }

  return (
    <section className="mb-6 mt-10">
      <h2 className="font-display text-lg font-semibold text-ink">Resumen del día para WhatsApp</h2>
      <p className="mt-1 text-sm text-ash">Las tareas y los horarios del equipo. Revísalo y envíalo con un toque.</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input
          type="date"
          aria-label="Día del resumen"
          className={`${entrada} !w-auto`}
          value={fecha}
          max={hoyISO()}
          onChange={(e) => e.target.value && setFecha(e.target.value)}
        />
        <Boton variante="secundario" ocupado={cargando} onClick={() => cargar(fecha)}>
          <RefreshCw size={13} /> Actualizar
        </Boton>
      </div>
      {error && (
        <div className="mt-3">
          <Aviso>{error}</Aviso>
        </div>
      )}
      {!datos ? (
        cargando && <Cargando />
      ) : (
        <>
          <div className="mt-3 max-w-md break-words rounded-2xl rounded-tl-sm bg-[#DCF8C6] p-4 font-body text-[13px] leading-relaxed text-ink shadow-sm">
            {datos.texto.split("\n").map((linea, i) => (
              <p key={i} className={linea ? "" : "h-2"}>
                {conNegrillas(linea)}
              </p>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={enlaceWhatsApp(datos.texto, "")}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#1F7A4D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#17603C]"
            >
              <MessageCircle size={14} /> Enviar por WhatsApp
            </a>
            <Boton variante="secundario" onClick={() => void copiar()}>
              <Copy size={13} /> {copiado ? "Copiado" : "Copiar"}
            </Boton>
          </div>
        </>
      )}
    </section>
  );
}
