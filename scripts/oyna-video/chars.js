// ── Karakterler (çizgi film; profil, sola bakar). Kök: boyun tabanı (0,0). Parçalar ayrı gruplar: gövde, kol, baş (göz, kaş, ağız).
// Davranış katmanları: nefes, göz kırpma, bakış (göz önce, baş sonra), kaş, ağız ifadesi, kol IK'si, telefon ışığı.
const NS = 'http://www.w3.org/2000/svg';
const PAL = {
  A: { skin: '#B98266', skinD: '#8E5E4A', lip: '#8A4E46', hair: '#2A1712', hairH: '#4A2A1E', top: '#C08A34', topD: '#8E6322', topH: '#D9A64C', brow: '#24130E' },
  B: { skin: '#D3A285', skinD: '#A87A62', lip: '#9A6256', hair: '#3A2518', hairH: '#5A3B28', top: '#2F4A3B', topD: '#1F3328', topH: '#3E6150', brow: '#2E1D13' },
};
function charSVG(k) {
  const c = PAL[k], sit = k === 'A';
  const torso = sit
    ? 'M-40,2 C-82,8 -112,30 -122,76 C-132,128 -136,230 -138,340 L112,340 C108,230 104,128 96,80 C88,34 62,10 26,2 Z'
    : 'M-40,2 C-80,8 -110,30 -118,78 C-126,140 -124,320 -120,470 L108,470 C110,320 108,140 98,80 C90,34 62,10 26,2 Z';
  const folds = sit
    ? `<path d="M-60,40 C-50,90 -66,150 -60,210" stroke="${c.topD}" stroke-width="5" fill="none" opacity="0.6"/><path d="M40,50 C54,110 50,170 60,240" stroke="${c.topD}" stroke-width="5" fill="none" opacity="0.5"/><path d="M-44,4 C-30,22 0,26 22,4" fill="none" stroke="${c.topD}" stroke-width="10"/>`
    : `<path d="M-48,0 C-40,40 30,44 34,0" fill="${c.topD}"/><path d="M-20,30 L-24,110" stroke="#C9D3CC" stroke-width="3" opacity="0.7"/><path d="M8,30 L10,110" stroke="#C9D3CC" stroke-width="3" opacity="0.7"/><path d="M-70,180 C-40,200 20,200 60,182" stroke="${c.topD}" stroke-width="5" fill="none" opacity="0.6"/>`;
  const hair = sit
    ? [[6, -164, 64], [40, -132, 52], [52, -88, 44], [-30, -178, 44], [-66, -160, 32], [44, -40, 34], [24, -8, 26], [-84, -136, 20]].map(([x, y, r], i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${i % 3 ? c.hair : c.hairH}"/>`).join('')
    : `<path d="M44,-50 C70,-90 66,-160 26,-184 C-10,-204 -70,-196 -94,-160 C-100,-150 -98,-136 -92,-128 C-80,-142 -50,-152 -20,-146 C10,-140 26,-118 30,-92 C32,-74 36,-60 44,-50 Z" fill="${c.hair}"/><path d="M-80,-150 C-60,-170 -20,-176 10,-168" stroke="${c.hairH}" stroke-width="6" fill="none" opacity="0.7"/>`;
  const backHair = sit ? [[30, -150, 46], [46, -112, 40], [50, -70, 34], [-2, -176, 40], [-40, -186, 32], [34, -30, 28], [-70, -166, 22]].map(([x, y, r], i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${i % 2 ? c.hair : c.hairH}"/>`).join('') + `<circle cx="20" cy="-140" r="10" fill="#6B4433" opacity="0.5"/>` : '';
  const beard = sit ? '' : `<path d="M14,-56 C10,-30 -10,-14 -40,-12 C-62,-12 -80,-20 -90,-34 C-94,-40 -92,-46 -86,-46 C-78,-36 -60,-32 -44,-36 C-26,-40 -8,-54 -2,-74 Z" fill="${c.hair}" opacity="0.92"/><path d="M-98,-58 C-92,-62 -84,-62 -80,-58" stroke="${c.hair}" stroke-width="5" fill="none"/>`;
  const phones = sit ? `<path d="M-64,-160 C-40,-206 40,-206 60,-140" fill="none" stroke="#1E2034" stroke-width="13" stroke-linecap="round"/><ellipse cx="24" cy="-84" rx="24" ry="31" fill="#1A1C2E" stroke="#34385A" stroke-width="3"/><circle id="${k}led" cx="24" cy="-84" r="5" fill="#9CCBFF" opacity="0"/>` : '';
  return `
  <g id="${k}body">
    <g filter="url(#night${k})">
    <path d="${torso}" fill="${c.top}"/>
    <path d="${torso}" fill="url(#shadeR)" opacity="0.75"/>
    ${folds}
    <path d="M-38,-6 C-40,10 -38,20 -34,26 L18,26 C20,14 20,4 18,-8 Z" fill="${c.skinD}"/>
    </g>
    <g id="${k}head"><g filter="url(#night${k})">
      ${sit ? `<g>${hair}</g>` : ''}
      <path id="${k}face" d="M24,-2 C64,-22 74,-118 42,-160 C10,-198 -66,-196 -92,-150 C-100,-134 -98,-120 -100,-112 C-102,-104 -110,-94 -116,-86 C-119,-82 -116,-77 -108,-75 C-106,-71 -108,-66 -105,-62 C-108,-58 -106,-53 -101,-52 C-99,-45 -99,-38 -92,-33 C-82,-24 -64,-20 -46,-14 L-32,6 Z" fill="${c.skin}"/>
      <path d="M24,-2 C64,-22 74,-118 42,-160 C30,-176 12,-186 -10,-190 C30,-150 34,-70 -10,-14 L-32,6 Z" fill="${c.skinD}" opacity="0.55"/>
      <ellipse cx="6" cy="-86" rx="15" ry="21" fill="${c.skinD}"/><path d="M2,-96 C10,-92 10,-80 4,-76" stroke="${c.skin}" stroke-width="3" fill="none"/>
      <ellipse cx="-80" cy="-80" rx="16" ry="10" fill="#E07A6A" opacity="${sit ? 0.25 : 0.12}"/>
      ${beard}
      <g id="${k}eye" transform="translate(-78,-112)">
        <path d="M-12,0 C-6,-8 8,-8 12,0 C6,6 -6,6 -12,0 Z" fill="#F4EEE8"/>
        <circle id="${k}iris" cx="-4" cy="0" r="5.4" fill="#2B1A12"/><circle id="${k}spec" cx="-6" cy="-2" r="1.6" fill="#fff"/>
        <path id="${k}lid" d="M-13,0 C-6,-9 8,-9 13,0" fill="${c.skin}" stroke="${c.brow}" stroke-width="2.4"/>
      </g>
      <path id="${k}brow" d="M-98,-128 C-88,-134 -74,-134 -64,-128" stroke="${c.brow}" stroke-width="5" stroke-linecap="round" fill="none"/>
      <path id="${k}mouth" stroke="${c.lip}" stroke-width="3.4" stroke-linecap="round" fill="none"/>
      <path id="${k}nose" d="M-106,-96 C-112,-88 -116,-82 -110,-78" stroke="${c.skinD}" stroke-width="2.4" fill="none" opacity="0.7"/>
      ${sit ? backHair : hair}
      ${phones}
      </g>
      <path d="M-100,-112 C-102,-104 -110,-94 -116,-86 C-119,-82 -116,-77 -108,-75 C-106,-71 -108,-66 -105,-62 C-108,-58 -106,-53 -101,-52 C-99,-45 -99,-38 -92,-33" fill="none" stroke="${k === 'A' ? '#9FB4FF' : '#FFD2A0'}" stroke-width="2.2" opacity="0.35"/>
      <g clip-path="url(#${k}clipFace)" style="mix-blend-mode:screen"><ellipse id="${k}faceGlow" cx="-150" cy="-40" rx="160" ry="150" fill="url(#glowP)" opacity="0"/></g>
    </g>
    <g id="${k}arm">
      <g filter="url(#night${k})">
      <path id="${k}armU" fill="none" stroke="${c.top}" stroke-width="44" stroke-linecap="round"/>
      <path id="${k}armP" fill="none" stroke="${c.top}" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/>
      <path id="${k}armS" fill="none" stroke="${c.topD}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" opacity="0.5"/>
      </g>
      <g id="${k}phone"><rect x="-19" y="-36" width="38" height="72" rx="8" fill="#101220" stroke="#3A3F5C" stroke-width="2"/><rect id="${k}scr" x="-16" y="-33" width="32" height="66" rx="6" fill="#A8D2FF" opacity="0"/>
        <g id="${k}ui" opacity="0"><circle cx="0" cy="-6" r="12" fill="none" stroke="#0B1A33" stroke-width="2.4" opacity="0.6"/><circle cx="0" cy="-6" r="3" fill="#0B1A33" opacity="0.7"/><rect x="-10" y="16" width="20" height="5" rx="2.5" fill="#0B1A33" opacity="0.5"/></g></g>
      <g id="${k}hand" filter="url(#night${k})"><ellipse rx="15" ry="13" fill="${c.skin}"/><path d="M-8,-12 C-18,-14 -22,-4 -14,2" fill="${c.skin}" stroke="${c.skinD}" stroke-width="1.6"/><path d="M6,-10 C14,-6 14,6 6,10" stroke="${c.skinD}" stroke-width="1.6" fill="none"/></g>
      <ellipse id="${k}phoneGlow" rx="180" ry="180" fill="url(#glowP)" opacity="0" style="mix-blend-mode:screen"/>
    </g>
  </g>`;
}
['A', 'B'].forEach(k => {
  const g = document.getElementById(k); g.innerHTML = charSVG(k);
  const cp = document.createElementNS(NS, 'clipPath'); cp.id = k + 'clipFace';
  const u = document.createElementNS(NS, 'use'); u.setAttribute('href', '#' + k + 'face'); cp.appendChild(u);
  document.querySelector('defs').appendChild(cp);
});
{ const f = (id, m) => { const e = document.createElementNS(NS, 'filter'); e.id = id; e.setAttribute('color-interpolation-filters', 'sRGB'); e.innerHTML = `<feColorMatrix type="matrix" values="${m}"/>`; document.querySelector('defs').appendChild(e); };
  f('nightA', '0.50 0 0 0 0.01  0 0.47 0 0 0.01  0 0 0.62 0 0.05  0 0 0 1 0');   // İstanbul: mor-lacivert gece
  f('nightB', '0.62 0 0 0 0.02  0 0.55 0 0 0.01  0 0 0.52 0 0.01  0 0 0 1 0'); }  // Berlin: sarı lamba altında
{ const lg = document.createElementNS(NS, 'linearGradient'); lg.id = 'shadeR'; lg.setAttribute('x1', 0); lg.setAttribute('x2', 1);
  lg.innerHTML = '<stop offset="0" stop-color="#000" stop-opacity="0.05"/><stop offset="1" stop-color="#000" stop-opacity="0.55"/>'; document.querySelector('defs').appendChild(lg); }

/** İki kemikli kol: omuz S → dirsek (aşağı bükülür) → el. q: dinlenme 0 … kalkık 1 */
function arm(k, S, [H0, H1], q, tilt) {
  const H = [H0[0] + (H1[0] - H0[0]) * q, H0[1] + (H1[1] - H0[1]) * q], L1 = 128, L2 = 118;
  const dx = H[0] - S[0], dy = H[1] - S[1], d = Math.min(L1 + L2 - 1, Math.hypot(dx, dy));
  const a = Math.acos(cl((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1)), base = Math.atan2(dy, dx);
  const E = [S[0] + L1 * Math.cos(base - a), S[1] + L1 * Math.sin(base - a)];
  const pd = `M${S[0]},${S[1]} L${E[0].toFixed(1)},${E[1].toFixed(1)} L${H[0].toFixed(1)},${H[1].toFixed(1)}`;
  set(k + 'armP', 'd', pd); set(k + 'armU', 'd', `M${S[0]},${S[1]} L${E[0].toFixed(1)},${E[1].toFixed(1)}`); set(k + 'armS', 'd', `M${E[0].toFixed(1)},${(E[1] + 8).toFixed(1)} L${H[0].toFixed(1)},${(H[1] + 8).toFixed(1)}`);
  set(k + 'phone', 'transform', `translate(${H[0] - 4},${H[1] - 22}) rotate(${tilt[0] + (tilt[1] - tilt[0]) * q})`);
  set(k + 'hand', 'transform', `translate(${H[0]},${H[1]})`);
  set(k + 'phoneGlow', 'cx', H[0] - 10); set(k + 'phoneGlow', 'cy', H[1] - 30);
}
/** Göz kırpma: verilen anlarda 150 ms kapanıp açılır (kapanış hızlı, açılış yumuşak) */
function blink(t, times) { for (const b of times) { const k = (t - b) / 0.16; if (k >= 0 && k < 1) return k < 0.4 ? k / 0.4 : 1 - (k - 0.4) / 0.6; } return 0; }
function face(k, o) {
  // Göz: iris bakış yönüne kayar (x: −1 ileri, +0,4 geri; y: −1 yukarı, +1 aşağı); kapak üstten iner
  const ix = -4 + 3 * o.gx, iy = 2.4 * o.gy;
  set(k + 'iris', 'cx', ix.toFixed(2)); set(k + 'iris', 'cy', iy.toFixed(2)); set(k + 'spec', 'cx', (ix - 2).toFixed(2)); set(k + 'spec', 'cy', (iy - 2).toFixed(2));
  const lid = -9 + 12 * o.lid + 3 * Math.max(0, o.gy);   // aşağı bakınca kapak biraz iner (gerçekçi)
  set(k + 'lid', 'd', `M-13,0 C-6,${lid.toFixed(1)} 8,${lid.toFixed(1)} 13,0 L13,-14 L-13,-14 Z`);
  set(k + 'brow', 'transform', `translate(0,${(-5 * o.brow).toFixed(2)}) rotate(${(-4 * o.brow).toFixed(2)},-80,-130)`);
  // Ağız: köşe (−84) ifadeye göre yukarı (gülüş) ya da aşağı; dudak ısırma için orta çökük
  const e = o.mouth, bite = o.bite || 0;
  set(k + 'mouth', 'd', `M-103,-50 Q-94,${(-48 + 2 * e - 3 * bite).toFixed(1)} -84,${(-50 - 5 * e).toFixed(1)}`);
}
function chars(t) {
  // ── A (İstanbul, oturuyor) ──
  const brA = 0.5 - 0.5 * Math.cos(t * 2 * Math.PI / 4.2);
  set('Abody', 'transform', `translate(0,${(-2 * brA).toFixed(2)})`);
  const aLook = look(t, 6.28, 6, -16, 0.8);                       // baş: pencere (+6°) → telefon (−16°)
  set('Ahead', 'transform', `rotate(${aLook.toFixed(2)},-10,0)`);
  const aEyesDown = OUT(pr(t, 6.08, 0.18));                       // gözler başı 200 ms önce gider
  face('A', { gx: -0.3 + 0.2 * Math.sin(t * 0.7) * (1 - aEyesDown), gy: -0.5 + 1.3 * aEyesDown, lid: blink(t, [2.2, 4.7, 9.1, 11.0]),
    brow: 0.9 * Math.sin(Math.PI * cl((t - 6.1) / 0.9)) + 0.2 * OUT(pr(t, 7.2, 0.6)), mouth: 0.6 * OUT(pr(t, 7.0, 0.8)) });
  arm('A', [-58, 64], [[-80, 250], [-150, 110]], INOUT(pr(t, 6.3, 0.75)), [-58, 60]);
  // ── B (Berlin, ayakta) ──
  const brB = 0.5 - 0.5 * Math.cos(t * 2 * Math.PI / 3.7 + 1);
  const bUp = OUT(pr(t, 6.5, 0.9));
  set('Bbody', 'transform', `translate(0,${(-22 * bUp - 2 * brB).toFixed(2)})`);
  set('Bhead', 'transform', `rotate(${look(t, 6.45, -18, -12, 0.85).toFixed(2)},-10,0)`);
  const bEyes = OUT(pr(t, 6.3, 0.2));
  face('B', { gx: -0.6, gy: 0.9 - 0.3 * bEyes, lid: blink(t, [1.4, 4.1, 8.3, 10.6]), brow: 0.7 * Math.sin(Math.PI * cl((t - 6.35) / 1.0)), mouth: 0.45 * OUT(pr(t, 7.4, 0.7)), bite: 0 });
  arm('B', [-56, 70], [[-150, 330], [-150, 150]], INOUT(pr(t, 6.6, 0.8)), [-72, 32]);
  // ── Telefonlar (6,0 sn aynı an): 120 ms parlama; yüze mavi ışık; kulaklık ışığı ──
  const on = pr(t, 6.0, 0.12), flash = Math.max(0, 1 - pr(t, 6.12, 0.5)) * on;
  ['A', 'B'].forEach(k => {
    set(k + 'scr', 'opacity', (0.85 * on + 0.15 * flash).toFixed(3)); set(k + 'ui', 'opacity', (on).toFixed(2));
    set(k + 'phoneGlow', 'opacity', (0.42 * on + 0.35 * flash).toFixed(3));
    set(k + 'faceGlow', 'opacity', (0.95 * SOFT(pr(t, 6.25, 0.9))).toFixed(3));
  });
  set('Aled', 'opacity', on ? (0.6 + 0.4 * Math.sin(t * 6)).toFixed(2) : 0);
}
