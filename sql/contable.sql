CREATE TABLE IF NOT EXISTS contable_libros (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL UNIQUE,
  grupo_id uuid NOT NULL REFERENCES grupos(id) ON DELETE RESTRICT,
  inicio date NOT NULL,
  moneda text NOT NULL CHECK (moneda IN ('USD', 'BS'))
);
CREATE TABLE IF NOT EXISTS contable_cierres (
  libro_id uuid NOT NULL REFERENCES contable_libros(id),
  desde date NOT NULL,
  hasta date NOT NULL CHECK (hasta >= desde),
  version integer NOT NULL CHECK (version > 0),
  datos jsonb NOT NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (libro_id, desde, version)
);
CREATE TABLE IF NOT EXISTS contable_movimientos (
  libro_id uuid NOT NULL REFERENCES contable_libros(id),
  id uuid NOT NULL,
  semana date NOT NULL,
  cliente text NOT NULL,
  fecha date NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('cobro', 'pago', 'inicial', 'compensacion', 'reversion')),
  centavos bigint NOT NULL CHECK (centavos <> 0),
  metodo text NOT NULL DEFAULT '',
  referencia text NOT NULL DEFAULT '',
  contraparte uuid,
  creado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (libro_id, id),
  UNIQUE (libro_id, contraparte)
);
ALTER TABLE contable_libros ENABLE ROW LEVEL SECURITY;
ALTER TABLE contable_cierres ENABLE ROW LEVEL SECURITY;
ALTER TABLE contable_movimientos ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS contable_accesos (
  libro_id uuid NOT NULL REFERENCES contable_libros(id),
  empleado_id uuid NOT NULL REFERENCES empleados(id) ON DELETE CASCADE,
  PRIMARY KEY (libro_id, empleado_id)
);
ALTER TABLE contable_accesos ENABLE ROW LEVEL SECURITY;
ALTER TABLE contable_cierres ADD COLUMN IF NOT EXISTS actor text NOT NULL DEFAULT 'Súper-admin';
ALTER TABLE contable_movimientos ADD COLUMN IF NOT EXISTS actor text NOT NULL DEFAULT 'Súper-admin';
ALTER TABLE contable_movimientos ADD COLUMN IF NOT EXISTS lote uuid;
ALTER TABLE contable_libros ADD COLUMN IF NOT EXISTS usuario text;
ALTER TABLE contable_libros ADD COLUMN IF NOT EXISTS clave_hash text;
ALTER TABLE contable_libros ADD COLUMN IF NOT EXISTS acceso_version integer NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS contable_usuario_unico ON contable_libros(usuario);
ALTER TABLE contable_libros ALTER COLUMN grupo_id DROP NOT NULL;
ALTER TABLE contable_libros ALTER COLUMN inicio DROP NOT NULL;
ALTER TABLE contable_libros ALTER COLUMN moneda DROP NOT NULL;
ALTER TABLE contable_movimientos ADD COLUMN IF NOT EXISTS detalle_pago jsonb;
CREATE TABLE IF NOT EXISTS contable_tasas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fuente text NOT NULL CHECK (fuente IN ('bcv', 'binance')),
  fecha date NOT NULL,
  vigencia date NOT NULL CHECK (vigencia <= fecha),
  tasa numeric(16,6) NOT NULL CHECK (tasa > 0),
  consultada_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contable_tasas_por_dia ON contable_tasas (fuente, fecha, consultada_en DESC);
ALTER TABLE contable_tasas ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS contable_prestamos (
  libro_id uuid NOT NULL REFERENCES contable_libros(id),
  id uuid NOT NULL,
  direccion text NOT NULL CHECK (direccion IN ('otorgado', 'recibido')),
  persona text NOT NULL,
  moneda text NOT NULL CHECK (moneda IN ('USD', 'BS')),
  principal bigint NOT NULL CHECK (principal > 0),
  tasa_unidades integer NOT NULL CHECK (tasa_unidades >= 0),
  periodo text NOT NULL CHECK (periodo IN ('semanal', 'quincenal', 'mensual')),
  fecha date NOT NULL,
  nota text NOT NULL DEFAULT '',
  creado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (libro_id, id)
);
CREATE TABLE IF NOT EXISTS contable_prestamos_abonos (
  libro_id uuid NOT NULL,
  prestamo_id uuid NOT NULL,
  id uuid NOT NULL,
  fecha date NOT NULL,
  capital bigint NOT NULL,
  interes bigint NOT NULL,
  referencia text NOT NULL DEFAULT '',
  reversion_de uuid,
  creado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (libro_id, prestamo_id, id),
  UNIQUE (libro_id, prestamo_id, reversion_de),
  FOREIGN KEY (libro_id, prestamo_id) REFERENCES contable_prestamos(libro_id, id),
  FOREIGN KEY (libro_id, prestamo_id, reversion_de) REFERENCES contable_prestamos_abonos(libro_id, prestamo_id, id),
  CHECK ((reversion_de IS NULL AND capital >= 0 AND interes >= 0 AND capital + interes > 0)
      OR (reversion_de IS NOT NULL AND capital <= 0 AND interes <= 0 AND capital + interes < 0))
);
ALTER TABLE contable_prestamos ENABLE ROW LEVEL SECURITY;
ALTER TABLE contable_prestamos_abonos ENABLE ROW LEVEL SECURITY;
