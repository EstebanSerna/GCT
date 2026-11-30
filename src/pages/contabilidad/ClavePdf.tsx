// Clave para leer los PDF protegidos. Solo vive en la pantalla: no se envía ni
// se guarda.
import { entrada } from "./ui";

export function ClavePdf({ clave, onClave }: { clave: string; onClave: (clave: string) => void }) {
  return (
    <label className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ash">
      <span className="font-semibold text-ink">Clave de los PDF (si la tienen)</span>
      <input
        type="password"
        // Para que el navegador no rellene aquí la contraseña de ingreso.
        autoComplete="new-password"
        value={clave}
        onChange={(e) => onClave(e.target.value)}
        className={`${entrada} max-w-[200px] py-1.5 text-xs`}
      />
      <span>Escríbela antes de subirlos. No se guarda.</span>
    </label>
  );
}
