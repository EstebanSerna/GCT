// Quién es quién, en un solo lugar.

/** Gerencia (incluye la cuenta de administración de la plataforma). */
export const esGerencia = (e) => e.rol === "gerente" || e.rol === "super_admin";

/**
 * Perfil reservado (por ejemplo, quien lleva empresas con información delicada):
 * solo la gerencia lo ve, lo supervisa y le asigna trabajo. Ni el equipo ni las
 * líderes saben que está en la plataforma.
 */
export const puedeVerPerfil = (quien, e) => !e.reservada || esGerencia(quien) || quien.id === e.id;

/** Honorarios: gerencia y líderes de equipo. */
export const veHonorarios = (e) => esGerencia(e) || e.rol === "lider_equipo";

/**
 * La bitácora completa del equipo y la rentabilidad por cliente: SOLO gerencia.
 * La líder de equipo no ve la bitácora de nadie; da seguimiento con las tareas.
 */
export const veBitacoraDelEquipo = esGerencia;
