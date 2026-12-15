import { Sparkles } from "lucide-react";

/** La frase del día en los paneles: la estrella va en su propio círculo, alineada con el texto. */
export function MensajeDelDia({ mensaje }: { mensaje: string }) {
  return (
    <figure className="relative flex items-center gap-4 overflow-hidden rounded-2xl border border-magenta/15 bg-gradient-to-r from-magenta/[0.08] via-magenta/[0.03] to-white/40 px-5 py-4 sm:gap-5 sm:px-6 sm:py-5">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-4 top-2 select-none font-display text-[84px] leading-[0.75] text-magenta/[0.10]"
      >
        “
      </span>
      <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-magenta/20">
        <Sparkles size={18} className="text-magenta" />
      </span>
      <div className="relative min-w-0">
        <figcaption className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-magenta-deep/80">Mensaje del día</figcaption>
        <blockquote className="mt-1 font-display text-[15.5px] italic leading-relaxed text-ink sm:text-base">{mensaje}</blockquote>
      </div>
    </figure>
  );
}
