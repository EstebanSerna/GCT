const PETALOS = [0, 45, 90, 135, 180, 225, 270, 315];

/** Flor amarilla que se abre y se cierra despacio (para el panel de gerencia). */
function FlorAmarilla() {
  return (
    <svg viewBox="0 0 24 24" width="27" height="27" className="flor">
      <g transform="translate(12 12)">
        {PETALOS.map((grados, i) => (
          <g key={grados} transform={`rotate(${grados})`}>
            <ellipse
              className="flor-petalo"
              style={{ animationDelay: `${i * 70}ms` }}
              cx="0"
              cy="-5.6"
              rx="2.5"
              ry="4.6"
              fill="#FACC15"
              stroke="#EAB308"
              strokeWidth="0.6"
            />
          </g>
        ))}
        <circle className="flor-centro" r="2.6" fill="#B45309" />
        <circle r="1.1" cx="-0.7" cy="-0.7" fill="#F59E0B" opacity="0.8" />
      </g>
    </svg>
  );
}

/**
 * La frase del día en los paneles. El equipo la ve limpia, sin ícono; la
 * gerencia la ve con una flor amarilla en su círculo, alineada con el texto.
 */
export function MensajeDelDia({ mensaje, flor = false }: { mensaje: string; flor?: boolean }) {
  return (
    <figure className="relative flex items-center gap-4 overflow-hidden rounded-2xl border border-magenta/15 bg-gradient-to-r from-magenta/[0.08] via-magenta/[0.03] to-white/40 px-5 py-4 sm:gap-5 sm:px-6 sm:py-5">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-4 top-2 select-none font-display text-[84px] leading-[0.75] text-magenta/[0.10]"
      >
        “
      </span>
      {flor && (
        <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-yellow-400/40">
          <FlorAmarilla />
        </span>
      )}
      <div className="relative min-w-0">
        <figcaption className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-magenta-deep/80">Mensaje del día</figcaption>
        <blockquote className="mt-1 font-display text-[15.5px] italic leading-relaxed text-ink sm:text-base">{mensaje}</blockquote>
      </div>
    </figure>
  );
}
