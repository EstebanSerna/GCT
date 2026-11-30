// Lista de clientes cuya contabilidad puede abrir esta cuenta.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { contabilidad, type Empresa, mensajeDe } from "../../lib/contabilidad";
import { formatoFechaCorta } from "../../lib/obligaciones";
import { Aviso, Cargando, Vacio, entrada, tarjeta } from "./ui";

export default function Empresas() {
  const [empresas, setEmpresas] = useState<Empresa[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState("");

  useEffect(() => {
    contabilidad
      .empresas()
      .then((r) => setEmpresas(r.empresas))
      .catch((e) => setError(mensajeDe(e)));
  }, []);

  const q = busqueda.trim().toLowerCase();
  const actividad = (e: Empresa) => e.porRevisar * 1000 + (e.cuentas > 0 ? 1 : 0);
  const visibles = (empresas ?? [])
    .filter((e) => !q || e.nombre.toLowerCase().includes(q) || e.nit.includes(q))
    .sort((a, b) => actividad(b) - actividad(a) || a.nombre.localeCompare(b.nombre));

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 sm:px-8 sm:py-10">
      <p className="font-mono text-[11px] uppercase tracking-wider text-ash">Contabilidad</p>
      <h1 className="mt-1 font-display text-3xl font-semibold text-ink">¿De qué cliente?</h1>
      <p className="mt-2 text-sm text-ash">Cada cliente lleva su propio plan de cuentas, terceros y comprobantes.</p>

      <Link
        to="/contabilidad/preliminar"
        className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-magenta/25 bg-magenta/5 px-4 py-3.5 hover:border-magenta/60"
      >
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-ink">Informe preliminar desde un token de la DIAN</span>
          <span className="block text-xs text-ash">Movimiento y balance de prueba de cualquier empresa, sin guardar nada.</span>
        </span>
        <span className="shrink-0 text-sm font-semibold text-magenta-deep">Subir archivo →</span>
      </Link>

      <div className="relative mt-6">
        <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ash-light" />
        <input
          type="search"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscar cliente o NIT..."
          aria-label="Buscar cliente o NIT"
          className={`${entrada} rounded-full pl-10`}
        />
      </div>

      <div className="mt-6 flex flex-col gap-2.5">
        {error && <Aviso>{error}</Aviso>}
        {!error && empresas === null && <Cargando />}
        {empresas !== null && visibles.length === 0 && (
          <Vacio>{empresas.length === 0 ? "No tienes clientes asignados como responsable o revisor." : "Ningún cliente coincide."}</Vacio>
        )}
        {visibles.map((e) => (
          <Link
            key={e.id}
            to={`/contabilidad/${e.id}`}
            className={`${tarjeta} flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3.5 transition-colors hover:border-magenta/40`}
          >
            <div className="min-w-0">
              <p className="truncate font-medium text-ink">{e.nombre}</p>
              <p className="text-xs text-ash">
                {e.nit && `NIT ${e.nit} · `}
                {e.cuentas === 0 ? "Sin plan de cuentas" : `${e.cuentas} cuentas`}
                {e.ultimaFecha && ` · registrado hasta ${formatoFechaCorta(e.ultimaFecha)}`}
              </p>
            </div>
            <div className="flex shrink-0 gap-2 font-mono text-[11px]">
              {e.porRevisar > 0 && <span className="rounded-full bg-folio-amber/15 px-2.5 py-0.5 text-folio-amber">{e.porRevisar} por revisar</span>}
              {e.borradores > 0 && <span className="rounded-full bg-ink/10 px-2.5 py-0.5 text-ink/70">{e.borradores} en borrador</span>}
              {e.contabilizados > 0 && <span className="rounded-full bg-folio-green/15 px-2.5 py-0.5 text-folio-green">{e.contabilizados} contabilizados</span>}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
