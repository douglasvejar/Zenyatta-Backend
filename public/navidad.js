// Barra compartida de Navidad y Año Nuevo 2027.
(function () {
  'use strict';

  const NAVIDAD_ACTIVA = true;
  if (!NAVIDAD_ACTIVA || window.__navidad) return;
  window.__navidad = true;

  const estilos = document.createElement('style');
  estilos.textContent = `
.nav-franja {
  --nav-lima: #d5fa78;
  position: relative;
  isolation: isolate;
  z-index: 50;
  overflow: hidden;
  box-sizing: border-box;
  flex: none;
  align-self: stretch;
  width: 100%;
  min-height: 66px;
  display: grid;
  place-items: center;
  color: #f5fff8;
  font-family: 'Outfit', 'Inter', system-ui, sans-serif;
  background:
    linear-gradient(90deg, transparent, #08171bf5 34%, #08171bf5 66%, transparent),
    radial-gradient(ellipse at 12% 105%, #175345, transparent 52%),
    radial-gradient(ellipse at 88% 0%, #214645, transparent 48%),
    #08171b;
  border-bottom: 1px solid #437260;
  box-shadow: 0 4px 16px #081c1c40;
}
.nav-franja::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background:
    linear-gradient(#a4fbd719 1px, transparent 1px),
    linear-gradient(90deg, #a4fbd719 1px, transparent 1px);
  background-size: 18px 18px;
  -webkit-mask-image: linear-gradient(90deg, #000, transparent 37%, transparent 63%, #000);
  mask-image: linear-gradient(90deg, #000, transparent 37%, transparent 63%, #000);
}
.nav-franja::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: 1px;
  pointer-events: none;
  background: linear-gradient(90deg, transparent, #79dfba 24%, var(--nav-lima) 50%, #79dfba 76%, transparent);
}
.nav-msg {
  z-index: 1;
  padding: 7px clamp(12px, 13vw, 185px);
  text-align: center;
  line-height: 1.14;
}
.nav-msg b {
  display: block;
  color: #f5fff8;
  font-size: clamp(15px, 2.05vw, 22px);
  font-weight: 800;
  letter-spacing: -.015em;
}
.nav-msg em {
  color: var(--nav-lima);
  font-style: normal;
  white-space: nowrap;
}
.nav-msg span {
  display: block;
  margin-top: 4px;
  color: #bad9d2;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .13em;
}
.nav-deco {
  position: absolute;
  inset: 0 auto 0 0;
  width: min(31vw, 500px);
  overflow: hidden;
  pointer-events: none;
}
.nav-deco.der { inset: 0 0 0 auto; transform: scaleX(-1); }
.nav-deco svg { display: block; width: 100%; height: 100%; }
.nav-circuit { stroke: #5bd1ab; opacity: .45; }
.nav-figura { stroke: #99e7c6; }
.nav-estrella { fill: var(--nav-lima); }
.nav-pulso {
  stroke: var(--nav-lima);
  stroke-dasharray: 15 340;
  animation: nav-circuito 5.2s linear infinite;
}
.nav-deco.der .nav-pulso { animation-delay: -2.5s; }
@keyframes nav-circuito { from { stroke-dashoffset: 35; } to { stroke-dashoffset: -320; } }
.nav-nieve { position: absolute; inset: 0; pointer-events: none; }
.nav-nieve i {
  position: absolute;
  width: var(--tam);
  height: var(--tam);
  border-radius: 50%;
  background: #d5ffec;
  opacity: .52;
  animation: nav-nieve 5s ease-in-out infinite alternate;
}
@keyframes nav-nieve {
  to { transform: translate(8px, 13px); opacity: .12; }
}
html.nav-activa .marca-esquina { top: 78px !important; }
@media (max-width: 760px) {
  .nav-franja { min-height: 64px; }
  .nav-msg { padding-inline: 26px; }
  .nav-deco { width: 16vw; opacity: .65; }
  .nav-deco svg { width: 170px; }
  html.nav-activa .marca-esquina { top: 72px !important; }
}
@media (prefers-reduced-motion: reduce) {
  .nav-pulso, .nav-nieve i { animation: none; }
}
`;
  (document.head || document.documentElement).appendChild(estilos);

  const circuito = 'M0 15h77l13 13h67l12-13h82l15 15h105';
  const figura = icono => `
    <svg viewBox="0 0 410 66" preserveAspectRatio="xMinYMid meet" fill="none" focusable="false">
      <path class="nav-circuit" d="${circuito} M0 51h91l12-13h51l15 15h85l13-14h61" />
      <path class="nav-pulso" d="${circuito}" stroke-width="2" stroke-linecap="round" />
      <path class="nav-circuit" d="M110 51h42m37-27h28m49 32h27" stroke-dasharray="2 5" />
      <g transform="translate(24 9)">${icono}</g>
    </svg>`;
  const arbol = `
    <path class="nav-figura" d="m24 10-12 14h6L7 35h10L3 44h42L31 35h10L30 24h6L24 10Zm0 34v6" stroke-width="1.35" stroke-linejoin="round"/>
    <path class="nav-estrella" d="m24 0 1.5 3.5 3.8.3-2.9 2.4.9 3.8L24 8l-3.3 2 .9-3.8-2.9-2.4 3.8-.3Z"/>
    <circle class="nav-estrella" cx="20" cy="30" r="1.5"/><circle class="nav-estrella" cx="29" cy="39" r="1.5"/>`;
  const adorno = `
    <path class="nav-figura" d="M24 0v12m-4 1h8v5h-8zM14 33h20" stroke-width="1.35"/>
    <circle class="nav-figura" cx="24" cy="33" r="15" stroke-width="1.35"/>
    <path class="nav-figura" d="M11 27c8 6 18 6 26 0M11 39c8-6 18-6 26 0" stroke-width="1.35"/>
    <circle class="nav-estrella" cx="24" cy="33" r="2"/>`;

  const franja = document.createElement('div');
  franja.className = 'nav-franja';
  franja.setAttribute('role', 'note');
  const copos = Array.from({ length: 18 }, (_, i) => {
    const distancia = 3 + (i * 7 % 26);
    const x = i % 2 ? 100 - distancia : distancia;
    return `<i style="left:${x}%;top:${11 + i * 17 % 45}px;--tam:${2 + i % 3}px;animation-delay:${-i * .53}s"></i>`;
  }).join('');
  franja.innerHTML = `
    <div class="nav-nieve" aria-hidden="true">${copos}</div>
    <div class="nav-deco" aria-hidden="true">${figura(arbol)}</div>
    <div class="nav-msg"><b>¡Feliz Navidad y próspero <em>Año 2027</em>!</b><span>te desea LudoxApp</span></div>
    <div class="nav-deco der" aria-hidden="true">${figura(adorno)}</div>`;

  // Compensa el relleno del body en los módulos que usan márgenes interiores.
  function ajustar() {
    const { paddingTop, paddingRight, paddingLeft } = getComputedStyle(document.body);
    franja.style.margin = `-${paddingTop} -${paddingRight} 0 -${paddingLeft}`;
    franja.style.width = `calc(100% + ${parseFloat(paddingLeft) + parseFloat(paddingRight)}px)`;
  }

  function poner() {
    document.body.prepend(franja);
    document.documentElement.classList.add('nav-activa');
    ajustar();
    window.addEventListener('resize', ajustar);
  }

  if (document.body) poner();
  else document.addEventListener('DOMContentLoaded', poner, { once: true });
})();
