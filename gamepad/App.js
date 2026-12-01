import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  SafeAreaView,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

const KEEP_AWAKE_TAG = 'pico-park-pad';

// Acepta "10.56.31.46", "10.56.31.46:3000", "ws://10.56.31.46:3000" o "http://10.56.31.46:3000"
function toWsUrl(input) {
  let a = (input || '')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/^wss?:\/\//, '')
    .replace(/\/.*$/, '');
  if (!a) return null;
  if (!/:\d+$/.test(a)) a += ':3000';
  return `ws://${a}/ws`;
}

const STATUS_TEXT = {
  esperando: 'Esperando a los demás jugadores…',
  jugando: 'Llave → puerta → todos a la salida',
  completado: '¡Nivel completado!',
  ganaron: '¡Ganaron el juego!',
};

export default function App() {
  const [screen, setScreen] = useState('connect'); // 'connect' | 'scan' | 'pad'
  const [address, setAddress] = useState('');
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(false);
  const [me, setMe] = useState(null); // { id, name, color }
  const [latency, setLatency] = useState(null);
  const [status, setStatus] = useState('');
  const [permission, requestPermission] = useCameraPermissions();

  const wsRef = useRef(null);
  const tokenRef = useRef(null);
  const wantRef = useRef(false); // true mientras el usuario quiere estar conectado
  const retryRef = useRef(null);
  const pingRef = useRef(null);
  const scannedRef = useRef(false);
  const addrRef = useRef('');

  const send = useCallback((obj) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }, []);

  const stopPing = () => {
    clearInterval(pingRef.current);
    pingRef.current = null;
  };

  const open = useCallback(() => {
    clearTimeout(retryRef.current);
    const url = toWsUrl(addrRef.current);
    if (!url) {
      setError('Ingresá la IP del servidor');
      return;
    }
    let ws;
    try {
      ws = new WebSocket(url);
    } catch (e) {
      setError('Dirección inválida');
      return;
    }
    wsRef.current = ws;

    ws.onopen = () => {
      setError('');
      ws.send(JSON.stringify({ type: 'join', token: tokenRef.current }));
      stopPing();
      pingRef.current = setInterval(() => send({ type: 'ping', t: Date.now() }), 2000);
    };

    ws.onmessage = (ev) => {
      let m;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (m.type === 'welcome') {
        tokenRef.current = m.token;
        setMe({ id: m.id, name: m.name, color: m.color });
        setConnected(true);
        setScreen('pad');
      } else if (m.type === 'full') {
        wantRef.current = false;
        setError('La partida está llena (máx. 4 jugadores)');
        setScreen('connect');
        ws.close();
      } else if (m.type === 'pong') {
        setLatency(Date.now() - m.t);
      } else if (m.type === 'level' || m.type === 'status') {
        if (m.status) setStatus(STATUS_TEXT[m.status] || m.status);
      }
    };

    ws.onclose = () => {
      stopPing();
      setConnected(false);
      setLatency(null);
      // reconexión automática: el servidor guarda el personaje 10 s
      if (wantRef.current) retryRef.current = setTimeout(open, 1000);
    };

    ws.onerror = () => {
      // el cierre se maneja en onclose
    };
  }, [send]);

  const connect = useCallback(
    (addr) => {
      addrRef.current = addr;
      setAddress(addr);
      wantRef.current = true;
      setError('');
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {}
      }
      open();
    },
    [open]
  );

  const disconnect = useCallback(() => {
    wantRef.current = false;
    clearTimeout(retryRef.current);
    stopPing();
    tokenRef.current = null;
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {}
    }
    setConnected(false);
    setMe(null);
    setScreen('connect');
  }, []);

  // Wake lock: la pantalla no se apaga mientras se juega
  useEffect(() => {
    if (screen === 'pad') activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch?.(() => {});
    };
  }, [screen]);

  useEffect(
    () => () => {
      wantRef.current = false;
      clearTimeout(retryRef.current);
      stopPing();
      if (wsRef.current) wsRef.current.close();
    },
    []
  );

  // ---- Pantalla: escanear QR ----
  const startScan = async () => {
    if (!permission || !permission.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        setError('Hace falta el permiso de cámara para escanear el QR');
        return;
      }
    }
    scannedRef.current = false;
    setScreen('scan');
  };

  if (screen === 'scan') {
    return (
      <View style={styles.full}>
        <StatusBar hidden />
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => {
            if (scannedRef.current) return;
            scannedRef.current = true;
            connect(String(data));
          }}
        />
        <View style={styles.scanOverlay}>
          <Text style={styles.scanText}>Apuntá al QR que aparece en la pantalla del juego</Text>
          <TouchableOpacity style={styles.secondary} onPress={() => setScreen('connect')}>
            <Text style={styles.secondaryText}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // ---- Pantalla: gamepad ----
  if (screen === 'pad') {
    const btn = (key, label, extra) => (
      <Pressable
        onPressIn={() => send({ type: 'keydown', key })}
        onPressOut={() => send({ type: 'keyup', key })}
        style={({ pressed }) => [styles.btn, extra, pressed && styles.btnPressed]}
      >
        <Text style={styles.btnText}>{label}</Text>
      </Pressable>
    );

    return (
      <SafeAreaView style={styles.pad}>
        <StatusBar hidden />
        <View style={styles.topBar}>
          <View style={[styles.led, connected ? styles.ledOn : styles.ledOff]} />
          <Text style={styles.topText}>
            {connected ? 'Conectado' : 'Reconectando…'}
            {latency != null ? `  ·  ${latency} ms` : ''}
          </Text>
          <View style={styles.spacer} />
          {me && <View style={[styles.swatch, { backgroundColor: me.color }]} />}
          {me && <Text style={styles.topText}>{me.name}</Text>}
          <TouchableOpacity onPress={disconnect} style={styles.exit}>
            <Text style={styles.topText}>Salir</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.controls}>
          <View style={styles.dir}>
            {btn('left', '◀')}
            {btn('right', '▶')}
          </View>
          {btn('jump', 'A', styles.aBtn)}
        </View>

        <Text style={styles.status}>{status}</Text>
      </SafeAreaView>
    );
  }

  // ---- Pantalla: conexión ----
  return (
    <SafeAreaView style={styles.connect}>
      <StatusBar barStyle="light-content" />
      <Text style={styles.title}>Pico Park · Gamepad</Text>
      <Text style={styles.sub}>Conectate al servidor del juego (misma red wifi)</Text>

      <TextInput
        style={styles.input}
        value={address}
        onChangeText={setAddress}
        placeholder="IP del servidor, ej. 10.56.31.46:3000"
        placeholderTextColor="#7a85ab"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="numbers-and-punctuation"
      />
      <TouchableOpacity style={styles.primary} onPress={() => connect(address)}>
        <Text style={styles.primaryText}>Conectar</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.secondary} onPress={startScan}>
        <Text style={styles.secondaryText}>Escanear código QR</Text>
      </TouchableOpacity>
      {!!error && <Text style={styles.error}>{error}</Text>}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: '#000' },
  scanOverlay: { position: 'absolute', bottom: 30, left: 0, right: 0, alignItems: 'center', gap: 12 },
  scanText: { color: '#fff', backgroundColor: 'rgba(0,0,0,.6)', padding: 8, borderRadius: 8 },

  connect: { flex: 1, backgroundColor: '#12141c', alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  title: { color: '#e8eaf2', fontSize: 26, fontWeight: '700' },
  sub: { color: '#9aa3bd', marginBottom: 8 },
  input: {
    width: '100%', maxWidth: 420, borderWidth: 2, borderColor: '#4b5578', borderRadius: 10,
    color: '#e8eaf2', padding: 12, fontSize: 18, backgroundColor: '#1b2030',
  },
  primary: { width: '100%', maxWidth: 420, backgroundColor: '#4a6cf7', padding: 14, borderRadius: 10, alignItems: 'center' },
  primaryText: { color: '#fff', fontSize: 18, fontWeight: '600' },
  secondary: { paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, borderWidth: 2, borderColor: '#4b5578', backgroundColor: 'rgba(0,0,0,.4)' },
  secondaryText: { color: '#e8eaf2', fontSize: 16 },
  error: { color: '#ff7a7a', marginTop: 8, textAlign: 'center' },

  pad: { flex: 1, backgroundColor: '#12141c' },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 10 },
  topText: { color: '#e8eaf2', fontSize: 14 },
  spacer: { flex: 1 },
  led: { width: 14, height: 14, borderRadius: 7 },
  ledOn: { backgroundColor: '#3d3' },
  ledOff: { backgroundColor: '#d33' },
  swatch: { width: 14, height: 14, borderRadius: 4 },
  exit: { marginLeft: 10, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, borderColor: '#4b5578', borderRadius: 8 },

  controls: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 30 },
  dir: { flexDirection: 'row', gap: 20 },
  btn: {
    width: 110, height: 110, borderRadius: 24, borderWidth: 3, borderColor: '#4b5578',
    backgroundColor: '#232a40', alignItems: 'center', justifyContent: 'center',
  },
  btnPressed: { backgroundColor: '#4a6cf7', borderColor: '#9db0ff', transform: [{ scale: 0.95 }] },
  aBtn: { width: 140, height: 140, borderRadius: 70, backgroundColor: '#3a2230', borderColor: '#c25a7a' },
  btnText: { color: '#e8eaf2', fontSize: 44, fontWeight: '700' },
  status: { color: '#9aa3bd', textAlign: 'center', paddingBottom: 10 },
});
