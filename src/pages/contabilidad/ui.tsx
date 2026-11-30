// Piezas visuales compartidas por las pantallas de contabilidad.
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Loader2 } from "lucide-react";

export const entrada =
  "w-full rounded-lg border border-ink/15 bg-white px-3 py-2 text-sm text-ink placeholder:text-ash-light focus:border-magenta/50 focus:outline-none disabled:bg-ink/5";
export const tarjeta = "rounded-xl border border-ink/10 bg-white/60";

const VARIANTES = {
  principal: "bg-magenta text-white hover:bg-magenta-deep",
  secundario: "border border-ink/15 bg-white/80 text-ink/80 hover:border-magenta/40 hover:text-magenta-deep",
  peligro: "border border-folio-red/40 bg-white/80 text-folio-red hover:bg-folio-red/10",
};

export function Boton({
  variante = "principal",
  ocupado = false,
  children,
  className = "",
  disabled,
  ...resto
}: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: keyof typeof VARIANTES; ocupado?: boolean }) {
  return (
    <button
      type="button"
      {...resto}
      disabled={disabled || ocupado}
      className={`inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTES[variante]} ${className}`}
    >
      {ocupado && <Loader2 size={14} className="animate-spin" />}
      {children}
    </button>
  );
}

export function Campo({ etiqueta, children, className = "" }: { etiqueta: string; children: ReactNode; className?: string }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1 ${className}`}>
      <span className="font-mono text-[10px] uppercase tracking-wider text-ash">{etiqueta}</span>
      {children}
    </label>
  );
}

export function Aviso({ tipo = "error", children }: { tipo?: "error" | "ok" | "nota"; children: ReactNode }) {
  const estilos = {
    error: "border-folio-red/30 bg-folio-red/5 text-folio-red",
    ok: "border-folio-green/30 bg-folio-green/5 text-folio-green",
    nota: "border-folio-amber/30 bg-folio-amber/5 text-ink/80",
  };
  return (
    <div role={tipo === "error" ? "alert" : "status"} className={`rounded-lg border px-4 py-3 text-sm ${estilos[tipo]}`}>
      {children}
    </div>
  );
}

export function Vacio({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-ash-light px-5 py-8 text-center text-sm text-ash">{children}</p>;
}

export function Cargando() {
  return (
    <p className="flex items-center justify-center gap-2 py-10 text-sm text-ash">
      <Loader2 size={15} className="animate-spin" /> Cargando…
    </p>
  );
}
