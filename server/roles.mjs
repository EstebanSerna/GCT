// Quién es quién, en un solo lugar.

/** Gerencia (incluye la cuenta de administración de la plataforma). */
export const esGerencia = (e) => e.rol === "gerente" || e.rol === "super_admin";

/** Honorarios: gerencia y líderes de equipo. */
export const veHonorarios = (e) => esGerencia(e) || e.rol === "lider_equipo";
