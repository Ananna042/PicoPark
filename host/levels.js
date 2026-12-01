'use strict';

/*
 * Definición de niveles. Todo en píxeles, sobre un mundo de 1280 x 720.
 * Los rectángulos se dan con la esquina superior izquierda: { x, y, w, h }.
 *
 * Alturas que importan (con JUMP_SPEED = 8.7 en game.js, un salto sube ~132 px):
 *   un jugador mide 45 px de alto, la caja grande mide 84 px.
 *
 * Nivel 2:
 *   - Pilar de la llave: 195 px sobre el piso.
 *       sin ayuda             132        -> no llega
 *       2 jugadores apilados  45+132 = 177 -> no llega
 *       caja grande + salto   84+132 = 216 -> LLEGA (margen 21 px)
 *       3 jugadores apilados  90+132 = 222 -> LLEGA (alternativa sin caja)
 *   - Muro hacia la salida: 150 px.
 *       sin ayuda             132        -> no pasa
 *       2 jugadores apilados  45+132 = 177 -> pasa
 *       caja grande + salto   84+132 = 216 -> pasa
 * Hay DOS cajas para que nadie se quede trabado: una cerca del pilar y otra cerca del muro.
 * Si cambiás la física (JUMP_SPEED, gravedad) ajustá estas alturas.
 */

const W = 1280;
const H = 720;
const FLOOR = 640; // y de la superficie del piso

// Salida: zona de 150 px de ancho para que entren los 4 (cada jugador mide 34 px).
const EXIT = { x: 1100, y: 540, w: 150, h: 100 };
// Puerta cerrada (sólida) justo antes de la zona de salida.
const DOOR_BLOCK = { x: 1088, y: 520, w: 14, h: 120 };

const BIG = 84; // lado de la caja grande

const LEVELS = [
  {
    name: 'Nivel 1 · La llave y la puerta',
    statics: [
      { x: 0, y: FLOOR, w: 520, h: 80 },     // piso izquierdo
      { x: 660, y: FLOOR, w: 620, h: 80 },   // piso derecho (hay un pozo de 140 px en el medio)
      { x: 300, y: 550, w: 140, h: 20 },     // plataforma de la llave (90 px sobre el piso)
    ],
    boxes: [{ x: 820, y: FLOOR - 60, w: 60, h: 60 }],
    key: { x: 370, y: 515 },
    spawns: [
      { x: 50, y: 600 }, { x: 100, y: 600 }, { x: 150, y: 600 }, { x: 200, y: 600 },
    ],
    exit: EXIT,
    doorBlock: DOOR_BLOCK,
    doorOpenRange: 110,
  },
  {
    name: 'Nivel 2 · La torre',
    statics: [
      { x: 0, y: FLOOR, w: 1280, h: 80 },          // piso completo
      { x: 0, y: FLOOR - 195, w: 200, h: 215 },    // pilar de la llave (sólido, apoyado en el piso)
      { x: 740, y: FLOOR - 150, w: 30, h: 170 },   // muro hacia la salida
    ],
    boxes: [
      { x: 260, y: FLOOR - BIG, w: BIG, h: BIG },  // caja A: para subir al pilar
      { x: 610, y: FLOOR - BIG, w: BIG, h: BIG },  // caja B: para pasar el muro
    ],
    key: { x: 100, y: FLOOR - 195 - 35 },
    spawns: [
      { x: 440, y: 600 }, { x: 480, y: 600 }, { x: 520, y: 600 }, { x: 560, y: 600 },
    ],
    exit: EXIT,
    doorBlock: DOOR_BLOCK,
    doorOpenRange: 110,
  },
];

module.exports = { LEVELS, W, H, FLOOR };
