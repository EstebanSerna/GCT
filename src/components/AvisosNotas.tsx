// Recordatorios de las notas: la franja de lo urgente y el resumen de lo que
// hay que tener presente al trabajar un cliente.
import { Link, useLocation } from "react-router-dom";
import { Bell, Pin } from "lucide-react";
import { useApp } from "../context/AppContext";
import { cuandoEs, ESTADO_ALERTA, ordenarNotas, porAtender } from "../lib/notas";

/** Franja superior para quien tiene alertas de hoy o vencidas a su nombre. */
export function FranjaAlertas() {
  const { usuarioActual, notas } = useApp();
  const { pathname } = useLocation();
  // En el chat se le deja todo el alto a la conversación.
  if (!usuarioActual || pathname === "/alertas" || pathname.startsWith("/chat")) return null;
  const mias = notas.filter(
    (n) =>
      porAtender(n) &&
      n.alerta?.estado !== "proxima" &&
      n.alerta?.avisarA.some((p) => p.id === String(usuarioActual.dbId))
  );
  if (!mias.length) return null;
  const vencidas = mias.filter((n) => n.alerta?.estado === "vencida").length;
  return (
    <Link
      to="/alertas"
      className={`flex flex-wrap items-center justify-center gap-x-2 gap-y-1 border-t border-white/20 px-4 py-2 text-center text-sm font-medium text-white ${
        vencidas ? "bg-folio-red" : "bg-magenta-deep"
      }`}
    >
      <Bell size={15} />
      Tienes {mias.length} alerta{mias.length === 1 ? "" : "s"} de clientes por atender
      {vencidas > 0 && ` · ${vencidas} vencida${vencidas === 1 ? "" : "s"}`}
      <span className="underline underline-offset-4">Verlas</span>
    </Link>
  );
}

/** Lo marcado "Tener presente" y las alertas activas de un cliente. */
export function TenerPresente({ clienteId }: { clienteId: string }) {
  const { notas } = useApp();
  const lista = ordenarNotas(notas.filter((n) => n.clienteId === clienteId && (n.destacada || porAtender(n))));
  if (!lista.length) return null;
  return (
    <div className="mt-4 rounded-xl border border-magenta/25 bg-magenta/5 p-4">
      <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-magenta-deep">
        <Pin size={12} /> Antes de presentar, ten presente
      </p>
      <ul className="mt-2 flex flex-col gap-1.5">
        {lista.map((n) => (
          <li key={n.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-ink">
            {porAtender(n) && n.alerta && (
              <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide ${ESTADO_ALERTA[n.alerta.estado].chip}`}>
                {n.alerta.estado === "proxima" ? cuandoEs(n.alerta.fecha) : ESTADO_ALERTA[n.alerta.estado].label}
              </span>
            )}
            <span className="min-w-0 break-words font-medium">{n.titulo}</span>
          </li>
        ))}
      </ul>
      <Link to={`/contabilidad/${clienteId}/notas`} className="mt-2.5 inline-block text-xs font-semibold text-magenta-deep underline underline-offset-4">
        Ver las notas del cliente
      </Link>
    </div>
  );
}
