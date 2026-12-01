// Contabilidad de un cliente: pestañas y los catálogos que comparten.
import { useCallback, useEffect, useState } from "react";
import { Link, NavLink, useParams } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { useApp } from "../../context/AppContext";
import { contabilidad, type Cuenta, type Empresa as DatosEmpresa, type Tercero, mensajeDe } from "../../lib/contabilidad";
import Comprobantes from "./Comprobantes";
import Dian from "./Dian";
import Facturas from "./Facturas";
import Cuentas from "./Cuentas";
import Terceros from "./Terceros";
import Libros from "./Libros";
import Importar from "./Importar";
import { TenerPresente } from "../../components/AvisosNotas";
import { NotasCliente } from "../../components/NotasCliente";
import { DocumentosCliente } from "../../components/DocumentosCliente";
import { Aviso, Cargando } from "./ui";

const SECCIONES = [
  { id: "dian", titulo: "Token DIAN" },
  { id: "notas", titulo: "Notas" },
  { id: "documentos", titulo: "Documentos" },
  { id: "facturas", titulo: "Facturas" },
  { id: "comprobantes", titulo: "Comprobantes" },
  { id: "libros", titulo: "Libros" },
  { id: "cuentas", titulo: "Plan de cuentas" },
  { id: "terceros", titulo: "Terceros" },
  { id: "importar", titulo: "Importar" },
];

export interface DatosContables {
  empresaId: string;
  cuentas: Cuenta[];
  terceros: Tercero[];
  puedeAprobar: boolean;
  setCuentas: (cuentas: Cuenta[]) => void;
  recargar: () => Promise<void>;
}

export default function Empresa() {
  // Al elegir un cliente, lo primero es subir su token.
  const { clienteId = "", seccion = "dian" } = useParams();
  // La clave reinicia toda la pantalla al cambiar de cliente.
  return <Contenido key={clienteId} clienteId={clienteId} seccion={seccion} />;
}

function Contenido({ clienteId, seccion }: { clienteId: string; seccion: string }) {
  const { usuarioActual } = useApp();
  const [empresa, setEmpresa] = useState<DatosEmpresa | null>(null);
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [terceros, setTerceros] = useState<Tercero[]>([]);
  const [listo, setListo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recargar = useCallback(async () => {
    const [c, t] = await Promise.all([contabilidad.cuentas(clienteId), contabilidad.terceros(clienteId)]);
    setCuentas(c.cuentas);
    setTerceros(t.terceros);
  }, [clienteId]);

  useEffect(() => {
    Promise.all([contabilidad.empresas(), recargar()])
      .then(([r]) => {
        const encontrada = r.empresas.find((e) => e.id === clienteId);
        if (!encontrada) throw new Error("No tienes acceso a este cliente.");
        setEmpresa(encontrada);
        setListo(true);
      })
      .catch((e) => setError(mensajeDe(e)));
  }, [clienteId, recargar]);

  const datos: DatosContables = {
    empresaId: clienteId,
    cuentas,
    terceros,
    puedeAprobar: usuarioActual?.rol !== "auxiliar",
    setCuentas,
    recargar,
  };

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-10">
      <Link to="/contabilidad" className="mb-4 inline-flex items-center gap-1 font-mono text-xs uppercase tracking-wide text-ash hover:text-magenta-deep">
        <ChevronLeft size={14} /> Cambiar de cliente
      </Link>
      {error ? (
        <Aviso>{error}</Aviso>
      ) : !listo || !empresa ? (
        <Cargando />
      ) : (
        <>
          <h1 className="font-display text-2xl font-semibold text-ink sm:text-3xl">{empresa.nombre}</h1>
          {empresa.nit && <p className="mt-1 text-sm text-ash">NIT {empresa.nit}</p>}
          {seccion !== "notas" && <TenerPresente clienteId={clienteId} />}
          <nav className="mt-5 flex gap-1 overflow-x-auto border-b border-ink/10" aria-label="Secciones de contabilidad">
            {SECCIONES.map((s) => (
              <NavLink
                key={s.id}
                to={`/contabilidad/${clienteId}/${s.id}`}
                className={`shrink-0 border-b-2 px-3 py-2 text-sm font-medium ${
                  seccion === s.id ? "border-magenta text-magenta-deep" : "border-transparent text-ash hover:text-ink"
                }`}
              >
                {s.titulo}
              </NavLink>
            ))}
          </nav>
          <div className="mt-6">
            {seccion === "notas" ? (
              <NotasCliente clienteId={clienteId} />
            ) : seccion === "documentos" ? (
              <DocumentosCliente clienteId={clienteId} />
            ) : seccion === "libros" ? (
              <Libros {...datos} nombreEmpresa={empresa.nombre} nitEmpresa={empresa.nit} />
            ) : seccion === "cuentas" ? (
              <Cuentas {...datos} />
            ) : seccion === "terceros" ? (
              <Terceros {...datos} />
            ) : seccion === "importar" ? (
              <Importar {...datos} />
            ) : seccion === "facturas" ? (
              <Facturas {...datos} nombreEmpresa={empresa.nombre} nitEmpresa={empresa.nit} />
            ) : seccion === "comprobantes" ? (
              <Comprobantes {...datos} />
            ) : (
              <Dian {...datos} nombreEmpresa={empresa.nombre} nitEmpresa={empresa.nit} />
            )}
          </div>
        </>
      )}
    </div>
  );
}
