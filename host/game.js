'use strict';

/*
 * Lógica del juego: física (Matter.js), jugadores, llave, puerta y niveles.
 * No sabe nada de red: server.js le pasa inputs y recibe los estados por callbacks.
 */

const Matter = require('matter-js');
const { LEVELS, W, H } = require('./levels');

const { Engine, Bodies, Body, Composite, Query } = Matter;

// ---- Constantes de ajuste (tocá acá si el juego se siente raro) -------------
const TICK_HZ = 60;                                   // pasos de física por segundo
const SEND_HZ = Math.min(60, Math.max(30, Number(process.env.SEND_HZ) || 30)); // estados por segundo (mínimo pedido: 30)
const SEND_EVERY = Math.round(TICK_HZ / SEND_HZ);
const MIN_PLAYERS = Math.max(1, Number(process.env.MIN_JUGADORES) || 4); // jugadores necesarios para ganar
const PLAYER = { w: 36, h: 45 };
const MOVE_FORCE = 0.003;   // fuerza horizontal de cada jugador (se suma al empujar cajas)
const MAX_SPEED = 4.5;      // px por paso
const JUMP_SPEED = 8.7;     // sube ~132 px
const MAX_FALL = 16;
const BOX_MASS = 10.8;      // todas las cajas pesan igual (la de 60x60 original), sean grandes o chicas
const KEY_PICKUP_RADIUS = 40;
const NEXT_LEVEL_DELAY_MS = 3500;
const RESTART_DELAY_MS = 7000;

// Colores pastel como el Pico Park original
const COLORS = ['#f46f6f', '#69aef8', '#8fe574', '#fbe96a'];
const NAMES = ['Rojo', 'Azul', 'Verde', 'Amarillo'];

const r1 = (n) => Math.round(n * 10) / 10;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

class Game {
  constructor() {
    this.engine = Engine.create({ gravity: { x: 0, y: 1 } });
    this.players = new Map(); // slot -> jugador
    this.tickCount = 0;
    this.status = 'esperando';
    this.levelIndex = 0;
    this.onState = () => {};
    this.onLevel = () => {};
    this.onStatus = () => {};
    // NIVEL_INICIAL=2 sirve para probar directo el nivel 2
    const start = Math.min(LEVELS.length, Math.max(1, Number(process.env.NIVEL_INICIAL) || 1)) - 1;
    this.loadLevel(start);
  }

  get level() {
    return LEVELS[this.levelIndex];
  }

  // ---- Niveles -------------------------------------------------------------
  loadLevel(index) {
    this.levelIndex = index;
    const L = LEVELS[index];
    const world = this.engine.world;
    Composite.clear(world, false);

    const wallOpts = { isStatic: true, friction: 0, label: 'wall' };
    Composite.add(world, [
      Bodies.rectangle(-25, H / 2, 50, H * 3, wallOpts),
      Bodies.rectangle(W + 25, H / 2, 50, H * 3, wallOpts),
    ]);

    for (const s of L.statics) {
      Composite.add(
        world,
        Bodies.rectangle(s.x + s.w / 2, s.y + s.h / 2, s.w, s.h, { isStatic: true, friction: 0.05, label: 'static' })
      );
    }

    this.boxes = L.boxes.map((b) => {
      const body = Bodies.rectangle(b.x + b.w / 2, b.y + b.h / 2, b.w, b.h, {
        density: BOX_MASS / (b.w * b.h), // misma masa sin importar el tamaño: un jugador la mueve lento, varios más rápido
        friction: 0.05,
        frictionStatic: 0.05,
        frictionAir: 0.05,
        restitution: 0,
        inertia: Infinity,     // no vuelca
        label: 'box',
      });
      body.boxInfo = { w: b.w, h: b.h, home: { x: b.x + b.w / 2, y: b.y + b.h / 2 } };
      Composite.add(world, body);
      return body;
    });

    const d = L.doorBlock;
    this.doorBody = Bodies.rectangle(d.x + d.w / 2, d.y + d.h / 2, d.w, d.h, { isStatic: true, label: 'door' });
    Composite.add(world, this.doorBody);

    this.doorOpen = false;
    this.completed = false;
    this.completedAt = 0;
    this.key = { x: L.key.x, y: L.key.y, holder: null };

    for (const p of this.players.values()) {
      Composite.add(world, p.body);
      this.placePlayer(p);
    }
    this.refreshStatus();
    this.onLevel(this.levelPayload());
  }

  // ---- Jugadores -----------------------------------------------------------
  addPlayer(slot) {
    const body = Bodies.rectangle(0, 0, PLAYER.w, PLAYER.h, {
      chamfer: { radius: 5 },
      inertia: Infinity,       // no rota
      density: 0.001,
      friction: 0,
      frictionStatic: 0,
      frictionAir: 0,
      restitution: 0,
      label: 'player',
    });
    const p = {
      slot,
      name: NAMES[slot],
      color: COLORS[slot],
      body,
      keys: { left: false, right: false, jump: false },
      jumpReady: true,
      facing: 1, // 1 = mira a la derecha, -1 = a la izquierda (el host da vuelta el dibujo)
      connected: true,
      grounded: false,
    };
    this.players.set(slot, p);
    Composite.add(this.engine.world, body);
    this.placePlayer(p);
    this.refreshStatus();
    return p;
  }

  removePlayer(slot) {
    const p = this.players.get(slot);
    if (!p) return;
    if (this.key.holder === slot) this.resetKey();
    Composite.remove(this.engine.world, p.body);
    this.players.delete(slot);
    this.refreshStatus();
  }

  setConnected(slot, connected) {
    const p = this.players.get(slot);
    if (!p) return;
    p.connected = connected;
    if (!connected) {
      p.keys = { left: false, right: false, jump: false };
      p.jumpReady = true;
      if (this.key.holder === slot) this.resetKey();
    }
    this.refreshStatus();
  }

  setKey(slot, key, down) {
    const p = this.players.get(slot);
    if (p && key in p.keys) p.keys[key] = !!down;
  }

  placePlayer(p) {
    const sp = this.level.spawns[p.slot % this.level.spawns.length];
    Body.setPosition(p.body, { x: sp.x, y: sp.y });
    Body.setVelocity(p.body, { x: 0, y: 0 });
    Body.setAngle(p.body, 0);
    Body.setAngularVelocity(p.body, 0);
  }

  connectedCount() {
    let n = 0;
    for (const p of this.players.values()) if (p.connected) n++;
    return n;
  }

  // ---- Estado general ------------------------------------------------------
  computeStatus() {
    if (this.completed) return this.levelIndex === LEVELS.length - 1 ? 'ganaron' : 'completado';
    return this.connectedCount() < MIN_PLAYERS ? 'esperando' : 'jugando';
  }

  refreshStatus() {
    const s = this.computeStatus();
    if (s !== this.status) {
      this.status = s;
      this.onStatus(s);
    }
  }

  // ---- Llave y puerta ------------------------------------------------------
  resetKey() {
    const k = this.level.key;
    this.key = { x: k.x, y: k.y, holder: null };
  }

  openDoor() {
    if (this.doorOpen) return;
    this.doorOpen = true;
    Composite.remove(this.engine.world, this.doorBody);
    this.key.holder = null; // la llave se usa
  }

  updateKeyAndDoor() {
    if (this.doorOpen) return;
    const L = this.level;
    const key = this.key;

    if (key.holder === null) {
      for (const p of this.players.values()) {
        if (p.connected && dist(p.body.position, key) < KEY_PICKUP_RADIUS) {
          key.holder = p.slot; // solo un jugador puede cargarla
          break;
        }
      }
    }

    if (key.holder !== null) {
      const hp = this.players.get(key.holder);
      if (!hp) {
        this.resetKey();
        return;
      }
      key.x = hp.body.position.x;
      key.y = hp.body.position.y - 34;
      const doorCenter = { x: L.doorBlock.x + L.doorBlock.w / 2, y: L.doorBlock.y + L.doorBlock.h / 2 };
      if (dist(hp.body.position, doorCenter) < L.doorOpenRange) this.openDoor();
    }
  }

  checkFalls() {
    for (const p of this.players.values()) {
      if (p.body.position.y > H + 80) {
        if (this.key.holder === p.slot) this.resetKey(); // la llave reaparece
        this.placePlayer(p);
      }
    }
    for (const b of this.boxes) {
      if (b.position.y > H + 100) {
        Body.setPosition(b, b.boxInfo.home);
        Body.setVelocity(b, { x: 0, y: 0 });
      }
    }
  }

  checkWin() {
    if (!this.doorOpen || this.completed) return;
    const active = [...this.players.values()].filter((p) => p.connected);
    if (active.length < MIN_PLAYERS) return;
    const e = this.level.exit;
    const inside = (p) =>
      p.body.position.x >= e.x && p.body.position.x <= e.x + e.w &&
      p.body.position.y >= e.y && p.body.position.y <= e.y + e.h + 20;
    if (active.every(inside)) {
      this.completed = true;
      this.completedAt = Date.now();
      this.refreshStatus();
    }
  }

  // ---- Física e inputs -----------------------------------------------------
  isGrounded(body, bodies) {
    const x = body.position.x;
    const feetY = body.position.y + PLAYER.h / 2;
    const region = {
      min: { x: x - PLAYER.w / 2 + 3, y: feetY },
      max: { x: x + PLAYER.w / 2 - 3, y: feetY + 4 },
    };
    return Query.region(bodies, region).some((o) => o !== body && !o.isSensor);
  }

  applyInput(p, bodies) {
    const b = p.body;
    const dir = (p.keys.right ? 1 : 0) - (p.keys.left ? 1 : 0);
    if (dir !== 0) p.facing = dir;
    const grounded = this.isGrounded(b, bodies);
    p.grounded = grounded;

    if (dir !== 0) {
      Body.applyForce(b, b.position, { x: dir * MOVE_FORCE * (grounded ? 1 : 0.7), y: 0 });
    } else {
      const f = grounded ? 0.75 : 0.97;
      Body.setVelocity(b, { x: b.velocity.x * f, y: b.velocity.y });
    }

    if (Math.abs(b.velocity.x) > MAX_SPEED) {
      Body.setVelocity(b, { x: Math.sign(b.velocity.x) * MAX_SPEED, y: b.velocity.y });
    }
    if (b.velocity.y > MAX_FALL) {
      Body.setVelocity(b, { x: b.velocity.x, y: MAX_FALL });
    }

    if (p.keys.jump) {
      if (grounded && p.jumpReady && b.velocity.y > -1) {
        Body.setVelocity(b, { x: b.velocity.x, y: -JUMP_SPEED });
        p.jumpReady = false; // hay que soltar el botón para volver a saltar
      }
    } else {
      p.jumpReady = true;
    }
  }

  tick() {
    this.tickCount++;
    const bodies = Composite.allBodies(this.engine.world);
    for (const p of this.players.values()) this.applyInput(p, bodies);

    Engine.update(this.engine, 1000 / TICK_HZ);

    this.updateKeyAndDoor();
    this.checkFalls();
    this.checkWin();
    this.refreshStatus();

    if (this.completed) {
      const last = this.levelIndex === LEVELS.length - 1;
      const wait = last ? RESTART_DELAY_MS : NEXT_LEVEL_DELAY_MS;
      if (Date.now() - this.completedAt > wait) this.loadLevel(last ? 0 : this.levelIndex + 1);
    }

    if (this.tickCount % SEND_EVERY === 0) this.onState(this.statePayload());
  }

  // ---- Mensajes hacia los clientes ----------------------------------------
  levelPayload() {
    const L = this.level;
    return {
      type: 'level',
      index: this.levelIndex,
      total: LEVELS.length,
      name: L.name,
      w: W,
      h: H,
      statics: L.statics,
      exit: L.exit,
      doorBlock: L.doorBlock,
      status: this.status,
      min: MIN_PLAYERS,
    };
  }

  statePayload() {
    return {
      type: 'state',
      t: Date.now(),
      level: this.levelIndex,
      status: this.status,
      min: MIN_PLAYERS,
      connected: this.connectedCount(),
      doorOpen: this.doorOpen,
      key: { x: r1(this.key.x), y: r1(this.key.y), holder: this.key.holder },
      boxes: this.boxes.map((b, i) => ({ id: i, x: r1(b.position.x), y: r1(b.position.y), w: b.boxInfo.w, h: b.boxInfo.h })),
      players: [...this.players.values()].map((p) => ({
        id: p.slot,
        name: p.name,
        color: p.color,
        x: r1(p.body.position.x),
        y: r1(p.body.position.y),
        f: p.facing,
        connected: p.connected,
      })),
    };
  }
}

module.exports = { Game, MIN_PLAYERS, MAX_PLAYERS: 4, COLORS, NAMES, PLAYER };
