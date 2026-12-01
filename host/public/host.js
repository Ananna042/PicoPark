(() => {
  'use strict';

  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');
  const $ = (id) => document.getElementById(id);

  let level = null;
  let state = null;
  let connected = false;
  let ws;
  let bannerUntil = 0; // hasta cuándo se muestra el cartel grande "NIVEL N"

  // posiciones suavizadas para dibujar (el servidor manda 30 veces por segundo)
  const view = { players: new Map(), boxes: new Map(), key: null };

  // ---- Paleta tomada de las capturas del Pico Park original ----
  const ORANGE = '#ff8c4a';      // piso y plataformas
  const ORANGE_TEXT = '#ff7f3f';
  const OUTLINE = '#7f8091';     // contorno gris de los personajes
  const DOOR = '#cfa57a';        // puerta marrón claro
  const DOOR_DARK = '#9a7249';
  const FONT = '"Courier New", Courier, monospace';

  // Personaje de 12 x 15 "píxeles" (cada uno se dibuja de 3 x 3).
  // O = contorno, B = color del jugador, E = ojo, W = mancha blanca del pie.
  // Está dibujado mirando a la DERECHA (ojos corridos hacia ese lado); al ir a la izquierda se da vuelta.
  const SPRITE = [
    '.OO......OO.',
    '.OBO....OBO.',
    'OOBBOOOOBBOO',
    'OBBBBBBBBBBO',
    'OBBBBBBBBBBO',
    'OBBBEEBBEEBO',
    'OBBBEEBBEEBO',
    'OBBBBBBBBBBO',
    'OOBBBBBBBBOO',
    '.OOBBBBBBOO.',
    '..OBBBBBBO..',
    '..OBBBBBBO..',
    '..OBBBBBBO..',
    '..OWBBBBBO..',
    '..OOOOOOOO..',
  ];
  const PX = 3;
  const SPRITE_W = 12 * PX;
  const SPRITE_H = SPRITE.length * PX; // 45 = alto de la caja de colisión

  const STATUS_TEXT = {
    esperando: (s) => `Esperando jugadores (${s.connected}/${s.min})`,
    jugando: () => 'Llave → puerta → ¡todos a la salida!',
    completado: () => '¡Nivel completado!',
    ganaron: () => '¡Ganaron el juego! Reiniciando…',
  };

  function setBanner(text) { $('banner').textContent = text; }

  function refreshHud() {
    if (level) $('levelName').textContent = level.name;
    if (!state) return;
    $('count').textContent = `(${state.connected}/${state.min})`;
    const ul = $('players');
    ul.innerHTML = '';
    for (const p of state.players) {
      const li = document.createElement('li');
      if (!p.connected) li.className = 'off';
      li.innerHTML = `<span class="dot" style="background:${p.color}"></span>${p.name}${p.connected ? '' : ' (reconectando…)'}`;
      ul.appendChild(li);
    }
    const fn = STATUS_TEXT[state.status];
    if (connected) setBanner(fn ? fn(state) : state.status);
  }

  function connect() {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => {
      connected = true;
      ws.send(JSON.stringify({ type: 'host' }));
    };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === 'level') {
        level = m; view.boxes.clear(); view.key = null; bannerUntil = Date.now() + 2800; refreshHud();
      } else if (m.type === 'state') { state = m; refreshHud(); }
    };
    ws.onclose = () => {
      connected = false;
      setBanner('Reconectando con el servidor…');
      setTimeout(connect, 1000);
    };
    ws.onerror = () => { try { ws.close(); } catch { /* nada */ } };
  }

  // ---- Datos para unirse ----
  fetch('/api/info').then((r) => r.json()).then((info) => {
    const u = info.urls[0];
    $('connect').textContent = u.connect;
    $('pad').textContent = u.pad;
    const qr = $('qr');
    qr.src = `/qr.svg?text=${encodeURIComponent(u.connect)}`;
    qr.hidden = false;
  }).catch(() => {});

  // ---- Dibujo ----
  function smooth(map, id, x, y) {
    let v = map.get(id);
    if (!v || Math.hypot(v.x - x, v.y - y) > 150) { v = { x, y }; map.set(id, v); }
    v.x += (x - v.x) * 0.5;
    v.y += (y - v.y) * 0.5;
    return v;
  }

  // Rectángulo con esquinas redondeadas; r = [arribaIzq, arribaDer, abajoDer, abajoIzq]
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r[0], y);
    ctx.lineTo(x + w - r[1], y); ctx.quadraticCurveTo(x + w, y, x + w, y + r[1]);
    ctx.lineTo(x + w, y + h - r[2]); ctx.quadraticCurveTo(x + w, y + h, x + w - r[2], y + h);
    ctx.lineTo(x + r[3], y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r[3]);
    ctx.lineTo(x, y + r[0]); ctx.quadraticCurveTo(x, y, x + r[0], y);
    ctx.closePath();
  }

  function drawPlayer(cx, cy, color, face, alpha) {
    const left = Math.round(cx - SPRITE_W / 2);
    const top = Math.round(cy + SPRITE_H / 2 - SPRITE_H);
    ctx.globalAlpha = alpha;
    for (let r = 0; r < SPRITE.length; r++) {
      for (let c = 0; c < 12; c++) {
        // mirando a la izquierda se lee la fila al revés: el dibujo se da vuelta
        const ch = SPRITE[r][face < 0 ? 11 - c : c];
        if (ch === '.') continue;
        ctx.fillStyle = ch === 'O' ? OUTLINE : ch === 'E' ? '#111' : ch === 'W' ? '#fff' : color;
        ctx.fillRect(left + c * PX, top + r * PX, PX, PX);
      }
    }
    ctx.globalAlpha = 1;
    return top;
  }

  function drawKey(x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#ffd84a';
    ctx.strokeStyle = '#b98a00';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, -7, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, -7, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd84a';
    ctx.fillRect(-2, 1, 4, 16); ctx.strokeRect(-2, 1, 4, 16);
    ctx.fillRect(2, 9, 7, 4); ctx.strokeRect(2, 9, 7, 4);
    ctx.fillRect(2, 14, 5, 3); ctx.strokeRect(2, 14, 5, 3);
    ctx.restore();
  }

  function drawDoor(e, open) {
    // la salida es una puerta: tenue mientras está cerrada, sólida cuando se abre
    ctx.globalAlpha = open ? 1 : 0.4;
    ctx.fillStyle = DOOR;
    rr(e.x, e.y, e.w, e.h, [46, 46, 0, 0]);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = DOOR_DARK;
    if (!open) ctx.setLineDash([9, 6]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#111';
    ctx.fillRect(e.x + e.w - 26, e.y + e.h / 2 + 6, 7, 7); // picaporte
  }

  function drawLevelBanner() {
    const left = bannerUntil - Date.now();
    if (left <= 0 || !level) return;
    ctx.save();
    ctx.globalAlpha = Math.min(1, left / 600);
    ctx.fillStyle = ORANGE_TEXT;
    ctx.textAlign = 'center';
    ctx.font = `bold 68px ${FONT}`;
    ctx.fillText(`NIVEL ${level.index + 1}`, level.w / 2, 130);
    ctx.font = `bold 24px ${FONT}`;
    ctx.fillText(level.name.replace(/^Nivel \d+ · /, '').toUpperCase(), level.w / 2, 168);
    ctx.restore();
  }

  function draw() {
    requestAnimationFrame(draw);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!level) return;

    const open = !!(state && state.doorOpen);

    // salida (puerta)
    const e = level.exit;
    drawDoor(e, open);
    ctx.fillStyle = ORANGE_TEXT; ctx.font = `bold 16px ${FONT}`; ctx.textAlign = 'center';
    ctx.fillText('SALIDA', e.x + e.w / 2, e.y - 10);

    // piso y plataformas: naranja liso con esquinas redondeadas (sin redondear contra los bordes del mundo)
    ctx.fillStyle = ORANGE;
    for (const s of level.statics) {
      const R = 10;
      rr(s.x, s.y, s.w, s.h, [
        s.x <= 0 ? 0 : R,
        s.x + s.w >= level.w ? 0 : R,
        s.x + s.w >= level.w || s.y + s.h >= level.h ? 0 : R,
        s.x <= 0 || s.y + s.h >= level.h ? 0 : R,
      ]);
      ctx.fill();
    }

    // puerta cerrada (candado) que bloquea el paso
    if (!open) {
      const d = level.doorBlock;
      ctx.fillStyle = DOOR; ctx.strokeStyle = DOOR_DARK; ctx.lineWidth = 3;
      rr(d.x, d.y, d.w, d.h, [7, 7, 0, 0]); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(d.x + d.w / 2, d.y + d.h / 2, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(d.x + d.w / 2 - 1, d.y + d.h / 2, 2, 8);
    }

    drawLevelBanner();
    if (!state) return;

    // llave suelta
    if (!open && state.key.holder === null) {
      const k = view.key || (view.key = { x: state.key.x, y: state.key.y });
      k.x = state.key.x; k.y = state.key.y + Math.sin(Date.now() / 300) * 3;
      drawKey(k.x, k.y);
    }

    // cajas
    for (const b of state.boxes) {
      const v = smooth(view.boxes, b.id, b.x, b.y);
      const x = v.x - b.w / 2, y = v.y - b.h / 2;
      ctx.fillStyle = '#e8b985'; rr(x, y, b.w, b.h, [8, 8, 8, 8]); ctx.fill();
      ctx.strokeStyle = '#a8763f'; ctx.lineWidth = 4; ctx.stroke();
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x + 10, y + 10); ctx.lineTo(x + b.w - 10, y + b.h - 10);
      ctx.moveTo(x + b.w - 10, y + 10); ctx.lineTo(x + 10, y + b.h - 10);
      ctx.stroke();
    }

    // jugadores
    for (const p of state.players) {
      const v = smooth(view.players, p.id, p.x, p.y);
      const top = drawPlayer(v.x, v.y, p.color, p.f || 1, p.connected ? 1 : 0.35);
      ctx.fillStyle = '#555a6e'; ctx.font = `bold 12px ${FONT}`; ctx.textAlign = 'center';
      ctx.fillText(p.name, v.x, top - 6);
      if (state.key.holder === p.id && !open) drawKey(v.x, top - 24);
    }
  }

  connect();
  requestAnimationFrame(draw);
})();
