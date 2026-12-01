# Gamepad (React Native + Expo Go)

Convierte el celular en un control: D-pad izquierda/derecha, botón **A** (salto), LED de conexión,
pantalla siempre encendida (wake lock) y emparejamiento por **IP manual o QR**.

## Cómo armarlo (una sola vez, en tu PC)

```bash
npx create-expo-app@latest gamepad-app --template blank
cd gamepad-app
npx expo install expo-camera expo-keep-awake
```

Después **reemplazá** el `App.js` de esa carpeta por el `App.js` de este directorio y arrancá:

```bash
npx expo start
```

Escaneá el QR de Expo con la app **Expo Go** del celular.
(`npx expo install` elige las versiones que corresponden a tu SDK de Expo, por eso no va un `package.json` fijo acá.)

Opcional: en `app.json` poné `"orientation": "landscape"` para que el control quede horizontal.

## Cómo se conecta

1. El juego (host) muestra su IP y un QR (por ejemplo `10.56.31.46:3000`).
2. En el gamepad: escribí la IP o tocá **Escanear código QR**.
3. Handshake por WebSocket (`ws://IP:3000/ws`): el host crea un personaje con color propio.
4. El celu manda `keydown` / `keyup` con `left`, `right` o `jump`.
5. Si se corta la conexión, la app reintenta sola y recupera el mismo personaje (el host lo guarda 10 s).

**Importante:** el celular y la VM tienen que estar en la **misma red** (la wifi de la escuela).
