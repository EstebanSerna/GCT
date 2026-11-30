// Tablas del módulo contable. Cada cliente de la firma lleva su propia
// contabilidad (plan de cuentas, terceros, comprobantes). Se ejecutan con la
// misma regla que el resto de migraciones: seguras de correr en cada arranque.
export const MIGRACIONES_CONTABILIDAD = [
  // Historial de importaciones: permite deshacer una carga completa.
  `CREATE TABLE IF NOT EXISTS contab_importaciones (
    id SERIAL PRIMARY KEY,
    cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL CHECK (tipo IN ('cuentas','terceros','saldos','movimientos')),
    origen TEXT,
    archivo_nombre TEXT,
    resumen JSONB,
    estado TEXT NOT NULL DEFAULT 'aplicada' CHECK (estado IN ('aplicada','deshecha')),
    creada_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    creada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    deshecha_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    deshecha_en TIMESTAMPTZ
  )`,
  `CREATE INDEX IF NOT EXISTS idx_contab_importaciones_cliente ON contab_importaciones (cliente_id, creada_en DESC)`,
  `CREATE TABLE IF NOT EXISTS contab_cuentas (
    id SERIAL PRIMARY KEY,
    cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    codigo TEXT NOT NULL CHECK (codigo ~ '^[0-9]{1,20}$'),
    nombre TEXT NOT NULL,
    naturaleza TEXT NOT NULL CHECK (naturaleza IN ('debito','credito')),
    exige_tercero BOOLEAN NOT NULL DEFAULT false,
    activa BOOLEAN NOT NULL DEFAULT true,
    importacion_id INTEGER REFERENCES contab_importaciones(id) ON DELETE SET NULL,
    creada_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    creada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (cliente_id, codigo)
  )`,
  `CREATE TABLE IF NOT EXISTS contab_terceros (
    id SERIAL PRIMARY KEY,
    cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    tipo_documento TEXT NOT NULL DEFAULT 'NIT' CHECK (tipo_documento IN ('NIT','CC','CE','PAS','TI','OTRO')),
    documento TEXT NOT NULL,
    dv TEXT,
    nombre TEXT NOT NULL,
    direccion TEXT,
    ciudad TEXT,
    correo TEXT,
    telefono TEXT,
    importacion_id INTEGER REFERENCES contab_importaciones(id) ON DELETE SET NULL,
    creado_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (cliente_id, documento)
  )`,
  // Consecutivo por cliente y tipo de comprobante.
  `CREATE TABLE IF NOT EXISTS contab_consecutivos (
    cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL,
    ultimo INTEGER NOT NULL,
    PRIMARY KEY (cliente_id, tipo)
  )`,
  // Solo los "contabilizado" cuentan en los libros. Un comprobante
  // contabilizado no se edita ni se borra: se reversa con otro.
  `CREATE TABLE IF NOT EXISTS contab_comprobantes (
    id SERIAL PRIMARY KEY,
    cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL CHECK (tipo IN ('SI','NC','CC','CE','RC','FV','IM')),
    numero INTEGER,
    fecha DATE NOT NULL,
    descripcion TEXT NOT NULL,
    referencia TEXT,
    estado TEXT NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador','por_revisar','contabilizado')),
    reversa_de INTEGER REFERENCES contab_comprobantes(id),
    reversado_por INTEGER REFERENCES contab_comprobantes(id),
    importacion_id INTEGER REFERENCES contab_importaciones(id),
    creado_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    contabilizado_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    contabilizado_en TIMESTAMPTZ,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (cliente_id, tipo, numero)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_contab_comprobantes_cliente ON contab_comprobantes (cliente_id, estado, fecha)`,
  `CREATE INDEX IF NOT EXISTS idx_contab_comprobantes_importacion ON contab_comprobantes (importacion_id)`,
  `CREATE TABLE IF NOT EXISTS contab_movimientos (
    id SERIAL PRIMARY KEY,
    comprobante_id INTEGER NOT NULL REFERENCES contab_comprobantes(id) ON DELETE CASCADE,
    linea INTEGER NOT NULL,
    cuenta_id INTEGER NOT NULL REFERENCES contab_cuentas(id),
    tercero_id INTEGER REFERENCES contab_terceros(id),
    descripcion TEXT,
    documento_ref TEXT,
    centro_costo TEXT,
    debito NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (debito >= 0),
    credito NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (credito >= 0),
    CHECK (debito = 0 OR credito = 0)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_contab_movimientos_comprobante ON contab_movimientos (comprobante_id)`,
  `CREATE INDEX IF NOT EXISTS idx_contab_movimientos_cuenta ON contab_movimientos (cuenta_id)`,
  `CREATE INDEX IF NOT EXISTS idx_contab_movimientos_tercero ON contab_movimientos (tercero_id)`,
  // Rastro de quién hizo qué, para auditoría de gerencia.
  `CREATE TABLE IF NOT EXISTS contab_eventos (
    id SERIAL PRIMARY KEY,
    cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    comprobante_id INTEGER REFERENCES contab_comprobantes(id) ON DELETE SET NULL,
    employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    accion TEXT NOT NULL,
    detalle TEXT,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_contab_eventos_comprobante ON contab_eventos (comprobante_id, creado_en)`,
  // Cómo leer el archivo de cada software (columnas y opciones), reutilizable.
  `CREATE TABLE IF NOT EXISTS contab_plantillas (
    id SERIAL PRIMARY KEY,
    tipo TEXT NOT NULL,
    nombre TEXT NOT NULL,
    config JSONB NOT NULL,
    actualizada_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    actualizada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tipo, nombre)
  )`,
  // Soportes adjuntos a un comprobante (se guardan en el mismo bucket).
  `ALTER TABLE documentos ADD COLUMN IF NOT EXISTS comprobante_id INTEGER REFERENCES contab_comprobantes(id) ON DELETE CASCADE`,
  `CREATE INDEX IF NOT EXISTS idx_documentos_comprobante ON documentos (comprobante_id)`,
  // Clase y número de comprobante tal como los usa la firma (ej.: "00004
  // CAUSACIONES Y COMPRAS", documento 000003457) y base gravable por línea.
  `ALTER TABLE contab_comprobantes ADD COLUMN IF NOT EXISTS fuente_codigo TEXT`,
  `ALTER TABLE contab_comprobantes ADD COLUMN IF NOT EXISTS fuente_nombre TEXT`,
  `ALTER TABLE contab_comprobantes ADD COLUMN IF NOT EXISTS documento TEXT`,
  `ALTER TABLE contab_movimientos ADD COLUMN IF NOT EXISTS valor_base NUMERIC(18,2)`,
  // Documentos electrónicos reportados por la DIAN (se cargan desde su Excel).
  // Se identifican por CUFE/CUDE, así un reporte se puede volver a cargar.
  `CREATE TABLE IF NOT EXISTS contab_dian_documentos (
    id SERIAL PRIMARY KEY,
    cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    cufe TEXT NOT NULL,
    tipo TEXT NOT NULL,
    grupo TEXT NOT NULL,
    prefijo TEXT,
    folio TEXT,
    fecha DATE NOT NULL,
    tercero_documento TEXT NOT NULL,
    tercero_nombre TEXT NOT NULL,
    forma_pago TEXT,
    medio_pago TEXT,
    iva NUMERIC(18,2) NOT NULL DEFAULT 0,
    consumo NUMERIC(18,2) NOT NULL DEFAULT 0,
    otros NUMERIC(18,2) NOT NULL DEFAULT 0,
    total NUMERIC(18,2) NOT NULL DEFAULT 0,
    estado_dian TEXT,
    omitido BOOLEAN NOT NULL DEFAULT false,
    comprobante_id INTEGER REFERENCES contab_comprobantes(id) ON DELETE SET NULL,
    cargado_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    cargado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (cliente_id, cufe)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_contab_dian_cliente ON contab_dian_documentos (cliente_id, fecha)`,
  // Facturas subidas: los archivos van al almacenamiento privado; aquí sus
  // datos y el IVA por tarifa (en centavos). El CUFE va en minúsculas.
  `CREATE TABLE IF NOT EXISTS contab_facturas (
    id SERIAL PRIMARY KEY,
    cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    cufe TEXT NOT NULL,
    numero TEXT NOT NULL,
    fecha DATE,
    tipo TEXT NOT NULL,
    emisor TEXT NOT NULL,
    emisor_nombre TEXT NOT NULL,
    receptor TEXT NOT NULL,
    receptor_nombre TEXT NOT NULL,
    moneda TEXT NOT NULL DEFAULT 'COP',
    total NUMERIC(18,2) NOT NULL DEFAULT 0,
    desglose JSONB NOT NULL,
    xml_nombre TEXT NOT NULL,
    xml_key TEXT NOT NULL,
    pdf_nombre TEXT,
    pdf_key TEXT,
    tamano_bytes BIGINT NOT NULL DEFAULT 0,
    subida_por INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    subida_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (cliente_id, cufe)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_contab_facturas_cliente ON contab_facturas (cliente_id, fecha)`,
  // También se guardan facturas de las que solo se tiene el PDF.
  `ALTER TABLE contab_facturas ALTER COLUMN xml_key DROP NOT NULL`,
  `ALTER TABLE contab_facturas ALTER COLUMN xml_nombre DROP NOT NULL`,
  `ALTER TABLE contab_facturas ALTER COLUMN desglose DROP NOT NULL`,
  `ALTER TABLE contab_facturas ADD COLUMN IF NOT EXISTS pdf_huella TEXT`,
  // IVA por tarifa escrito o confirmado por una persona: quién y cuándo.
  `ALTER TABLE contab_facturas ADD COLUMN IF NOT EXISTS iva_manual_por INTEGER REFERENCES employees(id) ON DELETE SET NULL`,
  `ALTER TABLE contab_facturas ADD COLUMN IF NOT EXISTS iva_manual_en TIMESTAMPTZ`,
];
