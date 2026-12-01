(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  let ws = null;
  let token = null;
  let pingTimer = null;
  let wakeLock = null;
  const pressed = new Set();

  function send(obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }

  function setConn(on, text) {
    $('led').classList.toggle('on', on);
    $('conn').textContent = text;
  }

  function connect() {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => {
      send({ type: 'join', token });
      clearInterval(pingTimer);
      pingTimer = setInterval(() => send({ type: 'ping', t: Date.now() }), 2000);
    };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === 'welcome') {
        token = m.token;
        $('swatch').style.background = m.color;
        $('name').textContent = m.name;
        setConn(true, 'Conectado');
        requestWakeLock();
      } else if (m.type === 'full') {
        setConn(false, 'Partida llena (máx. 4)');
        ws.close();
        return;
      } else if (m.type === 'pong') {
        $('lat').textContent = `${Date.now() - m.t} ms`;
      } else if (m.type === 'level' || m.type === 'status') {
        if (m.status === 'esperando') $('msg').textContent = 'Esperando a los demás jugadores…';
        else if (m.status === 'completado') $('msg').textContent = '¡Nivel completado!';
        else if (m.status === 'ganaron') $('msg').textContent = '¡Ganaron!';
        else if (m.status === 'jugando') $('msg').textContent = 'Llave → puerta → todos a la salida';
      }
    };
    ws.onclose = () => {
      clearInterval(pingTimer);
      $('lat').textContent = '';
      if ($('conn').textContent.startsWith('Partida llena')) return;
      setConn(false, 'Reconectando…');
      setTimeout(connect, 1000);
    };
    ws.onerror = () => { try { ws.close(); } catch { /* nada */ } };
  }

  // ---- Botones ----
  function press(key, down) {
    if (down === pressed.has(key)) return;
    if (down) pressed.add(key); else pressed.delete(key);
    send({ type: down ? 'keydown' : 'keyup', key });
    const btn = document.querySelector(`[data-key="${key}"]`);
    if (btn) btn.classList.toggle('down', down);
    if (navigator.vibrate && down) navigator.vibrate(8);
  }

  document.querySelectorAll('.btn').forEach((btn) => {
    const key = btn.dataset.key;
    btn.addEventListener('pointerdown', (e) => { btn.setPointerCapture(e.pointerId); press(key, true); e.preventDefault(); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => btn.addEventListener(t, () => press(key, false)));
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  const KEYMAP = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'jump', ' ': 'jump', a: 'left', d: 'right', w: 'jump' };
  window.addEventListener('keydown', (e) => { const k = KEYMAP[e.key]; if (k && !e.repeat) { press(k, true); e.preventDefault(); } });
  window.addEventListener('keyup', (e) => { const k = KEYMAP[e.key]; if (k) { press(k, false); e.preventDefault(); } });

  // Si la pestaña se oculta se sueltan las teclas (evita que el personaje siga caminando solo)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) [...pressed].forEach((k) => press(k, false));
    else requestWakeLock();
  });

  // ---- Wake Lock (pantalla encendida). Solo funciona con HTTPS o localhost ----
  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch { /* no disponible en http por LAN: usar la app de Expo */ }
  }

  connect();
})();
