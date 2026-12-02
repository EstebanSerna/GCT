import { useEffect, useRef, useState } from "react";
import { CATEGORIAS_EMOJI, emojisRecientes, recordarEmoji } from "../../lib/emojis";

/** Panel de emojis por categorías, con los usados hace poco al principio. */
export function SelectorEmoji({ alElegir, alCerrar }: { alElegir: (emoji: string) => void; alCerrar: () => void }) {
  const recientes = emojisRecientes();
  const [categoria, setCategoria] = useState(recientes.length ? "recientes" : CATEGORIAS_EMOJI[0].id);
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fuera = (e: MouseEvent) => {
      if (caja.current && !caja.current.contains(e.target as Node)) alCerrar();
    };
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && alCerrar();
    // Un instante después, para que el clic que lo abrió no lo cierre.
    const t = window.setTimeout(() => document.addEventListener("mousedown", fuera), 0);
    document.addEventListener("keydown", tecla);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", tecla);
    };
  }, [alCerrar]);

  const lista = categoria === "recientes" ? recientes : (CATEGORIAS_EMOJI.find((c) => c.id === categoria)?.emojis ?? []);
  const pestanas = [...(recientes.length ? [{ id: "recientes", icono: "🕘", nombre: "Recientes" }] : []), ...CATEGORIAS_EMOJI];

  return (
    <div ref={caja} className="w-[19.5rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-2xl" role="dialog" aria-label="Emojis">
      <div className="flex border-b border-ink/10 bg-paper/60">
        {pestanas.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCategoria(c.id)}
            title={c.nombre}
            aria-label={c.nombre}
            className={`flex-1 py-2 text-lg transition-colors ${categoria === c.id ? "border-b-2 border-magenta bg-white" : "opacity-60 hover:opacity-100"}`}
          >
            {c.icono}
          </button>
        ))}
      </div>
      <div className="grid h-56 grid-cols-8 content-start gap-0.5 overflow-y-auto p-2">
        {lista.map((e) => (
          <button
            key={e}
            type="button"
            onClick={() => {
              recordarEmoji(e);
              alElegir(e);
            }}
            className="flex h-8 w-8 items-center justify-center rounded-md text-xl hover:bg-paper"
          >
            {e}
          </button>
        ))}
      </div>
    </div>
  );
}
