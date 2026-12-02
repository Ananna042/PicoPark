'use strict';

/*
 * Servidor del host: HTTP (página del juego, /pad, QR, métricas) + WebSocket (/ws).
 * Protocolo (JSON):
 *   cliente -> servidor
 *     {type:'host'}                         la pantalla del juego se registra
 *     {type:'join', token?}                 un gamepad pide entrar (token para reconectar)
 *     {type:'keydown'|'keyup', key}         key: 'left' | 'right' | 'jump'
 *     {type:'ping', t}                      medir latencia
 *   servidor -> cliente
 *     {type:'welcome', id, name, color, token}, {type:'full'}, {type:'pong', t}
 *     {type:'level', ...}, {type:'status', status}, {type:'state', ...} (este último solo al host)
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');
const { Game, MIN_PLAYERS, MAX_PLAYERS } = require('./game');

const PORT = Number(process.env.PORT) || 3000;
const GRACE_MS = 10000; // tiempo para que un gamepad vuelva antes de borrar su personaje
const PUBLIC = path.join(__dirname, 'public');
const VALID_KEYS = new Set(['left', 'right', 'jump']);

const metrics = { messages: 0, connections: 0, tickMs: 0 };
const hosts = new Set();
const slots = new Array(MAX_PLAYERS).fill(null); // { token, ws, timer }

const game = new Game();

// ---- Utilidades -------------------------------------------------------------
function getUrls() {
  const ips = [];
  if (process.env.HOST_IP && process.env.HOST_IP.trim()) {
    ips.push(process.env.HOST_IP.trim());
  } else {
    for (const list of Object.values(os.networkInterfaces())) {
      for (const i of list || []) {
        if ((i.family === 'IPv4' || i.family === 4) && !i.internal) ips.push(i.address);
      }
    }
  }
  if (!ips.length) ips.push('localhost');
  return ips.map((ip) => ({
    ip,
    connect: `${ip}:${PORT}`,
    pad: `http://${ip}:${PORT}/pad`,
    host: `http://${ip}:${PORT}/`,
  }));
}

function newToken() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function send(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function broadcast(obj, onlyHosts) {
  const data = JSON.stringify(obj);
  const targets = onlyHosts ? hosts : new Set(wss.clients);
  for (const ws of targets) if (ws.readyState === 1) ws.send(data);
}

function metricsText() {
  const lines = [];
  const m = (name, help, type, value) => lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`, `${name} ${value}`);
  m('pico_players_connected', 'Jugadores (gamepads) conectados', 'gauge', game.connectedCount());
  m('pico_hosts_connected', 'Pantallas de juego conectadas', 'gauge', hosts.size);
  m('pico_level_current', 'Nivel actual (empieza en 1)', 'gauge', game.levelIndex + 1);
  m('pico_door_open', '1 si la puerta del nivel esta abierta', 'gauge', game.doorOpen ? 1 : 0);
  m('pico_ws_messages_total', 'Mensajes WebSocket recibidos', 'counter', metrics.messages);
  m('pico_ws_connections_total', 'Conexiones WebSocket aceptadas', 'counter', metrics.connections);
  m('pico_tick_duration_ms', 'Duracion media (suavizada) de un paso de fisica en ms', 'gauge', metrics.tickMs.toFixed(3));
  m('pico_uptime_seconds', 'Segundos desde que arranco el servidor', 'gauge', Math.round(process.uptime()));
  return lines.join('\n') + '\n';
}

// ---- HTTP -------------------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function serveStatic(res, pathname) {
  if (pathname === '/') pathname = '/index.html';
  if (pathname === '/pad') pathname = '/pad.html';
  const file = path.normalize(path.join(PUBLIC, pathname));
  if (!file.startsWith(PUBLIC + path.sep)) {
    res.writeHead(403).end('Prohibido');
    return;
  }
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('No encontrado');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
    return;
  }
  if (url.pathname === '/metrics') {
    res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' }).end(metricsText());
    return;
  }
  if (url.pathname === '/api/info') {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({ urls: getUrls(), port: PORT, min: MIN_PLAYERS, max: MAX_PLAYERS })
    );
    return;
  }
  if (url.pathname === '/qr.svg') {
    const text = (url.searchParams.get('text') || '').slice(0, 200);
    if (!/^[A-Za-z0-9.:/_-]+$/.test(text)) {
      res.writeHead(400).end('texto invalido');
      return;
    }
    QRCode.toString(text, { type: 'svg', margin: 1, width: 220 })
      .then((svg) => res.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(svg))
      .catch(() => res.writeHead(500).end('error'));
    return;
  }
  serveStatic(res, url.pathname);
});

// ---- WebSocket --------------------------------------------------------------
const wss = new WebSocketServer({ server, path: '/ws' });

function attachPlayer(ws, msg) {
  // 1) ¿vuelve alguien que se había desconectado?
  if (msg.token) {
    const idx = slots.findIndex((s) => s && s.token === msg.token);
    if (idx !== -1) {
      const s = slots[idx];
      if (s.ws && s.ws !== ws) {
        s.ws.slot = null;
        s.ws.terminate();
      }
      clearTimeout(s.timer);
      s.ws = ws;
      ws.slot = idx;
      game.setConnected(idx, true);
      return idx;
    }
  }
  // 2) lugar libre
  const free = slots.findIndex((s) => s === null);
  if (free === -1) return -1;
  slots[free] = { token: newToken(), ws, timer: null };
  ws.slot = free;
  game.addPlayer(free);
  return free;
}

function handleMessage(ws, msg) {
  switch (msg.type) {
    case 'host':
      hosts.add(ws);
      ws.role = 'host';
      send(ws, game.levelPayload());
      send(ws, game.statePayload());
      break;

    case 'join': {
      const slot = attachPlayer(ws, msg);
      if (slot === -1) {
        send(ws, { type: 'full' });
        return;
      }
      ws.role = 'pad';
      const p = game.players.get(slot);
      send(ws, { type: 'welcome', id: slot, name: p.name, color: p.color, token: slots[slot].token });
      send(ws, game.levelPayload());
      console.log(`[join] ${p.name} (slot ${slot}) conectado. Jugadores: ${game.connectedCount()}`);
      break;
    }

    case 'keydown':
    case 'keyup':
      if (ws.slot != null && VALID_KEYS.has(msg.key)) game.setKey(ws.slot, msg.key, msg.type === 'keydown');
      break;

    case 'ping':
      send(ws, { type: 'pong', t: msg.t });
      break;

    default:
      break;
  }
}

wss.on('connection', (ws) => {
  metrics.connections++;
  ws.isAlive = true;
  ws.slot = null;
  ws.role = null;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('error', () => {});

  ws.on('message', (data) => {
    metrics.messages++;
    let msg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (msg && typeof msg.type === 'string') handleMessage(ws, msg);
  });

  ws.on('close', () => {
    hosts.delete(ws);
    const slot = ws.slot;
    if (slot == null || !slots[slot] || slots[slot].ws !== ws) return;
    game.setConnected(slot, false); // suelta todas las teclas
    slots[slot].ws = null;
    console.log(`[leave] slot ${slot} desconectado, espera ${GRACE_MS / 1000}s para volver`);
    slots[slot].timer = setTimeout(() => {
      game.removePlayer(slot);
      slots[slot] = null;
      console.log(`[remove] slot ${slot} liberado`);
    }, GRACE_MS);
  });
});

// Detecta conexiones muertas (celu que se quedó sin wifi sin cerrar el socket)
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 10000);

// ---- Bucle del juego ---------------------------------------------------------
game.onState = (payload) => broadcast(payload, true);
game.onLevel = (payload) => broadcast(payload, false);
game.onStatus = (status) => broadcast({ type: 'status', status, level: game.levelIndex }, false);

const loop = setInterval(() => {
  const t0 = process.hrtime.bigint();
  game.tick();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  metrics.tickMs = metrics.tickMs * 0.95 + ms * 0.05;
}, 1000 / 60);

// Datos para unirse, impresos solos al arrancar (en Docker: `docker compose logs pico-park`)
async function printJoinInfo() {
  const urls = getUrls();
  const u = urls[0];
  const line = '─'.repeat(64);
  console.log(`\n${line}`);
  console.log(`  PICO PARK listo · puerto ${PORT} · jugadores necesarios: ${MIN_PLAYERS}`);
  console.log(line);
  console.log(`  Pantalla del juego (abrir en la compu):   ${u.host}`);
  console.log(`  Gamepad en el navegador del celu:         ${u.pad}`);
  console.log(`  IP para la app del gamepad (Expo):        ${u.connect}`);
  for (const extra of urls.slice(1)) console.log(`  (otra IP de esta máquina:                 ${extra.connect})`);
  if (!process.env.HOST_IP && /^172\./.test(u.ip)) {
    console.log('  AVISO: parece una IP interna de Docker. Poné HOST_IP en el archivo .env con la IP real de la VM.');
  }
  try {
    const qr = await QRCode.toString(u.connect, { type: 'terminal', small: true });
    console.log('\n  QR para la app (botón "Escanear código QR"):\n');
    console.log(qr.split('\n').map((l) => '  ' + l).join('\n'));
  } catch {
    /* sin QR en la terminal: la IP de arriba alcanza */
  }
  console.log(`  En la pantalla del juego, la tecla I muestra estos datos y el QR.`);
  console.log(`${line}\n`);
}

server.listen(PORT, '0.0.0.0', () => {
  printJoinInfo();
});

function shutdown() {
  clearInterval(loop);
  clearInterval(heartbeat);
  for (const ws of wss.clients) ws.terminate();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
