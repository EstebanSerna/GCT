import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { Menu, X, Fingerprint, ShieldCheck, CalendarDays, Users, Eye, ListChecks, BookOpen, Bell, UserCog, NotebookPen, ClipboardList, Gauge, MessageCircle } from "lucide-react";
import { useApp } from "../context/AppContext";
import logo from "../assets/logo-mark.png";
import { RingMark } from "./Stamp";
import { AvisosTareas, FranjaTareas } from "./AvisosTareas";
import { misPendientes } from "../lib/tareas";
import { porAtender } from "../lib/notas";
import { FranjaAlertas } from "./AvisosNotas";
import { useChat } from "../lib/chat";

const ROL_LABEL: Record<string, string> = {
  super_admin: "Super admin",
  gerente: "Gerente de la firma",
  lider_equipo: "Líder de equipo",
  contador: "Contador/a",
  auxiliar: "Auxiliar contable",
};

export function Shell({ children }: { children: ReactNode }) {
  const { usuarioActual, cerrarSesion, impersonando, salirDeImpersonacion, tareas, notas } = useApp();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menuAbierto, setMenuAbierto] = useState(false);
  // El chat es privado: no funciona al entrar «como» otra persona.
  const chat = useChat(!impersonando);
  const enChat = pathname.startsWith("/chat");

  // Un aviso del sistema operativo lleva a la conversación.
  useEffect(() => {
    const abrir = (e: Event) => navigate(`/chat/${(e as CustomEvent<number>).detail}`);
    window.addEventListener("gct-abrir-chat", abrir);
    return () => window.removeEventListener("gct-abrir-chat", abrir);
  }, [navigate]);

  if (!usuarioActual) return <>{children}</>;

  const esSuperAdmin = usuarioActual.rol === "super_admin";
  const esGerenteOMas = esSuperAdmin || usuarioActual.rol === "gerente";
  const esLiderEquipo = usuarioActual.rol === "lider_equipo";

  const linkBase =
    "flex items-center gap-2.5 rounded-md px-3.5 py-2.5 text-sm font-medium transition-colors";
  const linkActive = "bg-magenta text-white";
  const linkIdle = "text-paper/70 hover:bg-ink-faint hover:text-paper";

  const porHacer = misPendientes(tareas, usuarioActual.dbId).length;
  const contador = porHacer > 0 && (
    <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1.5 text-[11px] font-bold text-magenta-deep">
      {porHacer}
      <span className="sr-only"> tareas por hacer</span>
    </span>
  );

  const alertas = notas.filter(porAtender).length;

  const marca = (
    <div className="flex items-center gap-2.5 px-1">
      <span className="relative flex h-11 w-11 shrink-0 items-center justify-center">
        <span className="absolute inset-0 rounded-full bg-magenta/25 blur-md" aria-hidden />
        <img
          src={logo}
          alt="Gerencia Contable & Tributaria"
          className="relative h-10 w-10 object-contain drop-shadow-[0_2px_8px_rgba(229,19,111,0.4)]"
        />
      </span>
      <div className="leading-tight">
        <p className="font-display text-sm font-semibold text-white">Gerencia</p>
        <p className="-mt-0.5 font-display text-[11px] text-paper/60">Contable &amp; Tributaria</p>
      </div>
    </div>
  );

  const navegacion = (
    <nav className="flex flex-col gap-1">
      {!esGerenteOMas && (
        <NavLink
          to="/asistencia"
          onClick={() => setMenuAbierto(false)}
          className={({ isActive }) => `${linkBase} ${isActive ? linkActive : linkIdle}`}
        >
          <Fingerprint size={14} /> Marcar asistencia
        </NavLink>
      )}
      {esGerenteOMas ? (
        <NavLink
          to="/admin"
          onClick={() => setMenuAbierto(false)}
          className={({ isActive }) => `${linkBase} ${isActive ? linkActive : linkIdle}`}
        >
          <RingMark /> Panel de gerencia
        </NavLink>
      ) : esLiderEquipo ? (
        <NavLink
          to="/equipo"
          onClick={() => setMenuAbierto(false)}
          className={({ isActive }) => `${linkBase} ${isActive ? linkActive : linkIdle}`}
        >
          <Users size={14} /> Panel de equipo
        </NavLink>
      ) : (
        <NavLink
          to="/contador"
          onClick={() => setMenuAbierto(false)}
          className={({ isActive }) => `${linkBase} ${isActive ? linkActive : linkIdle}`}
        >
          <RingMark /> Mis tareas
          {contador}
        </NavLink>
      )}
      {!impersonando && (
        <NavLink
          to="/chat"
          onClick={() => setMenuAbierto(false)}
          className={({ isActive }) => `${linkBase} ${isActive ? linkActive : linkIdle}`}
        >
          <MessageCircle size={14} /> Chat del equipo
          {chat.noLeidos > 0 && (
            <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1.5 text-[11px] font-bold text-magenta-deep">
              {chat.noLeidos > 99 ? "99+" : chat.noLeidos}
              <span className="sr-only"> mensajes sin leer</span>
            </span>
          )}
        </NavLink>
      )}
      {(esGerenteOMas || esLiderEquipo) && (
        <NavLink
          to="/tareas"
          onClick={() => setMenuAbierto(false)}
          className={({ isActive }) => `${linkBase} ${isActive ? linkActive : linkIdle}`}
        >
          <ListChecks size={14} /> {esGerenteOMas ? "Tareas del equipo" : "Asignar tareas"}
          {contador}
        </NavLink>
      )}
      {(esGerenteOMas || esLiderEquipo) && (
        <NavLink
          to="/seguimiento"
          onClick={() => setMenuAbierto(false)}
          className={({ isActive }) => `${linkBase} ${isActive ? linkActive : linkIdle}`}
        >
          <Gauge size={14} /> Seguimiento del equipo
        </NavLink>
      )}
      {!esGerenteOMas && (
        <NavLink
          to="/bitacora"
          onClick={() => setMenuAbierto(false)}
          className={({ isActive }) => `${linkBase} ${isActive ? linkActive : linkIdle}`}
        >
          <NotebookPen size={14} /> Mi bitácora
        </NavLink>
      )}
      {esGerenteOMas && (
        <NavLink
          to="/bitacora-equipo"
          onClick={() => setMenuAbierto(false)}
          className={({ isActive }) => `${linkBase} ${isActive ? linkActive : linkIdle}`}
        >
          <ClipboardList size={14} /> Bitácora del equipo
        </NavLink>
      )}
      {(esGerenteOMas || esLiderEquipo) && (
        <NavLink
          to="/asignaciones"
          onClick={() => setMenuAbierto(false)}
          className={({ isActive }) => `${linkBase} ${isActive ? linkActive : linkIdle}`}
        >
          <UserCog size={14} /> Asignar clientes
        </NavLink>
      )}
      {esSuperAdmin && (
        <NavLink
          to="/empleados"
          onClick={() => setMenuAbierto(false)}
          className={({ isActive }) => `${linkBase} ${isActive ? linkActive : linkIdle}`}
        >
          <ShieldCheck size={14} /> Cuentas y accesos
        </NavLink>
      )}
      <NavLink
        to="/clientes"
        onClick={() => setMenuAbierto(false)}
        className={({ isActive }) => `${linkBase} ${isActive ? linkActive : linkIdle}`}
      >
        <RingMark /> Clientes
      </NavLink>
      <NavLink
        to="/contabilidad"
        onClick={() => setMenuAbierto(false)}
        className={({ isActive }) => `${linkBase} ${isActive ? linkActive : linkIdle}`}
      >
        <BookOpen size={14} /> Contabilidad
      </NavLink>
      <NavLink
        to="/calendario"
        onClick={() => setMenuAbierto(false)}
        className={({ isActive }) => `${linkBase} ${isActive ? linkActive : linkIdle}`}
      >
        <CalendarDays size={14} /> Calendario
      </NavLink>
      <NavLink
        to="/alertas"
        onClick={() => setMenuAbierto(false)}
        className={({ isActive }) => `${linkBase} ${isActive ? linkActive : linkIdle}`}
      >
        <Bell size={14} /> Notas y alertas
        {alertas > 0 && (
          <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1.5 text-[11px] font-bold text-magenta-deep">
            {alertas}
            <span className="sr-only"> alertas por atender</span>
          </span>
        )}
      </NavLink>
    </nav>
  );

  const perfil = (
    <div className="mt-auto border-t border-paper/10 pt-4">
      <div className="mb-3 flex items-center gap-2.5 px-1">
        {usuarioActual.fotoBase64 ? (
          <img
            src={usuarioActual.fotoBase64}
            alt={usuarioActual.nombre}
            className="h-8 w-8 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-magenta text-[11px] font-semibold text-white">
            {usuarioActual.iniciales}
          </span>
        )}
        <div className="min-w-0 leading-tight">
          <p className="truncate text-sm text-white">{usuarioActual.nombre}</p>
          <p className="text-[11px] text-paper/50">{ROL_LABEL[usuarioActual.rol] ?? usuarioActual.rol}</p>
        </div>
      </div>
      <button
        onClick={() => {
          cerrarSesion();
          navigate("/portal");
        }}
        className="w-full rounded-md px-3 py-2 text-left text-xs text-paper/50 transition-colors hover:bg-ink-faint hover:text-paper"
      >
        Cerrar sesión
      </button>
    </div>
  );

  return (
    <div className={`flex flex-col md:flex-row ${enChat ? "h-dvh overflow-hidden" : "min-h-screen"} ${impersonando ? "pt-9" : ""}`}>
      {impersonando && (
        <div className="fixed inset-x-0 top-0 z-[60] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-magenta px-4 py-2 text-center text-xs font-medium text-white shadow-md">
          <span className="flex items-center gap-1.5">
            <Eye size={13} /> Viendo el sistema como <strong>{usuarioActual.nombre}</strong> ({ROL_LABEL[usuarioActual.rol] ?? usuarioActual.rol})
          </span>
          <button
            onClick={async () => {
              await salirDeImpersonacion();
              navigate("/admin");
            }}
            className="rounded-full bg-white/20 px-3 py-0.5 font-semibold transition-colors hover:bg-white/30"
          >
            Volver a mi cuenta
          </button>
        </div>
      )}
      {/* Barra superior — solo en móvil/tablet angosta */}
      <header className="flex shrink-0 items-center justify-between border-b border-paper/10 bg-ink px-4 py-3 text-paper md:hidden">
        {marca}
        <button
          onClick={() => setMenuAbierto((v) => !v)}
          className="shrink-0 rounded-md p-2 text-paper/80 hover:bg-ink-faint"
          aria-label={menuAbierto ? "Cerrar menú" : "Abrir menú"}
        >
          {menuAbierto ? <X size={22} /> : <Menu size={22} />}
        </button>
      </header>

      {/* Fondo oscuro al abrir el menú móvil */}
      {menuAbierto && (
        <div
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          onClick={() => setMenuAbierto(false)}
          aria-hidden
        />
      )}

      {/* Sidebar: cajón deslizante en móvil, fijo en desktop */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] shrink-0 flex-col bg-ink px-4 py-6 text-paper transition-transform duration-200 ease-out md:static md:z-auto md:w-60 md:max-w-none md:translate-x-0 ${
          menuAbierto ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="mb-8 hidden md:block">{marca}</div>
        {navegacion}
        {perfil}
      </aside>

      <main className={`min-w-0 flex-1 bg-paper ${enChat ? "flex min-h-0 flex-col overflow-hidden" : "overflow-y-auto"}`}>
        <FranjaTareas />
        <FranjaAlertas />
        {enChat ? <div className="min-h-0 flex-1">{children}</div> : children}
        {/* Espacio para que el botón flotante no tape lo último de la página. */}
        {porHacer > 0 && !enChat && <div className="h-20" aria-hidden />}
      </main>
      {/* La clave reinicia los avisos al cambiar de cuenta. */}
      <AvisosTareas key={usuarioActual.id} chatSinLeer={chat.noLeidos} />
    </div>
  );
}
