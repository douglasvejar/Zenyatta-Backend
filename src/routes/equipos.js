// Administración de "Registrar Equipo o Apodo Nuevo" (equipos_personalizados)
// — el diccionario BASE (30 equipos de MLB) vive en código
// (src/services/diccionarioEquipos.js) y es igual para todos los grupos;
// esta tabla solo guarda los apodos EXTRA que cada grupo agregue a mano,
// exactamente igual que el localStorage "zenyatta_diccionario" de la app
// original, pero aislado por grupo.
const express = require('express');
const db = require('../db');
const { requiereGrupo, requierePermiso } = require('../middleware/auth');
const asyncHandler = require('../middleware/asyncHandler');
const { DICCIONARIO_EQUIPOS_BASE } = require('../services/diccionarioEquipos');
const { LIGAS_SOCCER } = require('../services/soccerApi');

const catalogosEspn = new Map();
const deportesConRespaldo = new Set(['nhl', 'soccer']);

function cargarCatalogoEspn(deporte) {
  const guardado = catalogosEspn.get(deporte);
  if (guardado && guardado.vence > Date.now()) return guardado.resultado;
  const rutas = deporte === 'nhl' ? ['hockey/nhl/teams?limit=40']
    : LIGAS_SOCCER.map(liga => 'soccer/' + liga.slug + '/teams?limit=50');
  const resultado = Promise.allSettled(rutas.map(async ruta => {
    const r = await fetch('https://site.api.espn.com/apis/site/v2/sports/' + ruta, { signal: AbortSignal.timeout(4500) });
    if (!r.ok) throw new Error('ESPN HTTP ' + r.status);
    const json = await r.json();
    const nombres = (json.sports || []).flatMap(sport => sport.leagues || [])
      .flatMap(liga => liga.teams || []).map(e => e.team?.displayName).filter(Boolean);
    if (!nombres.length) throw new Error('ESPN devolvió un catálogo vacío');
    return nombres;
  })).then(respuestas => {
    const nombresEspn = respuestas.flatMap(r => r.status === 'fulfilled' ? r.value : []);
    const incompleto = respuestas.some(r => r.status === 'rejected');
    const respaldo = incompleto ? Object.values(DICCIONARIO_EQUIPOS_BASE).flat()
      .filter(e => e.deporte === deporte).map(e => e.nombre) : [];
    const nombres = [...new Set([...nombresEspn, ...respaldo])].sort((a, b) => a.localeCompare(b, 'es'));
    const fuente = incompleto ? (nombresEspn.length ? 'mixta' : 'respaldo') : 'espn';
    catalogosEspn.set(deporte, { vence: Date.now() + (incompleto ? 60_000 : 30 * 60_000), resultado: { deporte, nombres, fuente } });
    return { deporte, nombres, fuente };
  });
  catalogosEspn.set(deporte, { vence: Date.now() + 10_000, resultado });
  return resultado;
}

const router = express.Router();
router.use(requiereGrupo);
router.use(requierePermiso('equipos'));

router.get('/', asyncHandler(async (req, res) => {
  const r = await db.query(
    'SELECT id, apodo, nombre_oficial, deporte FROM equipos_personalizados WHERE grupo_id = $1 ORDER BY apodo',
    [req.grupoId]
  );
  res.json(r.rows);
}));

// GET /api/equipos/nombres-oficiales/:deporte — nombres oficiales reales de
// los equipos de un deporte, para el autocompletado de "Registrar Equipo o
// Apodo Nuevo" (ver actualizarDatalistEquiposOficiales() en public/app.js).
// Se pide DESDE EL BACKEND, no directo desde el navegador a la API externa,
// porque el navegador del usuario reportó (28-08-2026) que el datalist solo
// mostraba nombres para MLB: la API "oculta" de ESPN que usa NFL no deja que
// un navegador le pegue directo (CORS) — el fetch fallaba en silencio
// (quedaba atrapado en el try/catch de cargarNombresOficialesDeporte() en
// app.js) y el datalist se quedaba vacío para NFL. El backend, en cambio,
// no tiene esa restricción — es el mismo patrón que ya usa la Pizarra en
// Vivo para traer el marcador de NFL/NHL/fútbol.
router.get('/nombres-oficiales/:deporte', asyncHandler(async (req, res) => {
  const deporte = (req.params.deporte || '').toLowerCase();
  if (deportesConRespaldo.has(deporte)) return res.json(await cargarCatalogoEspn(deporte));
  let nombres = [];
  try {
    if (deporte === 'mlb') {
      const r = await fetch('https://statsapi.mlb.com/api/v1/teams?sportId=1&activeStatus=Yes');
      const json = await r.json();
      nombres = (json.teams || []).map(t => t.name).filter(Boolean);
    } else if (deporte === 'nfl') {
      const r = await fetch('https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=40');
      const json = await r.json();
      const equipos = (json.sports && json.sports[0] && json.sports[0].leagues && json.sports[0].leagues[0] && json.sports[0].leagues[0].teams) || [];
      nombres = equipos.map(e => e.team && e.team.displayName).filter(Boolean);
    } else if (deporte === 'basket') {
      const r = await fetch('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams?limit=40');
      const json = await r.json();
      const equipos = (json.sports && json.sports[0] && json.sports[0].leagues && json.sports[0].leagues[0] && json.sports[0].leagues[0].teams) || [];
      nombres = equipos.map(e => e.team && e.team.displayName).filter(Boolean);
    } else if (deporte === 'ncaaf') {
      // NCAAF tiene ~130 equipos de División I FBS (contra 32 de NFL) — a
      // diferencia de las demás ligas de acá, un límite chico se quedaría
      // corto, así que se pide bien alto. Mismo formato de respuesta que
      // NFL/NHL/basket (misma API de ESPN, ver ncaafApi.js).
      //
      // CORREGIDO (20-09-2026, bug reportado por el usuario: "Tennessee
      // Volunteers... no me aparece en la api para agregar el apodo"):
      // a diferencia del scoreboard (ver la nota grande en ncaafApi.js —
      // ese SÍ trae todos los partidos de FBS sin parámetros extra), este
      // endpoint de "teams" es distinto: ESPN usa "groups" para separar
      // Division I FBS (groups=80) de FCS y divisiones más chicas
      // (confirmado contra la propia ESPN — la URL pública
      // espn.com/college-football/schedule/_/group/80 es literalmente la
      // temporada FBS). Sin ese parámetro, el endpoint no estaba
      // devolviendo de forma confiable las ~130 escuelas FBS completas.
      //
      // AMPLIADO (mismo día, pedido explícito del usuario: "quiero que
      // esten todos los equipos de ncaaf que existan... north dakota
      // state bison... quiero que este todos los que existen"): "todos
      // los que existen" incluye también la FCS (Division I-AA, ~130
      // escuelas más) — North Dakota State Bison es justamente un
      // programa de FCS, no de FBS, así que agregar SOLO "groups=80" no
      // alcanzaba para este pedido puntual (confirmado contra la propia
      // ESPN: espn.com/college-football/teams/_/group/81 es literalmente
      // el listado de equipos de FCS). Se piden los 2 grupos EN PARALELO
      // (groups=80 FBS + groups=81 FCS) y se combinan en una sola lista —
      // mismo patrón ya usado más abajo para "soccer" (que también junta
      // varias competiciones en una sola lista). No se agregó división
      // II/III: ESPN no las cubre en esta misma API "oculta" de forma
      // confiable, y no son ligas que se apuesten en la práctica — si
      // algún día aparece un caso real de D-II/D-III en una sábana, se
      // puede agregar ese equipo puntual al diccionario base
      // (diccionarioEquipos.js) sin depender de esta API.
      const [resFbs, resFcs] = await Promise.all([
        fetch('https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams?groups=80&limit=400').then(r => r.json()).catch(() => null),
        fetch('https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams?groups=81&limit=400').then(r => r.json()).catch(() => null)
      ]);
      const equiposDe = json => (json && json.sports && json.sports[0] && json.sports[0].leagues && json.sports[0].leagues[0] && json.sports[0].leagues[0].teams) || [];
      const setNombresNcaaf = new Set();
      equiposDe(resFbs).forEach(e => { const n = e.team && e.team.displayName; if (n) setNombresNcaaf.add(n); });
      equiposDe(resFcs).forEach(e => { const n = e.team && e.team.displayName; if (n) setNombresNcaaf.add(n); });
      nombres = Array.from(setNombresNcaaf);
    }
    // Cualquier otro deporte sin API conectada: `nombres` se queda en []
    // a propósito, no es un error.
  } catch (e) {
    console.error('No se pudo cargar nombres oficiales de "' + deporte + '":', e);
    // Si la API externa falla (ej. sin internet, o ESPN/MLB caídos un
    // instante), se responde igual con una lista vacía en vez de un 500 —
    // el usuario puede seguir escribiendo el nombre a mano mientras tanto.
  }
  res.json({ deporte, nombres: nombres.sort() });
}));

router.post('/', asyncHandler(async (req, res) => {
  const { apodo, nombreOficial, deporte } = req.body;
  if (!apodo || !apodo.trim() || !nombreOficial || !nombreOficial.trim()) {
    return res.status(400).json({ error: 'Ingresa tanto el apodo como el nombre oficial.' });
  }
  const r = await db.query(
    `INSERT INTO equipos_personalizados (grupo_id, apodo, nombre_oficial, deporte)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (grupo_id, apodo) DO UPDATE SET nombre_oficial = EXCLUDED.nombre_oficial, deporte = EXCLUDED.deporte
     RETURNING id, apodo, nombre_oficial, deporte`,
    [req.grupoId, apodo.trim().toLowerCase(), nombreOficial.trim(), deporte || 'mlb']
  );
  res.status(201).json(r.rows[0]);
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  await db.query('DELETE FROM equipos_personalizados WHERE id = $1 AND grupo_id = $2', [req.params.id, req.grupoId]);
  res.status(204).end();
}));

module.exports = router;
