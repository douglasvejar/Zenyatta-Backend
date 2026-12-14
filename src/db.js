// Conexión a Postgres (Supabase u otro). Un solo Pool compartido por toda
// la app — pg maneja las conexiones concurrentes por debajo.
const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('Falta DATABASE_URL en el archivo .env — copia .env.example a .env y completa tu conexión de Supabase.');
  process.exit(1);
}

// Supabase requiere SSL. rejectUnauthorized:false porque el certificado de
// Supabase no siempre valida limpio contra el set de CAs por defecto de
// Node — es la misma configuración que recomienda la documentación de
// Supabase para conexiones directas con "pg".
const pool = new Pool({
  connectionString,
  ssl: connectionString.includes('localhost') ? false : { rejectUnauthorized: false }
});

// Sin este listener, un error en un cliente que está IDLE dentro del pool
// (ej. Supabase cierra una conexión que llevaba un rato sin usarse, algo
// normal y esperable) no tiene a dónde ir — "pg" lo emite como evento
// 'error' del Pool, y un EventEmitter sin listener para 'error' hace que
// Node lo trate como una excepción no atrapada y MATE TODO EL PROCESO.
// Esto es aparte del asyncHandler de las rutas (ver
// src/middleware/asyncHandler.js), que cubre los errores que pasan
// DURANTE una consulta — este cubre los que pasan mientras la conexión
// está descansando en el pool, sin ninguna consulta corriendo en ese momento.
pool.on('error', (err) => {
  console.error('Aviso: una conexión inactiva del pool de PostgreSQL falló (normal de vez en cuando, "pg" abre otra sola):', err.message);
});

// =================================================================
// CHEQUEO DE CONEXIÓN AL ARRANCAR (03-10-2026) — a pedido del usuario,
// después de un caso real de migración de base (cambio de Supabase/
// DATABASE_URL hecho desde otra máquina) donde no había forma clara de
// confirmar, sin tocar código, si Railway realmente estaba conectando
// bien a la base nueva o seguía fallando. Antes esto era "silencioso":
// sin DATABASE_URL el proceso no arrancaba (ver arriba), pero CON una
// DATABASE_URL puesta — aunque esté mal, apunte a una base vieja, o la
// contraseña no sea la vigente — el servidor arrancaba igual, porque
// "pg" conecta recién en la primera consulta real. Este chequeo corre
// una sola vez, 2 segundos después de levantar el pool (para no competir
// con el resto del arranque), y deja bien claro en el log si la conexión
// funciona o no — y si no, el motivo real que devuelve Postgres.
// =================================================================
setTimeout(() => {
  pool.query('SELECT 1')
    .then(() => console.log('[db] Conexión a PostgreSQL OK.'))
    .catch((err) => console.error('[db] NO SE PUDO CONECTAR a PostgreSQL — revisar DATABASE_URL en Railway. Motivo real:', err.message));
}, 2000);

// AUTO-ARREGLO DE ESQUEMA AL ARRANCAR (13-10-2026): la columna grupos.funciones_habilitadas (funciones por sección, ver
// services/funcionesGrupo.js y sql/schema.sql) se crea sola, sin depender de que alguien se acuerde de correr el SQL
// antes del despliegue. Es idempotente ("if not exists") y, si la base no deja alterar la tabla, solo avisa en el log
// (el SQL de sql/schema.sql sigue siendo la vía oficial y requiereGrupo() tiene un respaldo sin esa columna).
pool.query('ALTER TABLE grupos ADD COLUMN IF NOT EXISTS funciones_habilitadas jsonb')
  .catch((err) => console.warn('[db] No se pudo asegurar la columna grupos.funciones_habilitadas (corre sql/schema.sql en Supabase):', err.message));

// 25-10-2026: marca "pago diario" de los clientes (ver sql/schema.sql); se crea sola igual que la de arriba.
// 17-11-2026: "Corredores y Administración Inteligente" (bot de jugadas del chat de Hipismo, ver sql/schema.sql).
pool.query('ALTER TABLE grupos ADD COLUMN IF NOT EXISTS hipismo_chat_habilitado boolean NOT NULL DEFAULT false')
  .then(() => pool.query(`ALTER TABLE grupos
    ADD COLUMN IF NOT EXISTS hipismo_chat_en_pausa boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS hipismo_chat_cambio_en timestamptz`))
  .then(() => pool.query('ALTER TABLE grupos ADD COLUMN IF NOT EXISTS whatsapp_propio_activo boolean NOT NULL DEFAULT false'))
  .then(() => pool.query('ALTER TABLE grupos ADD COLUMN IF NOT EXISTS whatsapp_propio_jid text'))
  .then(() => pool.query('ALTER TABLE grupos ADD COLUMN IF NOT EXISTS whatsapp_propio_chats text[]'))
  .then(() => pool.query(`create table if not exists hipismo_chat_estado_por_chat (
  grupo_id uuid not null references grupos(id) on delete cascade,
  chat_jid text not null,
  estado jsonb not null,
  primary key (grupo_id, chat_jid)
)`))
  .then(() => pool.query("ALTER TABLE grupos ADD COLUMN IF NOT EXISTS hipismo_chat_funciones jsonb NOT NULL DEFAULT '{}'::jsonb"))
  .then(() => pool.query("ALTER TABLE grupos ADD COLUMN IF NOT EXISTS hipismo_chat_plano_formato text NOT NULL DEFAULT 'texto'"))
  .then(() => pool.query(`create table if not exists whatsapp_sesion_datos (
    scope text not null, clave text not null, valor text not null, actualizado_en timestamptz not null default now(),
    primary key (scope, clave)
  )`))
  .then(() => pool.query(`create table if not exists whatsapp_sesion_turno (
    scope text primary key, dueno text not null, expira_en timestamptz not null
  )`))
  .then(() => pool.query(`create table if not exists hipismo_chat_numeros (
    grupo_id uuid not null references grupos(id) on delete cascade,
    digitos text not null, jugador_nombre text not null, creado_en timestamptz not null default now(),
    primary key (grupo_id, digitos)
  )`))
  .then(() => pool.query(`create table if not exists hipismo_chat_estado (
    grupo_id uuid primary key references grupos(id) on delete cascade,
    hipodromo text, carrera integer, abierta boolean not null default false, fecha date,
    actualizado_en timestamptz not null default now()
  )`))
  .then(() => pool.query('ALTER TABLE hipismo_chat_estado ADD COLUMN IF NOT EXISTS ultimo_comando jsonb'))
  .then(() => pool.query(`create table if not exists hipismo_chat_pendientes (
  grupo_id uuid not null references grupos(id) on delete cascade,
  chat_jid text not null,
  estado jsonb not null,
  primary key (grupo_id, chat_jid)
);
create table if not exists hipismo_chat_bitacora (
  grupo_id uuid not null references grupos(id) on delete cascade,
  chat_jid text not null,
  mensaje_id text not null,
  fecha date not null,
  hipodromo text,
  carrera integer,
  enviado_en timestamptz,
  recibido_en timestamptz not null,
  autor text not null,
  texto text not null,
  decision text not null,
  primary key (grupo_id, chat_jid, mensaje_id)
);
create index if not exists hipismo_chat_bitacora_fecha on hipismo_chat_bitacora (grupo_id, fecha, recibido_en desc);
create index if not exists hipismo_chat_bitacora_retencion on hipismo_chat_bitacora (recibido_en);
alter table hipismo_chat_pendientes enable row level security;
alter table hipismo_chat_bitacora enable row level security;
create table if not exists hipismo_chat_observaciones (
  id bigint generated always as identity primary key,
  grupo_id uuid not null references grupos(id) on delete cascade,
  chat_jid text not null,
  ejemplo text not null,
  ultimo_mensaje text not null,
  veces integer not null default 1,
  visto_en timestamptz not null default now(),
  aprobado boolean not null default false,
  unique (grupo_id, chat_jid, ejemplo)
);
alter table hipismo_chat_observaciones enable row level security;
alter table hipismo_chat_observaciones add column if not exists explicacion text;
alter table hipismo_chat_observaciones add column if not exists interpretacion text;
alter table hipismo_chat_observaciones add column if not exists texto_original text;
alter table hipismo_chat_observaciones add column if not exists respuesta_original text;
alter table hipismo_chat_observaciones add column if not exists requiere_revision boolean not null default false;`))
  .then(() => {
    const limpiarBitacora = () => pool.query(
      "DELETE FROM hipismo_chat_bitacora WHERE recibido_en < now() - interval '168 hours'"
    ).catch(err => console.warn('[db] No se pudo limpiar la bitácora del Bot IA:', err.message));
    limpiarBitacora();
    setInterval(limpiarBitacora, 15 * 60 * 1000).unref();
  })
  .then(() => pool.query(`create table if not exists hipismo_chat_jugadas (
    id uuid primary key default gen_random_uuid(),
    grupo_id uuid not null references grupos(id) on delete cascade,
    fecha date not null, hipodromo_nombre text not null, carrera_numero integer not null,
    jugador_nombre text not null, banquero_nombre text not null, monto numeric not null,
    riesgo_jugador numeric not null default 0, riesgo_banquero numeric not null default 0,
    texto_linea text not null,
    adelantada_jugada_id uuid references hipismo_tercios_adelantadas_jugadas(id) on delete set null,
    creado_en timestamptz not null default now())`))
  .then(() => pool.query('create index if not exists idx_hipismo_chat_jugadas_carrera on hipismo_chat_jugadas(grupo_id, fecha, hipodromo_nombre, carrera_numero)'))
  // 19-11-2026: las jugadas del bot esperan en esta tabla hasta que se carga la pizarra (ahí se hace lo mismo que el empleado: Cargar Planos -> Calcular -> Confirmar).
  .then(() => pool.query('ALTER TABLE hipismo_chat_jugadas ADD COLUMN IF NOT EXISTS apuesta jsonb'))
  .then(() => pool.query('ALTER TABLE hipismo_chat_jugadas ADD COLUMN IF NOT EXISTS cerrada_en timestamptz'))
  .then(() => pool.query('ALTER TABLE hipismo_chat_jugadas ADD COLUMN IF NOT EXISTS resuelta boolean NOT NULL DEFAULT false'))
  .catch((err) => console.warn('[db] No se pudo asegurar Corredores y Administración Inteligente (corre sql/schema.sql en Supabase):', err.message));

pool.query('ALTER TABLE jugadores ADD COLUMN IF NOT EXISTS pago_diario boolean NOT NULL DEFAULT false')
  .catch((err) => console.warn('[db] No se pudo asegurar la columna jugadores.pago_diario (corre sql/schema.sql en Supabase):', err.message));

// 06-11-2026: tipo de cliente de Hipismo Oficinas (Tercio u Oficina, ver sql/schema.sql). Al crear la columna, los clientes que ya
// existen se clasifican UNA sola vez (con % de devolución = oficina, sin % = tercio); después cada cambio manual se respeta.
pool.query(`do $$ begin
  if not exists (select 1 from information_schema.columns where table_name = 'jugadores' and column_name = 'tipo_cliente') then
    alter table jugadores add column tipo_cliente text not null default 'tercio' check (tipo_cliente in ('tercio','oficina'));
    update jugadores set tipo_cliente = 'oficina' where coalesce(comision_propia, 0) > 0;
  end if;
end $$;`)
  .catch((err) => console.warn('[db] No se pudo asegurar la columna jugadores.tipo_cliente (corre sql/schema.sql en Supabase):', err.message));

// 06-11-2026: "sin pozo" (cliente al que todavía no se le coloca pozo: aún no puede jugar). Solo vale para clientes libres; los clientes que ya
// existen quedan en false = libres sin límite, como siempre (ver sql/schema.sql).
pool.query('ALTER TABLE jugadores ADD COLUMN IF NOT EXISTS sin_pozo boolean NOT NULL DEFAULT false')
  .catch((err) => console.warn('[db] No se pudo asegurar la columna jugadores.sin_pozo (corre sql/schema.sql en Supabase):', err.message));

// 25-10-2026: socios de Hipismo y "Avalado por" del cliente (ver sql/schema.sql). Se crean solos, en orden (la columna del cliente
// apunta a la tabla), y si la base no deja alterar solo avisan en el log.
pool.query(`create table if not exists hipismo_socios (
    id uuid primary key default gen_random_uuid(),
    grupo_id uuid not null references grupos(id) on delete cascade,
    nombre text not null,
    porcentaje numeric not null default 0,
    creado_en timestamptz not null default now(),
    unique (grupo_id, nombre))`)
  .then(() => pool.query('ALTER TABLE jugadores ADD COLUMN IF NOT EXISTS hipismo_socio_id uuid REFERENCES hipismo_socios(id) ON DELETE SET NULL'))
  .catch((err) => console.warn('[db] No se pudo asegurar hipismo_socios / jugadores.hipismo_socio_id (corre sql/schema.sql en Supabase):', err.message));

// 26-10-2026: tipo de alerta nuevo POZO_BAJO ("poco pozo", ver services/hipismoAlertaPozo.js y sql/schema.sql). El check de
// hipismo_alertas.tipo se renueva solo al arrancar ("not valid": no revisa las alertas viejas). Si la base no deja, solo avisa en el log.
pool.query(`alter table hipismo_alertas drop constraint if exists hipismo_alertas_tipo_check;
  alter table hipismo_alertas add constraint hipismo_alertas_tipo_check
  check (tipo in ('PLANO_EDITADO','PLANO_ELIMINADO','ADELANTADA_EDITADA','ADELANTADA_ELIMINADA','JORNADA_ELIMINADA','WINNER_EDITADO','WINNER_ELIMINADO','PIZARRA_EDITADA','PIZARRA_ELIMINADA','TERCIOS_ADELANTADA_EDITADA','TERCIOS_ADELANTADA_ELIMINADA','REMATE_MANUAL_ELIMINADO','APUESTA_SOBRE_POZO','CUADRE_DESCUADRADO','POZO_BAJO','PENDIENTE_ELIMINADO')) not valid`)
  .catch((err) => console.warn('[db] No se pudo actualizar el check de hipismo_alertas.tipo (corre sql/schema.sql en Supabase):', err.message));

// 02-11-2026: detalle del pago de recargas de pago diario y retiros (método, referencia, foto del comprobante; ver sql/schema.sql y
// services/hipismoPagosDetalle.js). Se crea solo, en orden; si la base no deja, solo avisa en el log y todo sigue como antes.
pool.query(`create table if not exists hipismo_metodos_pago (
    id uuid primary key default gen_random_uuid(),
    grupo_id uuid not null references grupos(id) on delete cascade,
    nombre text not null,
    creado_en timestamptz not null default now(),
    unique (grupo_id, nombre))`)
  .then(() => pool.query('create index if not exists idx_hipismo_metodos_pago_grupo on hipismo_metodos_pago(grupo_id)'))
  .then(() => pool.query('alter table hipismo_metodos_pago enable row level security'))
  .then(() => pool.query(`create table if not exists hipismo_pagos_detalle (
    ajuste_id uuid primary key references hipismo_comisiones_ajustes(id) on delete cascade,
    grupo_id uuid not null references grupos(id) on delete cascade,
    metodo text,
    referencia text,
    imagen_base64 text,
    imagen_mime text,
    creado_en timestamptz not null default now())`))
  .then(() => pool.query('create index if not exists idx_hipismo_pagos_detalle_grupo on hipismo_pagos_detalle(grupo_id)'))
  .then(() => pool.query('alter table hipismo_pagos_detalle enable row level security'))
  .catch((err) => console.warn('[db] No se pudo asegurar hipismo_metodos_pago / hipismo_pagos_detalle (corre sql/schema.sql en Supabase):', err.message));

// 25-10-2026: estado puesto a mano en un ticket de Deportes (✏️ Editar) que NO se pierde al reprocesar la sábana (ver sql/schema.sql
// y services/historial.js). Se crea sola; si la base no deja, solo avisa en el log y todo sigue como antes.
pool.query(`create table if not exists tickets_estado_manual (
    id uuid primary key default gen_random_uuid(),
    grupo_id uuid not null references grupos(id) on delete cascade,
    fecha date not null,
    cliente_nombre text not null,
    ticket_label text not null default '',
    estado text not null,
    creado_en timestamptz not null default now(),
    unique (grupo_id, fecha, cliente_nombre, ticket_label))`)
  .then(() => pool.query('create index if not exists idx_estado_manual_grupo_fecha on tickets_estado_manual(grupo_id, fecha)'))
  .then(() => pool.query('alter table tickets_estado_manual enable row level security'))
  .catch((err) => console.warn('[db] No se pudo asegurar tickets_estado_manual (corre sql/schema.sql en Supabase):', err.message));

// HIPÓDROMOS PREDETERMINADOS (15-10-2026): los grupos que todavía no recibieron la lista (3 de Venezuela + 48 de USA) la reciben
// una sola vez al arrancar (marca grupos.hipismo_hipodromos_iniciales), sin depender de correr el SQL. Ver
// services/hipismoHipodromosDefecto.js. Nunca tumba el arranque: si algo falla, solo avisa en el log.
require('./services/hipismoHipodromosDefecto').sembrarGruposExistentes({ query: (t, p) => pool.query(t, p) });

pool.query(`CREATE TABLE IF NOT EXISTS hipismo_pizarra_retiros (
  grupo_id uuid NOT NULL REFERENCES grupos(id) ON DELETE CASCADE,
  hipodromo_nombre text NOT NULL,
  carrera_numero integer NOT NULL,
  fecha date NOT NULL,
  ret text NOT NULL,
  PRIMARY KEY (grupo_id, hipodromo_nombre, carrera_numero, fecha)
)`)
  .then(() => pool.query('ALTER TABLE hipismo_adelantadas_jugadas ADD COLUMN IF NOT EXISTS resultado_antes_retiro jsonb'))
  .catch(err => console.error('No se pudo crear el registro de retirados de hipismo:', err.message));

async function query(text, params) {
  return pool.query(text, params);
}

// Corre varias queries dentro de UNA transacción (todo o nada) — se usa
// para "reemplazar" el historial de una fecha completa (borrar + insertar)
// sin dejar un estado a medias si algo falla en el medio.
async function transaccion(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const resultado = await fn(client);
    await client.query('COMMIT');
    return resultado;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, transaccion };
