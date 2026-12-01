// El bloc de notas de un cliente.
import { useCallback, useEffect, useState } from "react";
import { Plus, StickyNote } from "lucide-react";
import { useApp } from "../context/AppContext";
import { apiNotas, ordenarNotas, type Nota } from "../lib/notas";
import { Boton, Cargando, Vacio } from "../pages/contabilidad/ui";
import { FormularioNota } from "./FormularioNota";
import { TarjetaNota } from "./TarjetaNota";

export function NotasCliente({ clienteId }: { clienteId: string }) {
  const { notas, notasListas, recargarNotas } = useApp();
  const [nueva, setNueva] = useState(false);
  const [verArchivadas, setVerArchivadas] = useState(false);
  const [verAtendidas, setVerAtendidas] = useState(false);
  const [archivadas, setArchivadas] = useState<Nota[] | null>(null);

  // Al abrir el cliente se trae lo último que haya escrito el equipo.
  useEffect(() => {
    recargarNotas();
  }, [clienteId, recargarNotas]);

  const cargarArchivadas = useCallback(() => {
    apiNotas
      .listar(true)
      .then((r) => setArchivadas(r.notas.filter((n) => n.clienteId === clienteId)))
      .catch(() => setArchivadas([]));
  }, [clienteId]);

  useEffect(() => {
    if (verArchivadas) cargarArchivadas();
  }, [verArchivadas, cargarArchivadas, notas.length]);

  const propias = ordenarNotas(notas.filter((n) => n.clienteId === clienteId));
  // Las alertas ya atendidas se guardan aparte para que no tapen lo pendiente.
  const guardada = (n: Nota) => n.alerta?.estado === "atendida" && !n.destacada;
  const activas = propias.filter((n) => !guardada(n));
  const atendidas = propias.filter(guardada);
  const tarjetaDe = (n: Nota) => <TarjetaNota key={n.id} nota={n} onCambio={verArchivadas ? cargarArchivadas : undefined} />;

  return (
    <section aria-label="Notas y alertas del cliente">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
          <StickyNote size={17} className="text-magenta-deep" /> Notas y alertas
        </h2>
        {!nueva && (
          <Boton className="px-3 py-1.5 text-xs" onClick={() => setNueva(true)}>
            <Plus size={13} /> Nueva nota
          </Boton>
        )}
      </div>
      <div className="mt-3 flex flex-col gap-3">
        {nueva && <FormularioNota clienteId={clienteId} onCerrar={() => setNueva(false)} />}
        {!notasListas ? (
          <Cargando />
        ) : propias.length === 0 && !nueva ? (
          <Vacio>Todavía no hay notas. Escribe lo que hay que tener presente de este cliente durante el año.</Vacio>
        ) : (
          activas.map(tarjetaDe)
        )}
        {atendidas.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => setVerAtendidas((v) => !v)}
              aria-expanded={verAtendidas}
              className="self-start text-xs text-ash underline underline-offset-4 hover:text-magenta-deep"
            >
              {verAtendidas ? "Ocultar atendidas" : `Ver atendidas (${atendidas.length})`}
            </button>
            {verAtendidas && atendidas.map(tarjetaDe)}
          </>
        )}
        <button
          type="button"
          onClick={() => setVerArchivadas((v) => !v)}
          aria-expanded={verArchivadas}
          className="self-start text-xs text-ash underline underline-offset-4 hover:text-magenta-deep"
        >
          {verArchivadas ? "Ocultar archivadas" : "Ver archivadas"}
        </button>
        {verArchivadas &&
          (!archivadas ? (
            <Cargando />
          ) : archivadas.length === 0 ? (
            <p className="text-xs text-ash">No hay notas archivadas.</p>
          ) : (
            archivadas.map((n) => <TarjetaNota key={n.id} nota={n} onCambio={cargarArchivadas} />)
          ))}
      </div>
    </section>
  );
}
