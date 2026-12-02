import { Users } from "lucide-react";
import type { ApiPersonaChat } from "../../lib/chat";

const FONDOS = ["bg-magenta-deep", "bg-folio-green", "bg-[#1F6FB2]", "bg-folio-amber", "bg-[#7A4FB5]", "bg-folio-red", "bg-[#0F8B8D]", "bg-[#5B6B2F]"];

/** Foto o iniciales de una persona; con punto verde si está en línea. */
export function Avatar({ persona, tam = 40, enLinea }: { persona?: ApiPersonaChat | null; tam?: number; enLinea?: boolean }) {
  const estilo = { width: tam, height: tam, fontSize: Math.max(10, Math.round(tam * 0.36)) };
  return (
    <span className="relative inline-flex shrink-0" style={{ width: tam, height: tam }}>
      {persona?.fotoBase64 ? (
        <img src={persona.fotoBase64} alt="" className="rounded-full object-cover" style={estilo} />
      ) : (
        <span className={`flex items-center justify-center rounded-full font-semibold text-white ${FONDOS[(persona?.id ?? 0) % FONDOS.length]}`} style={estilo} aria-hidden>
          {persona?.iniciales ?? "?"}
        </span>
      )}
      {enLinea && <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-folio-green" title="En línea" />}
    </span>
  );
}

export function AvatarGrupo({ tam = 40, general = false }: { tam?: number; general?: boolean }) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full text-white ${general ? "bg-magenta" : "bg-ink-soft"}`}
      style={{ width: tam, height: tam }}
      aria-hidden
    >
      <Users size={Math.round(tam * 0.5)} />
    </span>
  );
}
