require('dotenv').config();
const express = require('express');
const http = require('http');
const Aedes = require('aedes')();
const net = require('net');
const path = require('path');
const mqtt = require('mqtt');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);

// ===== 설정 (.env에서 로드) =====
const CONFIG = {
  HTTP_PORT: Number(process.env.HTTP_PORT || 3000),
  MQTT_PORT: Number(process.env.MQTT_PORT || 1883),
  PASSWORD: process.env.PASSWORD || 'carkey12345',

  // 기존: 세션 타임아웃(분) → 유지 (Remember OFF일 때 짧게)
  SESSION_TIMEOUT: (Number(process.env.SESSION_TIMEOUT || 30)) * 60 * 1000,

  // ✅ 토큰 서명용 비밀키(반드시 .env에 길게 설정 권장)
  AUTH_SECRET: process.env.AUTH_SECRET || 'CHANGE_ME_TO_LONG_RANDOM_SECRET',

  // ✅ Remember ON(기억하기)일 때 토큰 유효기간(일)
  REMEMBER_DAYS: Number(process.env.REMEMBER_DAYS || 30),
};

// ===== Express 기본 =====
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public'), { etag: true, maxAge: '1h' }));

// ===== MQTT 브로커 시작 =====
const mqttServer = net.createServer(Aedes.handle);
mqttServer.listen(CONFIG.MQTT_PORT, () => {
  console.log(`✅ MQTT 브로커 시작: 포트 ${CONFIG.MQTT_PORT}`);
});

// ===== 내부 MQTT 클라이언트 (서버 -> WT32 명령 전송용) =====
let mqttClient = null;
let deviceConnected = false;

setTimeout(() => {
  mqttClient = mqtt.connect(`mqtt://localhost:${CONFIG.MQTT_PORT}`);

  mqttClient.on('connect', () => {
    console.log('✅ 서버 MQTT 클라이언트 연결됨');
    mqttClient.subscribe('carkey/status');
    mqttClient.subscribe('carkey/ack');
  });

  mqttClient.on('message', (topic, message) => {
    const msg = message.toString();
    console.log(`📨 MQTT 수신 [${topic}]: ${msg}`);

    if (topic === 'carkey/status') {
      if (msg === 'online') {
        deviceConnected = true;
        console.log('🚗 WT32-ETH01 온라인');
      } else if (msg === 'offline') {
        deviceConnected = false;
        console.log('🚗 WT32-ETH01 오프라인');
      }
    }
  });
}, 1000);

Aedes.on('client', (client) => {
  console.log(`📱 MQTT 클라이언트 연결: ${client.id}`);
});

Aedes.on('clientDisconnect', (client) => {
  console.log(`📱 MQTT 클라이언트 연결 해제: ${client.id}`);
  if (client.id === 'wt32-carkey') {
    deviceConnected = false;
  }
});

// =====================================================================
// ✅ 토큰(“비밀번호 저장” 대신) 기반 인증: HMAC 서명 토큰 (JWT 유사)
// - 비밀번호는 서버에만 있고, 브라우저에는 토큰만 저장됨
// - logout을 위해 "revoked jti"를 메모리에서 관리(서버 재시작 시 리셋됨)
// =====================================================================

const revokedJti = new Map(); // jti -> expMs

function base64urlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function base64urlDecode(str) {
  const pad = 4 - (str.length % 4 || 4);
  const s = str + '='.repeat(pad === 4 ? 0 : pad);
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(b64, 'base64');
}
function hmacSha256(data, secret) {
  return crypto.createHmac('sha256', secret).update(data).digest();
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// token = base64url(header).base64url(payload).base64url(signature)
function signToken(payloadObj) {
  const headerObj = { alg: 'HS256', typ: 'JWT' };
  const header = base64urlEncode(JSON.stringify(headerObj));
  const payload = base64urlEncode(JSON.stringify(payloadObj));
  const data = `${header}.${payload}`;
  const sig = base64urlEncode(hmacSha256(data, CONFIG.AUTH_SECRET));
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return { ok: false, error: 'no_token' };

  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, error: 'bad_format' };

  const [h, p, s] = parts;
  const data = `${h}.${p}`;
  const expected = base64urlEncode(hmacSha256(data, CONFIG.AUTH_SECRET));

  if (!timingSafeEqual(Buffer.from(s), Buffer.from(expected))) {
    return { ok: false, error: 'bad_sig' };
  }

  let payloadObj;
  try {
    payloadObj = JSON.parse(base64urlDecode(p).toString('utf8'));
  } catch {
    return { ok: false, error: 'bad_payload' };
  }

  const now = Date.now();
  if (typeof payloadObj.exp !== 'number' || now > payloadObj.exp) {
    return { ok: false, error: 'expired' };
  }
  if (payloadObj.jti && revokedJti.has(payloadObj.jti)) {
    const exp = revokedJti.get(payloadObj.jti);
    if (typeof exp === 'number' && now <= exp) {
      return { ok: false, error: 'revoked' };
    } else {
      revokedJti.delete(payloadObj.jti);
    }
  }

  return { ok: true, payload: payloadObj };
}

// 토큰 추출: Authorization: Bearer / X-Auth-Token / (하위호환) X-Session-Id
function extractToken(req) {
  const auth = req.headers['authorization'];
  if (auth && typeof auth === 'string') {
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (m) return m[1].trim();
  }
  const xAuth = req.headers['x-auth-token'];
  if (typeof xAuth === 'string' && xAuth.trim()) return xAuth.trim();

  const legacy = req.headers['x-session-id'];
  if (typeof legacy === 'string' && legacy.trim()) return legacy.trim();

  return null;
}

function checkAuth(req, res, next) {
  const token = extractToken(req);
  const v = verifyToken(token);
  if (!v.ok) return res.status(401).json({ error: '인증 필요', detail: v.error });
  req.user = v.payload;
  next();
}

// revoked map 청소
setInterval(() => {
  const now = Date.now();
  for (const [jti, exp] of revokedJti.entries()) {
    if (now > exp) revokedJti.delete(jti);
  }
}, 60 * 1000);

// =====================================================================
// API
// =====================================================================

// ✅ 로그인: remember=true면 30일 토큰, 아니면 기존 SESSION_TIMEOUT(예: 30분)
app.post('/api/login', (req, res) => {
  const { password, remember } = req.body || {};
  if (password !== CONFIG.PASSWORD) {
    console.log('❌ 로그인 실패');
    return res.status(401).json({ error: '비밀번호 오류' });
  }

  const now = Date.now();
  const ttlMs = remember
    ? CONFIG.REMEMBER_DAYS * 24 * 60 * 60 * 1000
    : CONFIG.SESSION_TIMEOUT;

  const jti = crypto.randomBytes(16).toString('hex');
  const payload = {
    sub: 'carkey_user',
    jti,
    iat: now,
    exp: now + ttlMs,
    remember: !!remember,
  };

  const token = signToken(payload);

  console.log(`✅ 로그인 성공 (remember=${!!remember}, exp=${new Date(payload.exp).toISOString()})`);
  res.json({ token, expiresAt: payload.exp });
});

// ✅ 로그아웃: 토큰을 서버에서 폐기(메모리 기반)
app.post('/api/logout', checkAuth, (req, res) => {
  const { jti, exp } = req.user || {};
  if (jti && typeof exp === 'number') {
    revokedJti.set(jti, exp);
  }
  res.json({ success: true });
});

// ✅ 디바이스 상태 확인
app.get('/api/status', checkAuth, (req, res) => {
  res.json({ connected: deviceConnected });
});

// ✅ 차키 명령 전송
app.post('/api/command', checkAuth, (req, res) => {
  const { action } = req.body || {};
  const validActions = ['unlock', 'lock', 'aircon', 'fuel', 'poweron', 'poweroff', 'forceoff', 'clearbonds'];

  if (!validActions.includes(action)) {
    return res.status(400).json({ error: '잘못된 명령' });
  }
  if (!deviceConnected) {
    return res.status(503).json({ error: '디바이스 오프라인' });
  }

  if (!mqttClient || !mqttClient.connected) {
    return res.status(503).json({ error: '서버 MQTT 미연결' });
  }

  mqttClient.publish('carkey/command', action, { qos: 1 });
  console.log(`🔑 명령 전송: ${action}`);
  res.json({ success: true, action });
});

// 루트
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// 서버 시작
server.listen(CONFIG.HTTP_PORT, () => {
  console.log(`✅ HTTP 서버 시작: http://localhost:${CONFIG.HTTP_PORT}`);
  console.log(`✅ MQTT 포트: ${CONFIG.MQTT_PORT}`);
  console.log(`✅ Remember 토큰: ${CONFIG.REMEMBER_DAYS}일`);
});
