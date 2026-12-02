# Pico Park cooperativo (WebSockets + Matter.js + React Native)

Juego cooperativo para 4 jugadores. El **host** corre en la VM dentro de Docker; cada jugador usa su **celular como gamepad**.

```
 celu 1..4 (Expo Go o navegador)  ──ws──►  host (Node + ws + Matter.js)  ──ws──►  pantalla del juego (navegador)
                                                    │
                                                    └─ /metrics ──► Prometheus ──► Grafana      (+ Uptime Kuma vigila /healthz)
```

## Contenido del repo

| Carpeta / archivo | Qué es |
|---|---|
| `host/` | Servidor del juego: `server.js` (HTTP + WebSocket), `game.js` (física, llave, puerta), `levels.js` (2 niveles), `public/` (pantalla y gamepad web), `Dockerfile` |
| `gamepad/` | `App.js` del gamepad en React Native (Expo) con IP manual o QR |
| `docker-compose.yml` | Juego + Node Exporter + Prometheus + Grafana + Uptime Kuma |
| `monitoring/` | Configuración de Prometheus y del datasource de Grafana |
| `BITACORA.md` | Bitácora de comandos, decisiones y problemas (TP 01) |
| `.env.example` | Variables: IP de la VM, jugadores necesarios, clave de Grafana |

## Levantarlo en la VM (con la red de la escuela)

```bash
ssh anana@10.56.31.46

# 1) Git y la carpeta del proyecto
sudo apt install -y git
sudo mkdir -p /opt/proyecto && sudo chown anana:anana /opt/proyecto
git clone URL_DE_TU_REPO /opt/proyecto
cd /opt/proyecto

# 2) Variables
cp .env.example .env          # HOST_IP ya viene con 10.56.31.46; cambialo si la VM tiene otra IP
nano .env

# 3) Todo con un solo comando
docker compose up -d --build
docker compose ps
docker compose logs -f pico-park
```

Direcciones (reemplazá por la IP de la VM):

| Qué | URL |
|---|---|
| Pantalla del juego (se abre en la compu) | `http://10.56.31.46:3000` |
| Gamepad en el navegador del celu (sin Expo) | `http://10.56.31.46:3000/pad` |
| Uptime Kuma | `http://10.56.31.46:3001` |
| Grafana (usuario `admin`, clave `admin` o la del `.env`) | `http://10.56.31.46:3002` |
| Prometheus | `http://10.56.31.46:9091` |

> La VM tiene 1 GiB de RAM y esto corre 5 contenedores. Si va lenta, subila a 2 GiB desde Cockpit (Memoria → editar, con la VM apagada).

## Cómo jugar

1. Al arrancar el servidor, la **terminal muestra sola** las direcciones y un QR (no hace falta ningún comando extra). En Docker se ven con `docker compose logs pico-park`. Abrí la pantalla del juego en un navegador: ocupa toda la ventana y no tiene paneles. Con la tecla **I** aparece (y desaparece) un cuadro con la IP, el QR y el link del gamepad.
2. Cada jugador abre la app **Expo Go** con el gamepad (`gamepad/README.md`), escribe la IP o escanea el QR. Sin app, sirve `/pad` desde el navegador del celu.
3. Cada celu recibe un color y un personaje distinto automáticamente (máximo 4).
4. **Nivel 1:** cruzar el pozo, agarrar la llave de la plataforma, llevarla a la puerta y llegar los 4 a la zona de salida.
5. **Nivel 2:** la llave está arriba de un pilar de 195 px. Un salto no alcanza: hay que empujar la **caja grande** hasta el pilar, subirse y saltar (o apilarse de a 3). Después hay que pasar un muro de 150 px (con la otra caja o apilándose de a 2) y llegar los 4 a la salida.

Los personajes miran hacia donde caminan: el dibujo se da vuelta al ir a la izquierda o a la derecha.

**Para probar sin 4 celulares:** poné `MIN_JUGADORES=1` en `.env` y `docker compose up -d`. En `/pad` también se juega con el teclado (flechas y espacio). Con `NIVEL_INICIAL=2` el juego arranca directo en el nivel 2.

## Cómo cumple la consigna

| Requisito | Dónde |
|---|---|
| Servidor WebSocket que recibe JSON de los controles | `host/server.js` (`ws`, ruta `/ws`) |
| Inputs `keydown` / `keyup` | `{"type":"keydown","key":"left"}` (`left`, `right`, `jump`) |
| Sincronización ≥ 30 FPS | física a 60 Hz, estado enviado a 30 Hz (`SEND_HZ` en `game.js`) |
| 4 jugadores, color y personaje distinto | `slots` en `server.js`, `COLORS`/`NAMES` en `game.js` |
| Manejo de desconexiones | heartbeat cada 10 s + el personaje se conserva 10 s para reconectar con el mismo `token` |
| Sumar fuerzas al empujar cajas | cada jugador aplica `MOVE_FORCE`; caja pesada con roce bajo |
| Jugadores no se atraviesan, se pueden apilar | cuerpos rígidos de Matter.js |
| Solo uno carga la llave; si cae, reaparece | `updateKeyAndDoor()` y `checkFalls()` |
| La puerta no abre sin llave; el nivel termina con los 4 en la salida | `openDoor()` y `checkWin()` |
| Gamepad: D-pad, botón A, LED, IP o QR, wake lock | `gamepad/App.js` (`expo-keep-awake`, `expo-camera`) |
| Monitoreo (Node Exporter, Prometheus, Grafana, Kuma) | `docker-compose.yml`, `monitoring/` |

## Monitoreo

1. **Prometheus** (`:9091` → *Status → Targets*): tienen que figurar `node`, `pico-park` y `prometheus` en estado UP.
2. **Grafana** (`:3002`): el datasource Prometheus ya viene cargado. Importá el dashboard **1860** (*Dashboards → New → Import*, ID `1860`, datasource Prometheus). Muestra CPU, memoria, disco y red de la VM. Necesita salida a internet para descargarlo.
3. **Métricas propias** (`http://IP:3000/metrics`): `pico_players_connected`, `pico_level_current`, `pico_door_open`, `pico_ws_messages_total`, `pico_tick_duration_ms`. Se pueden graficar en un panel nuevo de Grafana.
4. **Uptime Kuma** (`:3001`): creá el usuario administrador y agregá un monitor *HTTP(s)* a `http://pico-park:3000/healthz` (se llega por nombre porque comparten la red de Compose).

## Ajustar la física

Todo está al principio de `host/game.js` (`MOVE_FORCE`, `MAX_SPEED`, `JUMP_SPEED`) y `host/levels.js`.
Un salto sube unos 132 px (calculado con la fórmula de integración de Matter). Las alturas del nivel 2 (pilar de 195 px, muro de 150 px, caja de 84 px) están calculadas con ese valor y se explican en el comentario de `host/levels.js`: si cambiás el salto, ajustá las alturas. Todas las cajas pesan lo mismo (`BOX_MASS`) aunque tengan distinto tamaño.

## Estilo visual

Imita el Pico Park original: fondo blanco, piso y plataformas naranjas con esquinas redondeadas, puerta marrón claro, personajes pastel con orejas, contorno gris y ojos negros. El sprite está en `host/public/host.js` (`SPRITE`, una grilla de 12 x 15 "píxeles") y mira a la derecha; al ir a la izquierda se lee la grilla al revés, así que el dibujo se da vuelta sin hacer una animación. Los colores de cada jugador están en `COLORS` de `host/game.js`.

## Problemas típicos

- **El celu no conecta:** tiene que estar en la misma wifi que la VM. Probá `http://IP:3000` desde el navegador del celu.
- **El QR muestra una IP rara (172.x):** falta `HOST_IP` en `.env`.
- **Puerto ocupado:** cambiá el primer número en `ports:` del compose.
- **Ver errores del juego:** `docker compose logs pico-park`.
- **Empezar de cero:** `docker compose down -v` (borra también los datos de Grafana y Kuma).

## Estado de la verificación

Revisado con chequeo de sintaxis, validación de los YAML/JSON, cálculo de las alturas de salto y una prueba del protocolo de red (4 jugadores, sala llena, reconexión con token, métricas, QR) hecha con la física reemplazada por un stub. **La física con Matter.js real, el build de Docker y la app de Expo todavía no se corrieron de punta a punta**: hay que probarlos en la VM y con un celu. Si algo se siente raro (saltos, cajas), los números a tocar están arriba.
