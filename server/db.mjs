// Postgres connection + schema migration. Plain JS — see chatHandler.mjs
// for why (runs unmodified on any Node host, no build step).
import pg from "pg";
import { MIGRACIONES_CONTABILIDAD } from "./contabilidad/esquema.mjs";

const { Pool } = pg;

let pool = null;

/** Para pruebas locales: usa otra base (misma interfaz query/connect). */
export function usarPool(otro) {
  pool = otro;
}

/** Ejecuta `fn` dentro de una transacción: todo se aplica o nada. */
export async function conTransaccion(fn) {
  const cliente = await getPool().connect();
  try {
    await cliente.query("BEGIN");
    const resultado = await fn(cliente);
    await cliente.query("COMMIT");
    return resultado;
  } catch (err) {
    await cliente.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    cliente.release();
  }
}

export function getPool() {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL no está configurada.");
    }
    pool = new Pool({
      connectionString,
      // Railway's internal Postgres doesn't need/support SSL; only require
      // it when connecting to an external host (e.g. local dev via the
      // public proxy URL, which does use SSL).
      ssl: connectionString.includes("railway.internal") ? false : { rejectUnauthorized: false },
    });
  }
  return pool;
}

// Cada sentencia se ejecuta por separado y se ignora si ya no aplica (por
// ejemplo, renombrar una columna que ya fue renombrada en un despliegue
// anterior) — así esta migración es segura de correr en cada arranque,
// tanto en una base de datos nueva como en una que ya tiene datos reales.
const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS employees (
    id SERIAL PRIMARY KEY,
    nombre TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    rol TEXT,
    iniciales TEXT NOT NULL,
    documento TEXT,
    telefono TEXT,
    foto_base64 TEXT,
    activo BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  // --- migración desde el esquema anterior (login con "usuario", roles
  // limitados a admin/contador/auxiliar, sin foto/documento/teléfono) ---
  `ALTER TABLE employees RENAME COLUMN usuario TO email`,
  `ALTER TABLE employees ADD COLUMN IF NOT EXISTS documento TEXT`,
  `ALTER TABLE employees ADD COLUMN IF NOT EXISTS telefono TEXT`,
  `ALTER TABLE employees ADD COLUMN IF NOT EXISTS foto_base64 TEXT`,
  `ALTER TABLE employees ALTER COLUMN rol DROP NOT NULL`,
  `ALTER TABLE employees ALTER COLUMN activo SET DEFAULT false`,
  `ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_rol_check`,
  `UPDATE employees SET rol = 'gerente' WHERE rol = 'admin'`,
  `ALTER TABLE employees ADD CONSTRAINT employees_rol_check CHECK (rol IN ('super_admin','gerente','lider_equipo','contador','auxiliar'))`,
  // Quién coordina a quién: un contador/auxiliar apunta al líder de equipo
  // que lo dirige. Un líder de equipo no tiene por qué tener uno.
  `ALTER TABLE employees ADD COLUMN IF NOT EXISTS coordinador_id INTEGER REFERENCES employees(id) ON DELETE SET NULL`,
  // Evidencia de que la persona aceptó la Política de Privacidad al
  // registrarse — se guarda solo el momento en que aceptó, nada más.
  `ALTER TABLE employees ADD COLUMN IF NOT EXISTS privacidad_aceptada_en TIMESTAMPTZ`,
  // --- resto de las tablas ---
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS attendance_records (
    id SERIAL PRIMARY KEY,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL CHECK (tipo IN ('entrada','salida')),
    registrado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    precision_metros DOUBLE PRECISION,
    distancia_oficina_metros DOUBLE PRECISION NOT NULL,
    dentro_de_rango BOOLEAN NOT NULL
  )`,
  // Una ubicación con precisión de más de 100 km (por ejemplo, la aproximada del
  // proveedor de internet) no dice si la persona estaba o no en la oficina.
  `ALTER TABLE attendance_records ADD COLUMN IF NOT EXISTS ubicacion_imprecisa BOOLEAN NOT NULL DEFAULT false`,
  `UPDATE attendance_records SET ubicacion_imprecisa = true, dentro_de_rango = true
   WHERE precision_metros > 100000 AND ubicacion_imprecisa = false`,
  `CREATE INDEX IF NOT EXISTS idx_attendance_employee_time
    ON attendance_records (employee_id, registrado_en DESC)`,
  `CREATE TABLE IF NOT EXISTS clientes (
    id SERIAL PRIMARY KEY,
    nombre TEXT NOT NULL,
    nit TEXT,
    tipo_persona TEXT CHECK (tipo_persona IN ('natural','juridica')),
    regimen TEXT,
    ciudad TEXT,
    contacto_nombre TEXT,
    contacto_telefono TEXT,
    contacto_correo TEXT,
    contacto_fecha_nacimiento DATE,
    cliente_desde DATE,
    responsable_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    honorarios_mensuales NUMERIC,
    estado_cartera TEXT NOT NULL DEFAULT 'al_dia' CHECK (estado_cartera IN ('al_dia','en_mora')),
    notas TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  // Quién digita la info del cliente (responsable_id, normalmente auxiliar)
  // y quién la revisa (revisor_id, normalmente contador) son dos personas
  // distintas en la operación real de la firma — no siempre coinciden.
  `ALTER TABLE clientes ADD COLUMN IF NOT EXISTS revisor_id INTEGER REFERENCES employees(id) ON DELETE SET NULL`,
  `CREATE TABLE IF NOT EXISTS obligaciones (
    id SERIAL PRIMARY KEY,
    cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL,
    obligacion TEXT NOT NULL,
    vencimiento DATE NOT NULL,
    estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','presentado','pagado')),
    actualizado_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    actualizado_en TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_obligaciones_cliente ON obligaciones (cliente_id, vencimiento)`,
  `CREATE INDEX IF NOT EXISTS idx_clientes_responsable ON clientes (responsable_id)`,
  // Soportes subidos al bucket de Railway. Si obligacion_id es NULL es un
  // documento general del cliente (RUT, cámara de comercio...); si tiene
  // valor, es el soporte de esa obligación puntual (lo que exige marcarla
  // como presentada/pagada).
  `CREATE TABLE IF NOT EXISTS documentos (
    id SERIAL PRIMARY KEY,
    cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    obligacion_id INTEGER REFERENCES obligaciones(id) ON DELETE CASCADE,
    nombre_archivo TEXT NOT NULL,
    storage_key TEXT NOT NULL,
    tipo_mime TEXT,
    tamano_bytes INTEGER,
    subido_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    subido_en TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_documentos_obligacion ON documentos (obligacion_id)`,
  `CREATE INDEX IF NOT EXISTS idx_documentos_cliente ON documentos (cliente_id)`,
  // Tareas que gerencia (o una líder de equipo, sobre su equipo) le asigna a
  // alguien para un cliente. No se borran: se "cancelan", para que quede el
  // rastro que gerencia necesita para auditar. Si la persona asignada se
  // elimina, la tarea queda sin asignar en vez de desaparecer.
  `CREATE TABLE IF NOT EXISTS tareas (
    id SERIAL PRIMARY KEY,
    cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    titulo TEXT NOT NULL,
    descripcion TEXT,
    asignado_a INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    creado_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    prioridad TEXT NOT NULL DEFAULT 'normal' CHECK (prioridad IN ('baja','normal','alta','urgente')),
    fecha_limite DATE,
    estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','en_progreso','completada','cancelada')),
    nota_cierre TEXT,
    completada_en TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tareas_asignado ON tareas (asignado_a, estado)`,
  `CREATE INDEX IF NOT EXISTS idx_tareas_cliente ON tareas (cliente_id)`,
  `CREATE TABLE IF NOT EXISTS tarea_eventos (
    id SERIAL PRIMARY KEY,
    tarea_id INTEGER NOT NULL REFERENCES tareas(id) ON DELETE CASCADE,
    employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    accion TEXT NOT NULL,
    detalle TEXT,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tarea_eventos_tarea ON tarea_eventos (tarea_id, creado_en)`,
  // Archivos adjuntos a una tarea (instrucciones y entregables).
  `ALTER TABLE documentos ADD COLUMN IF NOT EXISTS tarea_id INTEGER REFERENCES tareas(id) ON DELETE CASCADE`,
  `CREATE INDEX IF NOT EXISTS idx_documentos_tarea ON documentos (tarea_id)`,
  // Cuándo la persona asignada vio la tarea (vacío = todavía es nueva para ella).
  `ALTER TABLE tareas ADD COLUMN IF NOT EXISTS vista_en TIMESTAMPTZ`,
  // Recorrido de la tarea: la persona confirma que la recibió y cuándo empezó.
  `ALTER TABLE tareas ADD COLUMN IF NOT EXISTS recibida_en TIMESTAMPTZ`,
  `ALTER TABLE tareas ADD COLUMN IF NOT EXISTS iniciada_en TIMESTAMPTZ`,
  `ALTER TABLE tareas DROP CONSTRAINT IF EXISTS tareas_estado_check`,
  `ALTER TABLE tareas ADD CONSTRAINT tareas_estado_check CHECK (estado IN ('pendiente','recibida','en_progreso','completada','cancelada'))`,
  // Quién puede corregir datos de clientes lo decide el super admin, cuenta por cuenta.
  `ALTER TABLE employees ADD COLUMN IF NOT EXISTS edita_clientes BOOLEAN NOT NULL DEFAULT false`,
  // Rastro de las correcciones a los datos de un cliente.
  `CREATE TABLE IF NOT EXISTS cliente_cambios (
    id SERIAL PRIMARY KEY,
    cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    campo TEXT NOT NULL,
    antes TEXT,
    despues TEXT,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  ...MIGRACIONES_CONTABILIDAD,
  // Notas de cada cliente y sus alertas. No se borran: se archivan.
  `CREATE TABLE IF NOT EXISTS cliente_notas (
    id SERIAL PRIMARY KEY,
    cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    titulo TEXT NOT NULL,
    detalle TEXT,
    tema TEXT NOT NULL DEFAULT 'general',
    destacada BOOLEAN NOT NULL DEFAULT false,
    alerta_fecha DATE,
    alerta_base DATE,
    alerta_ciclo INTEGER NOT NULL DEFAULT 0,
    alerta_dias_antes INTEGER NOT NULL DEFAULT 0,
    alerta_repite TEXT NOT NULL DEFAULT 'no',
    avisar_a INTEGER[] NOT NULL DEFAULT '{}',
    alerta_atendida_en TIMESTAMPTZ,
    alerta_ultimo_envio TIMESTAMPTZ,
    archivada BOOLEAN NOT NULL DEFAULT false,
    creada_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    creada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizada_en TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_cliente_notas_cliente ON cliente_notas (cliente_id)`,
  `CREATE INDEX IF NOT EXISTS idx_cliente_notas_alerta ON cliente_notas (alerta_fecha) WHERE archivada = false`,
  `CREATE TABLE IF NOT EXISTS cliente_nota_eventos (
    id SERIAL PRIMARY KEY,
    nota_id INTEGER NOT NULL REFERENCES cliente_notas(id) ON DELETE CASCADE,
    employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    accion TEXT NOT NULL,
    detalle TEXT,
    fecha_alerta DATE,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_cliente_nota_eventos ON cliente_nota_eventos (nota_id, id)`,
  // Un resumen por persona y por día.
  `CREATE TABLE IF NOT EXISTS cliente_nota_envios (
    id SERIAL PRIMARY KEY,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    dia DATE NOT NULL,
    estado TEXT NOT NULL,
    intentos INTEGER NOT NULL DEFAULT 1,
    notas INTEGER NOT NULL DEFAULT 0,
    detalle TEXT,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (employee_id, dia)
  )`,
  // Un cliente no se borra: se retira, con motivo, y se puede reactivar.
  `ALTER TABLE clientes ADD COLUMN IF NOT EXISTS retirado_en TIMESTAMPTZ`,
  `ALTER TABLE clientes ADD COLUMN IF NOT EXISTS retirado_por INTEGER REFERENCES employees(id) ON DELETE SET NULL`,
  `ALTER TABLE clientes ADD COLUMN IF NOT EXISTS retiro_motivo TEXT`,
  // Una obligación que no aplica se anula; nunca se borra.
  `ALTER TABLE obligaciones ADD COLUMN IF NOT EXISTS anulada_en TIMESTAMPTZ`,
  `ALTER TABLE obligaciones ADD COLUMN IF NOT EXISTS anulada_por INTEGER REFERENCES employees(id) ON DELETE SET NULL`,
  `ALTER TABLE obligaciones ADD COLUMN IF NOT EXISTS anulada_motivo TEXT`,
  `CREATE TABLE IF NOT EXISTS obligacion_eventos (
    id SERIAL PRIMARY KEY,
    obligacion_id INTEGER NOT NULL REFERENCES obligaciones(id) ON DELETE CASCADE,
    employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    accion TEXT NOT NULL,
    detalle TEXT,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_obligacion_eventos ON obligacion_eventos (obligacion_id, id)`,
  // Archivo de documentos de cada cliente: clasificación, y archivar en vez de borrar.
  `ALTER TABLE documentos ADD COLUMN IF NOT EXISTS categoria TEXT`,
  `ALTER TABLE documentos ADD COLUMN IF NOT EXISTS anio INTEGER`,
  `ALTER TABLE documentos ADD COLUMN IF NOT EXISTS mes INTEGER`,
  `ALTER TABLE documentos ADD COLUMN IF NOT EXISTS descripcion TEXT`,
  `ALTER TABLE documentos ADD COLUMN IF NOT EXISTS huella TEXT`,
  `ALTER TABLE documentos ADD COLUMN IF NOT EXISTS archivado_en TIMESTAMPTZ`,
  `ALTER TABLE documentos ADD COLUMN IF NOT EXISTS archivado_por INTEGER REFERENCES employees(id) ON DELETE SET NULL`,
  `CREATE INDEX IF NOT EXISTS idx_documentos_huella ON documentos (cliente_id, huella)`,
  // Bitácora diaria del equipo (reemplaza el cronograma de trabajo en Excel).
  // Una fila es un bloque de trabajo; si fin_en es NULL, el reloj sigue corriendo.
  `CREATE TABLE IF NOT EXISTS bitacora (
    id SERIAL PRIMARY KEY,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    fecha DATE NOT NULL,
    inicio_en TIMESTAMPTZ NOT NULL,
    fin_en TIMESTAMPTZ,
    cliente_id INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
    categoria TEXT,
    tipo TEXT NOT NULL,
    tarea_id INTEGER REFERENCES tareas(id) ON DELETE SET NULL,
    descripcion TEXT NOT NULL DEFAULT '',
    resultado TEXT NOT NULL DEFAULT 'terminado' CHECK (resultado IN ('terminado','pendiente')),
    pendiente_detalle TEXT,
    pendiente_tarea_id INTEGER REFERENCES tareas(id) ON DELETE SET NULL,
    editada_en TIMESTAMPTZ,
    anulada_en TIMESTAMPTZ,
    anulada_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    anulada_motivo TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bitacora_persona_dia ON bitacora (employee_id, fecha)`,
  `CREATE INDEX IF NOT EXISTS idx_bitacora_fecha ON bitacora (fecha)`,
  `CREATE INDEX IF NOT EXISTS idx_bitacora_cliente ON bitacora (cliente_id, fecha)`,
  `CREATE TABLE IF NOT EXISTS bitacora_cambios (
    id SERIAL PRIMARY KEY,
    bitacora_id INTEGER NOT NULL REFERENCES bitacora(id) ON DELETE CASCADE,
    employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    accion TEXT NOT NULL,
    detalle TEXT,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bitacora_cambios ON bitacora_cambios (bitacora_id, id)`,
  // Chat interno del equipo. Una sesión abierta «como» otra persona (auditoría
  // del super admin) no puede leer sus conversaciones privadas.
  `ALTER TABLE sessions ADD COLUMN IF NOT EXISTS impersonada BOOLEAN NOT NULL DEFAULT false`,
  // Cada cambio de un mensaje (nuevo, editado, borrado, reacción) toma un número
  // creciente: así el navegador pide solo «lo que cambió después del N».
  `CREATE SEQUENCE IF NOT EXISTS chat_version_seq`,
  `CREATE TABLE IF NOT EXISTS chat_conversaciones (
    id SERIAL PRIMARY KEY,
    tipo TEXT NOT NULL CHECK (tipo IN ('general','grupo','directa')),
    nombre TEXT,
    clave_directa TEXT UNIQUE,
    creada_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ultima_actividad TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS chat_miembros (
    conversacion_id INTEGER NOT NULL REFERENCES chat_conversaciones(id) ON DELETE CASCADE,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    ultimo_leido INTEGER NOT NULL DEFAULT 0,
    silenciada BOOLEAN NOT NULL DEFAULT false,
    agregado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (conversacion_id, employee_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_chat_miembros_persona ON chat_miembros (employee_id)`,
  `CREATE TABLE IF NOT EXISTS chat_mensajes (
    id SERIAL PRIMARY KEY,
    conversacion_id INTEGER NOT NULL REFERENCES chat_conversaciones(id) ON DELETE CASCADE,
    autor_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    tipo TEXT NOT NULL DEFAULT 'texto' CHECK (tipo IN ('texto','archivo','tarea','cliente','sistema')),
    texto TEXT NOT NULL DEFAULT '',
    respuesta_a INTEGER REFERENCES chat_mensajes(id) ON DELETE SET NULL,
    menciones INTEGER[] NOT NULL DEFAULT '{}',
    archivo_key TEXT,
    archivo_nombre TEXT,
    archivo_mime TEXT,
    archivo_bytes INTEGER,
    tarea_id INTEGER REFERENCES tareas(id) ON DELETE SET NULL,
    cliente_id INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
    editado_en TIMESTAMPTZ,
    eliminado_en TIMESTAMPTZ,
    eliminado_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    version INTEGER NOT NULL DEFAULT nextval('chat_version_seq'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_chat_mensajes_conv ON chat_mensajes (conversacion_id, id)`,
  `CREATE INDEX IF NOT EXISTS idx_chat_mensajes_version ON chat_mensajes (conversacion_id, version)`,
  `CREATE TABLE IF NOT EXISTS chat_reacciones (
    mensaje_id INTEGER NOT NULL REFERENCES chat_mensajes(id) ON DELETE CASCADE,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    PRIMARY KEY (mensaje_id, employee_id, emoji)
  )`,
  // La conversación de todo el equipo existe siempre.
  `INSERT INTO chat_conversaciones (tipo, nombre)
   SELECT 'general', 'Equipo GCT' WHERE NOT EXISTS (SELECT 1 FROM chat_conversaciones WHERE tipo = 'general')`,
  // Mi libreta: pendientes personales de la gerente (listas con casillas). Solo su dueña las ve.
  `CREATE TABLE IF NOT EXISTS libreta_listas (
    id SERIAL PRIMARY KEY,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    titulo TEXT NOT NULL,
    fecha DATE NOT NULL,
    archivada BOOLEAN NOT NULL DEFAULT false,
    creada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizada_en TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_libreta_listas_duena ON libreta_listas (employee_id, fecha DESC)`,
  `CREATE TABLE IF NOT EXISTS libreta_items (
    id SERIAL PRIMARY KEY,
    lista_id INTEGER NOT NULL REFERENCES libreta_listas(id) ON DELETE CASCADE,
    parent_id INTEGER REFERENCES libreta_items(id) ON DELETE CASCADE,
    texto TEXT NOT NULL,
    hecho BOOLEAN NOT NULL DEFAULT false,
    hecho_en TIMESTAMPTZ,
    fecha_limite DATE,
    cliente_id INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
    tarea_id INTEGER REFERENCES tareas(id) ON DELETE SET NULL,
    orden INTEGER NOT NULL DEFAULT 0,
    creada_en TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_libreta_items_lista ON libreta_items (lista_id, orden)`,
  // Perfil reservado: solo la gerencia lo ve, lo supervisa y le asigna trabajo.
  // No aparece en listas del equipo, ni lo supervisa ninguna líder.
  `ALTER TABLE employees ADD COLUMN IF NOT EXISTS reservada BOOLEAN NOT NULL DEFAULT false`,
  // Eliana Valencia vuelve con perfil reservado. Mientras esté inactiva queda marcada
  // antes de activarla; ya activa, esta marca se puede quitar desde «Cuentas y accesos».
  `UPDATE employees SET reservada = true, coordinador_id = NULL
   WHERE activo = false AND reservada = false AND lower(nombre) LIKE 'eliana valencia%'`,
  // Una cuenta reservada no forma parte del chat general del equipo.
  `DELETE FROM chat_miembros WHERE employee_id IN (SELECT id FROM employees WHERE reservada = true)
   AND conversacion_id IN (SELECT id FROM chat_conversaciones WHERE tipo = 'general')`,
];

export async function migrate({ logger = console } = {}) {
  const db = getPool();
  for (const statement of MIGRATIONS) {
    try {
      await db.query(statement);
    } catch (err) {
      // Esperado cuando el paso ya no aplica (columna ya renombrada,
      // restricción que ya no existe, etc.) — se sigue con el resto.
      logger.log?.(`[db] Paso de migración omitido (${String(err.message).slice(0, 80)})`);
    }
  }
}
