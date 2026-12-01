// Ficha de un cliente: crearlo (gerencia) o corregirlo. Nombre, NIT, régimen y
// ciudad los cambian las cuentas autorizadas; el resto, gerencia.
import { useEffect, useState, type FormEvent } from "react";
import { useApp } from "../context/AppContext";
import type { Cliente } from "../data/seed";
import { api, type ApiEmpleado, type CamposFicha } from "../lib/api";
import { formatoNombre } from "../lib/texto";
import { Aviso, Boton, Campo, entrada, tarjeta } from "../pages/contabilidad/ui";

type Campos = Required<CamposFicha>;

const REGIMENES = ["Responsable de IVA", "Régimen ordinario", "Régimen simple", "Gran contribuyente", "No responsable de IVA"];

function valoresDe(c?: Cliente): Campos {
  return {
    nombre: c?.nombre ?? "",
    nit: c?.nit ?? "",
    regimen: c?.regimen ?? "",
    ciudad: c?.ciudad ?? "",
    tipoPersona: c?.tipoPersona ?? "juridica",
    contactoNombre: c?.contacto.nombre ?? "",
    contactoTelefono: c?.contacto.telefono ?? "",
    contactoCorreo: c?.contacto.correo ?? "",
    contactoFechaNacimiento: c?.contacto.fechaNacimiento ?? "",
    clienteDesde: c?.clienteDesde ?? "",
    honorarios: c?.honorariosMensuales ? String(c.honorariosMensuales) : "",
    estadoCartera: c?.estadoCartera ?? "al_dia",
    responsableId: c?.responsableId ?? "",
    revisorId: c?.revisorId ?? "",
  };
}

export function FichaCliente({ cliente, onCerrar, onCreado }: { cliente?: Cliente; onCerrar: () => void; onCreado?: (id: string) => void }) {
  const { usuarioActual, editarDatosCliente, recargarClientes } = useApp();
  const gerencia = usuarioActual?.rol === "gerente" || usuarioActual?.rol === "super_admin";
  const nueva = !cliente;
  const basicos = nueva || usuarioActual?.editaClientes === true;
  const [inicial] = useState(() => valoresDe(cliente));
  const [datos, setDatos] = useState(inicial);
  const [equipo, setEquipo] = useState<ApiEmpleado[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!gerencia) return;
    api
      .equipo()
      .then((r) => setEquipo(r.employees))
      .catch(() => setError("No se pudo cargar el equipo para asignar responsables."));
  }, [gerencia]);

  const poner = (campo: keyof Campos, valor: string) => setDatos((d) => ({ ...d, [campo]: valor }));

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    // Al corregir solo se envía lo que cambió: los nombres se muestran con otro formato al guardado.
    const cambios = Object.fromEntries(
      (Object.keys(datos) as (keyof Campos)[]).filter((k) => (nueva ? datos[k] !== "" : datos[k] !== inicial[k])).map((k) => [k, datos[k]])
    ) as CamposFicha;
    if (!nueva && !Object.keys(cambios).length) return onCerrar();
    setGuardando(true);
    if (nueva) {
      try {
        const { cliente: creado } = await api.crearCliente(cambios);
        await recargarClientes();
        onCreado?.(creado.id);
      } catch (x) {
        setError(x instanceof Error ? x.message : "No se pudo crear el cliente.");
        setGuardando(false);
      }
      return;
    }
    const r = await editarDatosCliente(cliente.id, cambios);
    setGuardando(false);
    if (r.ok) onCerrar();
    else setError(r.error ?? "No se pudieron guardar los datos.");
  }

  const texto = (campo: keyof Campos, etiqueta: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Campo etiqueta={etiqueta}>
      <input className={entrada} value={datos[campo]} onChange={(e) => poner(campo, e.target.value)} {...extra} />
    </Campo>
  );
  const persona = (campo: "responsableId" | "revisorId", etiqueta: string) => (
    <Campo etiqueta={etiqueta}>
      <select className={entrada} value={datos[campo]} onChange={(e) => poner(campo, e.target.value)}>
        <option value="">Sin asignar</option>
        {/* Quien ya estaba asignado se conserva aunque hoy no aparezca en el equipo. */}
        {datos[campo] && !equipo.some((p) => String(p.id) === datos[campo]) && (
          <option value={datos[campo]}>{(campo === "responsableId" ? cliente?.responsableNombre : cliente?.revisorNombre) ?? "Cargando…"}</option>
        )}
        {equipo.map((p) => (
          <option key={p.id} value={String(p.id)}>
            {formatoNombre(p.nombre)}
          </option>
        ))}
      </select>
    </Campo>
  );

  return (
    <form onSubmit={guardar} className={`${tarjeta} mt-5 flex flex-col gap-4 border-magenta/25 p-4`}>
      <p className="font-display text-base font-semibold text-ink">{nueva ? "Nuevo cliente" : "Ficha del cliente"}</p>
      <fieldset disabled={!basicos} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {texto("nombre", "Nombre o razón social", { required: nueva, maxLength: 200 })}
        {texto("nit", "NIT o documento", { required: nueva, placeholder: "Ej.: 900123456-8", maxLength: 20 })}
        {texto("regimen", "Régimen", { list: "regimenes", maxLength: 120 })}
        {texto("ciudad", "Ciudad", { maxLength: 80 })}
        <datalist id="regimenes">
          {REGIMENES.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
      </fieldset>
      {!basicos && <p className="text-xs text-ash">Nombre, NIT, régimen y ciudad los cambian las cuentas autorizadas.</p>}

      {gerencia && (
        <>
          <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo etiqueta="Tipo de persona">
              <select className={entrada} value={datos.tipoPersona} onChange={(e) => poner("tipoPersona", e.target.value)}>
                <option value="juridica">Jurídica</option>
                <option value="natural">Natural</option>
              </select>
            </Campo>
            {texto("clienteDesde", "Cliente desde", { type: "date" })}
            {persona("responsableId", "Responsable (digita)")}
            {persona("revisorId", "Revisa")}
            {texto("honorarios", "Honorarios mensuales (COP)", { type: "number", min: 0, step: 1, inputMode: "numeric" })}
            <Campo etiqueta="Cartera">
              <select className={entrada} value={datos.estadoCartera} onChange={(e) => poner("estadoCartera", e.target.value)}>
                <option value="al_dia">Al día</option>
                <option value="en_mora">En mora</option>
              </select>
            </Campo>
          </fieldset>
          <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <legend className="mb-2 font-mono text-[10px] uppercase tracking-wider text-ash">Persona de contacto</legend>
            {texto("contactoNombre", "Nombre", { maxLength: 160 })}
            {texto("contactoTelefono", "Teléfono", { type: "tel", maxLength: 60 })}
            {texto("contactoCorreo", "Correo", { type: "email", maxLength: 160 })}
            {texto("contactoFechaNacimiento", "Cumpleaños", { type: "date" })}
          </fieldset>
        </>
      )}
      {error && <Aviso>{error}</Aviso>}
      <div className="flex justify-end gap-2">
        <Boton variante="secundario" onClick={onCerrar}>
          Cancelar
        </Boton>
        <Boton type="submit" ocupado={guardando}>
          {nueva ? "Crear cliente" : "Guardar ficha"}
        </Boton>
      </div>
    </form>
  );
}
