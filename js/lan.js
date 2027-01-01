/*
 * 零服务端联机模块：100% 纯浏览器实现（无需部署任何游戏服务器）
 * - 6 位数字房间号：双公共 MQTT over WSS 节点自动握手 -> WebRTC DataChannel 点对点直连
 * - 防火墙 / 对称 NAT 自动降级：ECDH P-256 + AES-256-GCM 端到端加密中继
 * - 离线备用模式：手动复制交换 TTT-O / TTT-A 连接码（纯局域网无外网可用）
 */
(function (global) {
  'use strict';

  const ICE_SERVERS = [
    { urls: 'stun:stun.miwifi.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
  ];

  const DEFAULT_BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
  ];

  const GATHER_TIMEOUT_MS = 3000;
  const RELAY_FALLBACK_MS = 6500;
  const HEARTBEAT_INTERVAL_MS = 4000;
  const HEARTBEAT_WARN_MS = 7500;
  const HEARTBEAT_DEAD_MS = 12000;
  const DISCONNECTED_GRACE_MS = 6000;
  const CODE_RE = /TTT-([OA])([RDP])-([A-Za-z0-9_-]+)/;
  const FLAG_TO_FMT = { R: 'deflate-raw', D: 'deflate' };

  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder();

  function tr(key, params, fallback) {
    if (global.TTTI18n && typeof global.TTTI18n.t === 'function') {
      return global.TTTI18n.t(key, params);
    }
    if (!params) return fallback;
    return fallback.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
  }

  function randHex(len) {
    const bytes = new Uint8Array(Math.ceil(len / 2));
    if (global.crypto && global.crypto.getRandomValues) {
      global.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, len);
  }

  function generateRoomCode() {
    if (global.crypto && global.crypto.getRandomValues) {
      const arr = new Uint32Array(1);
      global.crypto.getRandomValues(arr);
      return String(100000 + (arr[0] % 900000));
    }
    return String(100000 + Math.floor(Math.random() * 900000));
  }

  function normalizeRoomCode(raw) {
    return String(raw || '').replace(/\D+/g, '').slice(0, 6);
  }

  function formatRoomCode(code) {
    const clean = normalizeRoomCode(code);
    return clean.length === 6 ? clean.slice(0, 3) + ' ' + clean.slice(3) : clean;
  }

  function deriveTopic(roomCode) {
    const input = 'qz-family-ttt-v1::' + normalizeRoomCode(roomCode);
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < input.length; i++) {
      const ch = input.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= ch + (i + 1) * 131;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    const hex = (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
    return `qzttt/v1/${hex}`;
  }

  // =========================================================
  // 零依赖极简 MQTT 3.1.1 over WebSocket 客户端
  // =========================================================
  function encodeVarInt(n) {
    const out = [];
    let v = n;
    do {
      let b = v % 128;
      v = Math.floor(v / 128);
      if (v > 0) b |= 0x80;
      out.push(b);
    } while (v > 0);
    return out;
  }

  function decodeVarInt(buf, offset) {
    let mult = 1;
    let val = 0;
    let pos = offset;
    for (let i = 0; i < 4; i++) {
      if (pos >= buf.length) return null;
      const b = buf[pos++];
      val += (b & 0x7f) * mult;
      if ((b & 0x80) === 0) return { value: val, next: pos };
      mult *= 128;
    }
    throw new Error('Invalid MQTT varint');
  }

  function encodeMqttStr(str) {
    const bytes = textEncoder.encode(str);
    const out = new Uint8Array(2 + bytes.length);
    out[0] = (bytes.length >> 8) & 0xff;
    out[1] = bytes.length & 0xff;
    out.set(bytes, 2);
    return out;
  }

  function buildPacket(headerByte, chunks) {
    let bodyLen = 0;
    for (let i = 0; i < chunks.length; i++) bodyLen += chunks[i].length;
    const varLen = encodeVarInt(bodyLen);
    const packet = new Uint8Array(1 + varLen.length + bodyLen);
    packet[0] = headerByte;
    packet.set(varLen, 1);
    let pos = 1 + varLen.length;
    for (let i = 0; i < chunks.length; i++) {
      packet.set(chunks[i], pos);
      pos += chunks[i].length;
    }
    return packet;
  }

  function buildConnectPacket(clientId) {
    const proto = encodeMqttStr('MQTT');
    const meta = new Uint8Array([0x04, 0x02, 0x00, 0x3c]);
    const cid = encodeMqttStr(clientId);
    return buildPacket(0x10, [proto, meta, cid]);
  }

  function buildSubscribePacket(packetId, topic) {
    const pid = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
    const t = encodeMqttStr(topic);
    const qos = new Uint8Array([0x00]);
    return buildPacket(0x82, [pid, t, qos]);
  }

  function buildPublishPacket(topic, payloadText) {
    const t = encodeMqttStr(topic);
    const payload = textEncoder.encode(payloadText);
    return buildPacket(0x30, [t, payload]);
  }

  function parseMqttPackets(buffer) {
    const packets = [];
    let pos = 0;
    while (pos < buffer.length) {
      if (pos + 2 > buffer.length) break;
      const header = buffer[pos];
      const lenInfo = decodeVarInt(buffer, pos + 1);
      if (!lenInfo) break;
      const end = lenInfo.next + lenInfo.value;
      if (end > buffer.length) break;

      const type = header >> 4;
      const bodyStart = lenInfo.next;
      if (type === 2 && lenInfo.value >= 2) {
        packets.push({ type: 'connack', code: buffer[bodyStart + 1] });
      } else if (type === 9 && lenInfo.value >= 3) {
        packets.push({ type: 'suback', code: buffer[bodyStart + 2] });
      } else if (type === 3) {
        const qos = (header >> 1) & 0x03;
        if (bodyStart + 2 <= end) {
          const tLen = (buffer[bodyStart] << 8) | buffer[bodyStart + 1];
          let pStart = bodyStart + 2 + tLen;
          const topic = textDecoder.decode(buffer.subarray(bodyStart + 2, pStart));
          if (qos > 0) pStart += 2;
          if (pStart <= end) {
            const payload = textDecoder.decode(buffer.subarray(pStart, end));
            packets.push({ type: 'publish', topic, payload });
          }
        }
      } else if (type === 13) {
        packets.push({ type: 'pingresp' });
      }
      pos = end;
    }
    return { packets, remaining: buffer.subarray(pos) };
  }

  function concatBytes(a, b) {
    if (!a || a.length === 0) return b;
    const out = new Uint8Array(a.length + b.length);
    out.set(a, 0);
    out.set(b, a.length);
    return out;
  }

  class MiniMqttClient {
    constructor(url, topic, handlers) {
      this.url = url;
      this.topic = topic;
      this.handlers = handlers || {};
      this.ws = null;
      this.ready = false;
      this.closed = false;
      this.buf = new Uint8Array(0);
      this.pingTimer = null;
      this.connectTimer = null;
      this.clientId = 'qzt_' + randHex(12);
    }

    connect() {
      if (this.closed) return;
      try {
        this.ws = new global.WebSocket(this.url, 'mqtt');
        this.ws.binaryType = 'arraybuffer';
      } catch (_) {
        this._fail();
        return;
      }

      this.connectTimer = setTimeout(() => {
        if (!this.ready && !this.closed) this._fail();
      }, 6500);

      this.ws.onopen = () => {
        if (this.closed) return;
        this._sendRaw(buildConnectPacket(this.clientId));
      };

      this.ws.onmessage = (e) => {
        if (this.closed) return;
        const incoming =
          e.data instanceof ArrayBuffer
            ? new Uint8Array(e.data)
            : typeof e.data === 'string'
              ? textEncoder.encode(e.data)
              : null;
        if (!incoming) return;
        this.buf = concatBytes(this.buf, incoming);
        let parsed;
        try {
          parsed = parseMqttPackets(this.buf);
        } catch (_) {
          this._fail();
          return;
        }
        this.buf = parsed.remaining;

        for (let i = 0; i < parsed.packets.length; i++) {
          const pkt = parsed.packets[i];
          if (pkt.type === 'connack') {
            if (pkt.code === 0) {
              this._sendRaw(buildSubscribePacket(1, this.topic));
            } else {
              this._fail();
            }
          } else if (pkt.type === 'suback') {
            if (pkt.code !== 0x80) {
              clearTimeout(this.connectTimer);
              this.ready = true;
              this.pingTimer = setInterval(() => {
                if (this.ready && !this.closed) this._sendRaw(new Uint8Array([0xc0, 0x00]));
              }, 25000);
              if (this.handlers.onReady) this.handlers.onReady(this);
            } else {
              this._fail();
            }
          } else if (pkt.type === 'publish' && pkt.topic === this.topic) {
            let obj = null;
            try {
              obj = JSON.parse(pkt.payload);
            } catch (_) {
              continue;
            }
            if (this.handlers.onMessage) this.handlers.onMessage(obj);
          }
        }
      };

      this.ws.onerror = () => this._fail();
      this.ws.onclose = () => this._fail();
    }

    _sendRaw(bytes) {
      if (this.ws && this.ws.readyState === 1) {
        try {
          this.ws.send(bytes);
          return true;
        } catch (_) {
          return false;
        }
      }
      return false;
    }

    publish(obj) {
      if (!this.ready || this.closed) return false;
      return this._sendRaw(buildPublishPacket(this.topic, JSON.stringify(obj)));
    }

    _fail() {
      if (this.closed) return;
      this.close();
      if (this.handlers.onFail) this.handlers.onFail(this);
    }

    close() {
      if (this.closed) return;
      this.closed = true;
      this.ready = false;
      clearTimeout(this.connectTimer);
      clearInterval(this.pingTimer);
      if (this.ws) {
        if (this.ws.readyState === 1) {
          try {
            this.ws.send(new Uint8Array([0xe0, 0x00]));
          } catch (_) {}
        }
        try {
          this.ws.close();
        } catch (_) {}
        this.ws = null;
      }
    }
  }

  class SignalingBus {
    constructor(roomCode, brokers, handlers) {
      this.topic = deriveTopic(roomCode);
      this.brokers = Array.isArray(brokers) && brokers.length ? brokers : DEFAULT_BROKERS;
      this.handlers = handlers || {};
      this.clients = [];
      this.seenIds = new Set();
      this.readyFired = false;
      this.closed = false;
      this.failedCount = 0;
    }

    open() {
      this.clients = this.brokers.map((url) => {
        const c = new MiniMqttClient(url, this.topic, {
          onReady: () => {
            if (this.closed) return;
            if (!this.readyFired) {
              this.readyFired = true;
              if (this.handlers.onReady) this.handlers.onReady();
            }
          },
          onMessage: (msg) => {
            if (this.closed || !msg || typeof msg !== 'object') return;
            if (msg.id) {
              if (this.seenIds.has(msg.id)) return;
              this.seenIds.add(msg.id);
              if (this.seenIds.size > 300) {
                const first = this.seenIds.values().next().value;
                this.seenIds.delete(first);
              }
            }
            if (this.handlers.onMessage) this.handlers.onMessage(msg);
          },
          onFail: () => {
            if (this.closed) return;
            this.failedCount++;
            const anyAlive = this.clients.some((x) => !x.closed);
            if (!anyAlive && this.handlers.onAllFailed) {
              this.handlers.onAllFailed();
            }
          },
        });
        c.connect();
        return c;
      });
    }

    publish(obj) {
      if (this.closed) return false;
      const packet = Object.assign({ id: randHex(8) }, obj);
      let sent = false;
      for (let i = 0; i < this.clients.length; i++) {
        if (this.clients[i].publish(packet)) sent = true;
      }
      return sent;
    }

    close() {
      if (this.closed) return;
      this.closed = true;
      for (let i = 0; i < this.clients.length; i++) {
        this.clients[i].close();
      }
      this.clients = [];
    }

    getActiveEndpoint() {
      for (let i = 0; i < this.clients.length; i++) {
        const c = this.clients[i];
        if (c.ready && !c.closed) {
          try {
            const u = new URL(c.url);
            return {
              host: u.hostname,
              port: u.port ? Number(u.port) : u.protocol === 'wss:' ? 443 : 80,
            };
          } catch (_) {
            return { host: c.url, port: null };
          }
        }
      }
      return null;
    }
  }

  // =========================================================
  // ECDH P-256 + AES-256-GCM 端到端加密中继
  // =========================================================
  function hasSubtleCrypto() {
    return Boolean(
      global.crypto &&
        global.crypto.subtle &&
        typeof global.crypto.subtle.generateKey === 'function' &&
        typeof global.crypto.subtle.deriveKey === 'function'
    );
  }

  async function createEcdhKeyPair() {
    if (!hasSubtleCrypto()) return null;
    try {
      const pair = await global.crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        ['deriveKey']
      );
      const rawPub = new Uint8Array(await global.crypto.subtle.exportKey('raw', pair.publicKey));
      return {
        privateKey: pair.privateKey,
        pubB64: bytesToB64url(rawPub),
      };
    } catch (_) {
      return null;
    }
  }

  async function deriveAesRelayKey(localPrivateKey, remotePubB64) {
    if (!hasSubtleCrypto() || !localPrivateKey || !remotePubB64) return null;
    try {
      const rawBytes = b64urlToBytes(remotePubB64);
      const peerPub = await global.crypto.subtle.importKey(
        'raw',
        rawBytes,
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        []
      );
      return await global.crypto.subtle.deriveKey(
        { name: 'ECDH', public: peerPub },
        localPrivateKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
    } catch (_) {
      return null;
    }
  }

  function xorMaskBytes(data, seedStr) {
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < seedStr.length; i++) {
      const ch = seedStr.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 0x01000193);
      h2 = Math.imul(h2 ^ (ch + i * 17), 0x85ebca6b);
    }
    const out = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) {
      h1 = Math.imul(h1 ^ (h1 >>> 13), 0x5bd1e995);
      h2 = Math.imul(h2 ^ (h2 >>> 15), 0x27d4eb2d);
      out[i] = data[i] ^ ((h1 ^ h2) & 0xff);
    }
    return out;
  }

  async function encryptRelayPayload(obj, aesKey, aadText, fallbackSecret) {
    const plain = textEncoder.encode(JSON.stringify(obj));
    if (aesKey && hasSubtleCrypto()) {
      const iv = new Uint8Array(12);
      global.crypto.getRandomValues(iv);
      const aad = textEncoder.encode(aadText || '');
      const ct = new Uint8Array(
        await global.crypto.subtle.encrypt(
          { name: 'AES-GCM', iv, additionalData: aad },
          aesKey,
          plain
        )
      );
      return { enc: 'aes', iv: bytesToB64url(iv), ct: bytesToB64url(ct) };
    }
    const nonce = randHex(12);
    const masked = xorMaskBytes(plain, (fallbackSecret || '') + ':' + nonce);
    return { enc: 'xor', iv: nonce, ct: bytesToB64url(masked) };
  }

  async function decryptRelayPayload(msg, aesKey, aadText, fallbackSecret) {
    if (!msg || !msg.ct || !msg.iv) return null;
    if (msg.enc === 'aes') {
      if (!aesKey || !hasSubtleCrypto()) return null;
      const iv = b64urlToBytes(msg.iv);
      const ct = b64urlToBytes(msg.ct);
      const aad = textEncoder.encode(aadText || '');
      const plain = new Uint8Array(
        await global.crypto.subtle.decrypt(
          { name: 'AES-GCM', iv, additionalData: aad },
          aesKey,
          ct
        )
      );
      return JSON.parse(textDecoder.decode(plain));
    }
    if (msg.enc === 'xor') {
      const masked = b64urlToBytes(msg.ct);
      const plain = xorMaskBytes(masked, (fallbackSecret || '') + ':' + msg.iv);
      return JSON.parse(textDecoder.decode(plain));
    }
    return null;
  }

  // =========================================================
  // 离线手动连接码编解码（TTT-O / TTT-A）
  // =========================================================
  function canCompress(fmt) {
    try {
      new CompressionStream(fmt);
      return true;
    } catch (_) {
      return false;
    }
  }

  function canDecompress(fmt) {
    try {
      new DecompressionStream(fmt);
      return true;
    } catch (_) {
      return false;
    }
  }

  const COMPRESS = (function () {
    if (typeof CompressionStream !== 'function' || typeof DecompressionStream !== 'function') return null;
    if (canCompress('deflate-raw')) return { flag: 'R', fmt: 'deflate-raw' };
    if (canCompress('deflate')) return { flag: 'D', fmt: 'deflate' };
    return null;
  })();

  function bytesToB64url(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function b64urlToBytes(str) {
    let s = str.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function pipeBytes(bytes, stream) {
    const writer = stream.writable.getWriter();
    writer.write(bytes).catch(() => {});
    writer.close().catch(() => {});
    const buf = await new Response(stream.readable).arrayBuffer();
    return new Uint8Array(buf);
  }

  function minifySdp(sdp) {
    return (
      sdp
        .split(/\r?\n/)
        .filter((line) => line && !/^a=candidate:\S+ \d+ tcp /i.test(line))
        .join('\r\n') + '\r\n'
    );
  }

  async function encodeSignal(type, sdp) {
    const raw = textEncoder.encode(minifySdp(sdp));
    let flag = 'P';
    let bytes = raw;
    if (COMPRESS) {
      try {
        bytes = await pipeBytes(raw, new CompressionStream(COMPRESS.fmt));
        flag = COMPRESS.flag;
      } catch (_) {
        bytes = raw;
        flag = 'P';
      }
    }
    return `TTT-${type === 'offer' ? 'O' : 'A'}${flag}-${bytesToB64url(bytes)}`;
  }

  async function decodeSignal(text) {
    const compact = String(text || '').replace(/[\s\u200b-\u200d\ufeff]+/g, '');
    const m = compact.match(CODE_RE);
    if (!m) {
      throw new Error(tr('lanErrBadCodeFormat', null, '连接码格式不正确（需以 TTT- 开头）'));
    }
    let bytes;
    try {
      bytes = b64urlToBytes(m[3]);
    } catch (_) {
      throw new Error(tr('lanErrCorruptCode', null, '连接码已损坏，请重新复制'));
    }
    if (m[2] !== 'P') {
      const fmt = FLAG_TO_FMT[m[2]];
      if (typeof DecompressionStream !== 'function' || !canDecompress(fmt)) {
        throw new Error(tr('lanErrOldBrowser', null, '当前浏览器版本过旧，无法识别该连接码'));
      }
      try {
        bytes = await pipeBytes(bytes, new DecompressionStream(fmt));
      } catch (_) {
        throw new Error(tr('lanErrIncompleteCode', null, '连接码不完整，请完整复制'));
      }
    }
    const sdp = textDecoder.decode(bytes);
    if (!/^v=0/.test(sdp)) {
      throw new Error(tr('lanErrInvalidCode', null, '连接码内容无效，请重新复制'));
    }
    return { type: m[1] === 'O' ? 'offer' : 'answer', sdp };
  }

  function waitForIceGathering(pc) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      let timer = null;
      const onState = () => {
        if (pc.iceGatheringState === 'complete') finish();
      };
      const onCand = (e) => {
        if (!e.candidate) finish();
      };
      function finish() {
        if (done) return;
        done = true;
        clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onState);
        pc.removeEventListener('icecandidate', onCand);
        resolve();
      }
      timer = setTimeout(finish, GATHER_TIMEOUT_MS);
      pc.addEventListener('icegatheringstatechange', onState);
      pc.addEventListener('icecandidate', onCand);
    });
  }

  function shouldBlockP2pForTest() {
    try {
      return typeof global.location === 'object' && /[?&]blockP2p=1(?:&|$)/.test(global.location.search || '');
    } catch (_) {
      return false;
    }
  }

  function stripSdpCandidates(sdp) {
    return String(sdp || '')
      .split(/\r?\n/)
      .filter((l) => !/^a=candidate:/i.test(l))
      .join('\r\n');
  }

  function isSupported() {
    return typeof global.RTCPeerConnection === 'function';
  }

  class LanConnection {
    constructor(handlers, options) {
      this.handlers = handlers || {};
      this.options = options || {};
      this.pc = null;
      this.dc = null;
      this.bus = null;
      this.role = null;
      this.myId = randHex(10);
      this.peerId = null;
      this.roomCode = null;
      this.opened = false;
      this.closed = false;

      this.remoteDescSet = false;
      this.pendingRemoteIce = [];
      this.localOfferSdp = null;
      this.localIceCache = [];
      this.joinRetryTimer = null;
      this.handshakeTimer = null;
      this.allowTakeover = false;

      this.hbIntervalMs = this.options.heartbeatIntervalMs || HEARTBEAT_INTERVAL_MS;
      this.hbWarnMs = this.options.heartbeatWarnMs || HEARTBEAT_WARN_MS;
      this.hbDeadMs = this.options.heartbeatDeadMs || HEARTBEAT_DEAD_MS;
      this.disconnectedGraceMs = this.options.disconnectedGraceMs || DISCONNECTED_GRACE_MS;
      this.relayFallbackMs =
        typeof this.options.relayFallbackMs === 'number'
          ? this.options.relayFallbackMs
          : RELAY_FALLBACK_MS;
      this.heartbeatTimer = null;
      this.disconnectedTimer = null;
      this.probeTimer = null;
      this.lastActivityAt = 0;
      this.isUnstable = false;
      this.lastRttMs = null;

      this.transport = 'webrtc';
      this.relayFallbackTimer = null;
      this.ecdhPair = null;
      this.ecdhReadyPromise = null;
      this.remotePubB64 = null;
      this.relayKey = null;
      this.relayKeyPromise = null;
      this.relaySendChain = Promise.resolve();
      this.relayRecvChain = Promise.resolve();
      this.canUseRelay = false;
    }

    _emit(name, arg) {
      const fn = this.handlers['on' + name];
      if (typeof fn === 'function') {
        try {
          fn(arg);
        } catch (err) {
          console.error('[TTTLAN]', err);
        }
      }
    }

    _createPC() {
      if (!isSupported()) {
        throw new Error(tr('lanErrUnsupported', null, '当前浏览器不支持 WebRTC 联机'));
      }
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pc.addEventListener('connectionstatechange', () => {
        if (this.transport === 'relay') return;
        const s = pc.connectionState;
        if (s === 'failed') {
          if (!this.opened && this.canUseRelay) {
            this._triggerRelayFallback();
          } else {
            this._handleClose('failed');
          }
        } else if (s === 'disconnected') {
          this._markUnstable();
          clearTimeout(this.disconnectedTimer);
          this.disconnectedTimer = setTimeout(() => {
            if (
              !this.closed &&
              this.transport !== 'relay' &&
              this.pc &&
              this.pc.connectionState === 'disconnected'
            ) {
              this._handleClose('failed');
            }
          }, this.disconnectedGraceMs);
        } else if (s === 'connected') {
          clearTimeout(this.disconnectedTimer);
          this.disconnectedTimer = null;
          this._markStable();
        }
      });
      pc.addEventListener('iceconnectionstatechange', () => {
        if (this.transport === 'relay') return;
        if (pc.iceConnectionState === 'failed') {
          if (!this.opened && this.canUseRelay) {
            this._triggerRelayFallback();
          } else {
            this._handleClose('failed');
          }
        }
      });
      return pc;
    }

    _ensureEcdhReady() {
      if (!this.ecdhReadyPromise) {
        this.ecdhReadyPromise = createEcdhKeyPair().then((pair) => {
          this.ecdhPair = pair;
          return pair;
        });
      }
      return this.ecdhReadyPromise;
    }

    _prepareRelayKey(remotePubB64) {
      if (remotePubB64) this.remotePubB64 = remotePubB64;
      if (!this.remotePubB64) return Promise.resolve(null);
      if (!this.relayKeyPromise) {
        this.relayKeyPromise = this._ensureEcdhReady()
          .then((pair) => (pair ? deriveAesRelayKey(pair.privateKey, this.remotePubB64) : null))
          .then((key) => {
            this.relayKey = key;
            return key;
          });
      }
      return this.relayKeyPromise;
    }

    _relayAad() {
      return `qzttt-relay:${this.roomCode || ''}`;
    }

    _relayFallbackSecret() {
      const pairIds = [this.myId || '', this.peerId || ''].sort().join(':');
      return `qzttt:${this.roomCode || ''}:${pairIds}`;
    }

    _scheduleRelayFallback(delayMs) {
      if (!this.canUseRelay || this.opened || this.closed) return;
      clearTimeout(this.relayFallbackTimer);
      this.relayFallbackTimer = setTimeout(() => {
        if (!this.opened && !this.closed && this.canUseRelay) {
          this._triggerRelayFallback();
        }
      }, delayMs);
    }

    _triggerRelayFallback() {
      if (this.opened || this.closed || !this.canUseRelay || !this.bus || !this.peerId) return;
      this.bus.publish({
        sig: 'relay_go',
        from: this.myId,
        to: this.peerId,
        pub: this.ecdhPair ? this.ecdhPair.pubB64 : null,
      });
      this._activateRelay();
    }

    _activateRelay() {
      if (this.opened || this.closed || !this.bus) return;
      this.transport = 'relay';
      this.opened = true;
      clearTimeout(this.relayFallbackTimer);
      clearTimeout(this.handshakeTimer);
      clearInterval(this.joinRetryTimer);
      clearTimeout(this.disconnectedTimer);
      this.relayFallbackTimer = null;
      this.handshakeTimer = null;
      this.joinRetryTimer = null;
      this.disconnectedTimer = null;

      const oldDc = this.dc;
      const oldPc = this.pc;
      this.dc = null;
      this.pc = null;
      try {
        if (oldDc) {
          oldDc.onopen = null;
          oldDc.onclose = null;
          oldDc.onmessage = null;
          oldDc.close();
        }
      } catch (_) {}
      try {
        if (oldPc) oldPc.close();
      } catch (_) {}

      this._startHeartbeat();
      this._emit('RelayFallback');
      this._emit('Open');
    }

    _handleIncomingAppMessage(msg) {
      this.lastActivityAt = Date.now();
      clearTimeout(this.probeTimer);
      this.probeTimer = null;
      this._markStable();

      if (!msg || typeof msg !== 'object') return;
      if (msg._hb === 'ping') {
        this.send({ _hb: 'pong', ts: msg.ts });
        return;
      }
      if (msg._hb === 'pong') {
        if (typeof msg.ts === 'number') {
          this.lastRttMs = Math.max(0, Date.now() - msg.ts);
        }
        return;
      }
      this._emit('Message', msg);
    }

    _onRelayCipherMessage(msg) {
      if (this.closed || msg.from !== this.peerId || msg.to !== this.myId) return;
      if (!this.opened && this.canUseRelay) {
        this._activateRelay();
      }
      this.relayRecvChain = this.relayRecvChain
        .then(async () => {
          if (this.closed) return;
          if (this.relayKeyPromise) await this.relayKeyPromise;
          const decoded = await decryptRelayPayload(
            msg,
            this.relayKey,
            this._relayAad(),
            this._relayFallbackSecret()
          );
          if (decoded && !this.closed) {
            this._handleIncomingAppMessage(decoded);
          }
        })
        .catch(() => {});
    }

    _markUnstable() {
      if (this.closed || this.isUnstable) return;
      this.isUnstable = true;
      this._emit('Unstable');
    }

    _markStable() {
      if (this.closed || !this.isUnstable) return;
      this.isUnstable = false;
      this._emit('Stable');
    }

    _startHeartbeat() {
      this._stopHeartbeat();
      this.lastActivityAt = Date.now();
      setTimeout(() => {
        if (!this.closed && this.opened) {
          this.send({ _hb: 'ping', ts: Date.now() });
        }
      }, 120);
      this.heartbeatTimer = setInterval(() => {
        if (this.closed || !this.opened) return;
        const idle = Date.now() - this.lastActivityAt;
        if (idle >= this.hbDeadMs) {
          this._handleClose('heartbeat_timeout');
          return;
        }
        if (idle >= this.hbWarnMs) {
          this._markUnstable();
        }
        this.send({ _hb: 'ping', ts: Date.now() });
      }, this.hbIntervalMs);
    }

    _stopHeartbeat() {
      clearInterval(this.heartbeatTimer);
      clearTimeout(this.disconnectedTimer);
      clearTimeout(this.probeTimer);
      this.heartbeatTimer = null;
      this.disconnectedTimer = null;
      this.probeTimer = null;
    }

    probeNow() {
      if (this.closed || !this.opened) return;
      const sentAt = Date.now();
      if (!this.send({ _hb: 'ping', ts: sentAt })) {
        this._handleClose('heartbeat_timeout');
        return;
      }
      clearTimeout(this.probeTimer);
      this.probeTimer = setTimeout(() => {
        if (!this.closed && this.opened && this.lastActivityAt < sentAt) {
          this._handleClose('heartbeat_timeout');
        }
      }, 3500);
    }

    _bindChannel(dc) {
      this.dc = dc;
      const fireOpen = () => {
        if (this.closed || this.opened) return;
        this.transport = 'webrtc';
        this.opened = true;
        clearTimeout(this.relayFallbackTimer);
        this.relayFallbackTimer = null;
        this._stopSignaling();
        this._startHeartbeat();
        this._emit('Open');
      };
      dc.onopen = fireOpen;
      dc.onclose = () => {
        if (this.transport === 'webrtc') this._handleClose('closed');
      };
      dc.onmessage = (e) => {
        if (this.transport !== 'webrtc') return;
        let msg = null;
        try {
          msg = JSON.parse(e.data);
        } catch (_) {
          return;
        }
        this._handleIncomingAppMessage(msg);
      };
      if (dc.readyState === 'open') {
        setTimeout(fireOpen, 0);
      }
    }

    _stopSignaling() {
      clearInterval(this.joinRetryTimer);
      clearTimeout(this.handshakeTimer);
      clearTimeout(this.relayFallbackTimer);
      this.joinRetryTimer = null;
      this.handshakeTimer = null;
      this.relayFallbackTimer = null;
      if (this.bus) {
        this.bus.close();
        this.bus = null;
      }
    }

    async _flushRemoteIce() {
      while (this.pendingRemoteIce.length > 0 && this.pc && !this.closed) {
        const cand = this.pendingRemoteIce.shift();
        try {
          await this.pc.addIceCandidate(cand);
        } catch (_) {}
      }
    }

    hostRoom(roomCode, options) {
      const code = normalizeRoomCode(roomCode) || generateRoomCode();
      const brokers = (options && options.brokers) || DEFAULT_BROKERS;
      this.role = 'host';
      this.roomCode = code;
      this.canUseRelay = true;
      this._ensureEcdhReady();

      this.bus = new SignalingBus(code, brokers, {
        onReady: () => {
          this._emit('RoomReady', code);
        },
        onMessage: (msg) => this._onHostSignal(msg),
        onAllFailed: () => {
          if (this.closed) return;
          if (this.opened && this.transport === 'relay') {
            this._handleClose('failed');
          } else if (!this.opened) {
            this._emit('SignalError', tr('lanErrNoBroker', null, '无法连接公共信令节点'));
          }
        },
      });
      this.bus.open();
      return code;
    }

    async _onHostSignal(msg) {
      if (this.closed || msg.from === this.myId) return;

      if (msg.sig === 'r') {
        this._onRelayCipherMessage(msg);
        return;
      }
      if (msg.sig === 'relay_go' && msg.to === this.myId && msg.from === this.peerId) {
        if (msg.pub) await this._prepareRelayKey(msg.pub);
        if (!this.opened) this._activateRelay();
        return;
      }

      if (this.opened) return;

      if (msg.sig === 'join') {
        if (this.peerId && this.peerId !== msg.from) return;
        if (msg.pub) this._prepareRelayKey(msg.pub);
        if (this.peerId === msg.from && this.localOfferSdp) {
          if (this.bus) {
            this.bus.publish({
              sig: 'offer',
              from: this.myId,
              to: this.peerId,
              sdp: this.localOfferSdp,
              pub: this.ecdhPair ? this.ecdhPair.pubB64 : null,
            });
            for (let i = 0; i < this.localIceCache.length; i++) {
              this.bus.publish({ sig: 'ice', from: this.myId, to: this.peerId, cand: this.localIceCache[i] });
            }
          }
          return;
        }

        this.peerId = msg.from;
        this._emit('PeerFound', msg.name || '');

        try {
          const ecdh = await this._ensureEcdhReady();
          if (msg.pub) this._prepareRelayKey(msg.pub);

          this.pc = this._createPC();
          this.remoteDescSet = false;
          this.pendingRemoteIce = [];
          this.localIceCache = [];

          this._bindChannel(this.pc.createDataChannel('ttt', { ordered: true }));
          this.pc.onicecandidate = (e) => {
            if (e.candidate && this.bus && !this.closed && !this.opened) {
              const cand = e.candidate.toJSON ? e.candidate.toJSON() : e.candidate;
              this.localIceCache.push(cand);
              this.bus.publish({ sig: 'ice', from: this.myId, to: this.peerId, cand });
            }
          };

          const offer = await this.pc.createOffer();
          await this.pc.setLocalDescription(offer);
          this.localOfferSdp = offer.sdp;
          if (this.bus) {
            this.bus.publish({
              sig: 'offer',
              from: this.myId,
              to: this.peerId,
              sdp: offer.sdp,
              pub: ecdh ? ecdh.pubB64 : null,
            });
          }

          clearTimeout(this.handshakeTimer);
          this.handshakeTimer = setTimeout(() => {
            if (!this.opened && !this.closed) {
              this._emit('SignalError', tr('lanErrDirectTimeout', null, '直连建立超时'));
            }
          }, 16000);
        } catch (err) {
          this._emit(
            'SignalError',
            tr('lanErrCreateFailed', { err: err && err.message ? err.message : err }, '创建连接失败')
          );
        }
        return;
      }

      if (msg.to !== this.myId || msg.from !== this.peerId) return;

      if (msg.sig === 'answer' && this.pc && this.pc.signalingState === 'have-local-offer') {
        try {
          if (msg.pub) await this._prepareRelayKey(msg.pub);
          const remoteSdp = shouldBlockP2pForTest() ? stripSdpCandidates(msg.sdp) : msg.sdp;
          await this.pc.setRemoteDescription({ type: 'answer', sdp: remoteSdp });
          this.remoteDescSet = true;
          if (!shouldBlockP2pForTest()) await this._flushRemoteIce();
          this._scheduleRelayFallback(this.relayFallbackMs);
        } catch (err) {
          if (this.canUseRelay) {
            this._triggerRelayFallback();
          } else {
            this._emit('SignalError', 'Handshake failed: ' + (err && err.message ? err.message : err));
          }
        }
      } else if (msg.sig === 'ice' && msg.cand && this.pc && !shouldBlockP2pForTest()) {
        if (this.remoteDescSet) {
          this.pc.addIceCandidate(msg.cand).catch(() => {});
        } else {
          this.pendingRemoteIce.push(msg.cand);
        }
      }
    }

    joinRoom(roomCode, myName, options) {
      const code = normalizeRoomCode(roomCode);
      if (code.length !== 6) {
        throw new Error(tr('lanErrNeed6Digits', null, '请输入完整的 6 位数字房间号'));
      }
      const opts = options || {};
      const brokers = opts.brokers || DEFAULT_BROKERS;
      const allowTakeover = Boolean(opts.allowTakeover);
      const noTimeout = Boolean(opts.noTimeout);
      const isFresh = opts.fresh !== undefined ? Boolean(opts.fresh) : !allowTakeover;

      this.role = 'guest';
      this.roomCode = code;
      this.allowTakeover = allowTakeover;
      this.canUseRelay = true;
      this._ensureEcdhReady();

      let offerReceived = false;
      const sendJoin = () => {
        if (!offerReceived && this.role === 'guest' && this.bus && !this.closed && !this.opened) {
          this.bus.publish({
            sig: 'join',
            from: this.myId,
            name: myName || '',
            fresh: isFresh,
            pub: this.ecdhPair ? this.ecdhPair.pubB64 : null,
          });
        }
      };

      this.bus = new SignalingBus(code, brokers, {
        onReady: () => {
          this._emit('Searching', code);
          this._ensureEcdhReady().then(() => {
            sendJoin();
            clearInterval(this.joinRetryTimer);
            this.joinRetryTimer = setInterval(sendJoin, noTimeout ? 2200 : 1400);
          });

          if (!noTimeout) {
            clearTimeout(this.handshakeTimer);
            this.handshakeTimer = setTimeout(() => {
              if (!this.opened && !this.closed) {
                const reason = offerReceived
                  ? tr('lanErrFoundNoDirect', null, '已找到房间，但直连建立失败')
                  : tr('lanErrRoomNotFound', { code: formatRoomCode(code) }, `未找到房间 ${formatRoomCode(code)}`);
                this._emit('SignalError', reason);
              }
            }, 15000);
          }
        },
        onMessage: (msg) => {
          if (msg.sig === 'r') {
            this._onRelayCipherMessage(msg);
            return;
          }
          if (this.role === 'host') {
            this._onHostSignal(msg);
            return;
          }
          if (
            this.allowTakeover &&
            !this.pc &&
            !this.opened &&
            msg.sig === 'join' &&
            msg.fresh === true &&
            msg.from &&
            msg.from !== this.myId
          ) {
            this.role = 'host';
            clearInterval(this.joinRetryTimer);
            this.joinRetryTimer = null;
            this._emit('PromotedToHost', msg.name || '');
            this._onHostSignal(msg);
            return;
          }
          if (msg.sig === 'offer' && msg.to === this.myId) offerReceived = true;
          this._onGuestSignal(msg);
        },
        onAllFailed: () => {
          if (this.closed) return;
          if (this.opened && this.transport === 'relay') {
            this._handleClose('failed');
          } else if (!this.opened) {
            this._emit('SignalError', tr('lanErrNoBroker', null, '无法连接公共信令节点'));
          }
        },
      });
      this.bus.open();
    }

    async _onGuestSignal(msg) {
      if (this.closed || msg.from === this.myId || msg.to !== this.myId) return;

      if (msg.sig === 'relay_go' && msg.from === this.peerId) {
        if (msg.pub) await this._prepareRelayKey(msg.pub);
        if (!this.opened) this._activateRelay();
        return;
      }

      if (this.opened) return;

      if (msg.sig === 'offer') {
        if (this.pc) return;
        this.peerId = msg.from;
        clearInterval(this.joinRetryTimer);
        this.joinRetryTimer = null;
        this._emit('PeerFound', '');

        try {
          const ecdh = await this._ensureEcdhReady();
          if (msg.pub) await this._prepareRelayKey(msg.pub);

          this.pc = this._createPC();
          this.remoteDescSet = false;
          this.pendingRemoteIce = [];

          this.pc.ondatachannel = (e) => this._bindChannel(e.channel);
          this.pc.onicecandidate = (e) => {
            if (e.candidate && this.bus && !this.closed && !this.opened) {
              const cand = e.candidate.toJSON ? e.candidate.toJSON() : e.candidate;
              this.bus.publish({ sig: 'ice', from: this.myId, to: this.peerId, cand });
            }
          };

          const remoteSdp = shouldBlockP2pForTest() ? stripSdpCandidates(msg.sdp) : msg.sdp;
          await this.pc.setRemoteDescription({ type: 'offer', sdp: remoteSdp });
          this.remoteDescSet = true;
          if (!shouldBlockP2pForTest()) await this._flushRemoteIce();

          const answer = await this.pc.createAnswer();
          await this.pc.setLocalDescription(answer);
          if (this.bus) {
            this.bus.publish({
              sig: 'answer',
              from: this.myId,
              to: this.peerId,
              sdp: answer.sdp,
              pub: ecdh ? ecdh.pubB64 : null,
            });
          }
          this._scheduleRelayFallback(this.relayFallbackMs + 1200);
        } catch (err) {
          if (this.canUseRelay) {
            this._triggerRelayFallback();
          } else {
            this._emit(
              'SignalError',
              tr('lanErrJoinFailed', { err: err && err.message ? err.message : err }, '加入房间失败')
            );
          }
        }
      } else if (msg.sig === 'ice' && msg.cand && !shouldBlockP2pForTest()) {
        if (this.pc && this.remoteDescSet) {
          this.pc.addIceCandidate(msg.cand).catch(() => {});
        } else {
          this.pendingRemoteIce.push(msg.cand);
        }
      }
    }

    async _localCode(type) {
      await waitForIceGathering(this.pc);
      const sdp = this.pc.localDescription && this.pc.localDescription.sdp;
      if (!sdp || !/a=candidate:/.test(sdp)) {
        throw new Error(tr('lanErrNoLocalAddr', null, '未能获取本机网络地址'));
      }
      return encodeSignal(type, sdp);
    }

    async createInvite() {
      this.role = 'host';
      this.pc = this._createPC();
      this._bindChannel(this.pc.createDataChannel('ttt', { ordered: true }));
      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      return this._localCode('offer');
    }

    async acceptInvite(code) {
      const sig = await decodeSignal(code);
      if (sig.type !== 'offer') {
        throw new Error(tr('lanErrGotAnswerNotOffer', null, '请粘贴邀请码（以 TTT-O 开头）'));
      }
      this.role = 'guest';
      this.pc = this._createPC();
      this.pc.ondatachannel = (e) => this._bindChannel(e.channel);
      await this.pc.setRemoteDescription({ type: 'offer', sdp: sig.sdp });
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      return this._localCode('answer');
    }

    async completeInvite(code) {
      const sig = await decodeSignal(code);
      if (sig.type !== 'answer') {
        throw new Error(tr('lanErrGotOfferNotAnswer', null, '请粘贴应答码（以 TTT-A 开头）'));
      }
      if (!this.pc || this.pc.signalingState !== 'have-local-offer') {
        throw new Error(tr('lanErrRoomExpired', null, '房间已失效，请重新创建'));
      }
      await this.pc.setRemoteDescription({ type: 'answer', sdp: sig.sdp });
    }

    async getNetworkStats() {
      if (this.closed) return null;
      if (this.transport === 'relay') {
        const ep = this.bus ? this.bus.getActiveEndpoint() : null;
        const cipher = this.relayKey ? 'AES-256-GCM' : 'XOR-WSS';
        return {
          local: {
            address: cipher,
            port: null,
            protocol: 'WSS',
            candidateType: 'relay',
            isMdns: false,
            isCipherLabel: true,
          },
          remote: ep
            ? {
                address: ep.host,
                port: ep.port,
                protocol: 'WSS',
                candidateType: 'relay',
                isMdns: false,
              }
            : null,
          rttMs: this.lastRttMs,
          protocol: 'WSS',
          routeType: 'relay',
          encrypted: cipher,
        };
      }
      if (!this.pc || typeof this.pc.getStats !== 'function') return null;
      try {
        const stats = await this.pc.getStats();
        return extractNetworkStats(stats, this.lastRttMs);
      } catch (_) {
        return this.lastRttMs != null
          ? { local: null, remote: null, rttMs: this.lastRttMs, protocol: 'UDP', routeType: '' }
          : null;
      }
    }

    send(obj) {
      if (this.closed) return false;
      if (this.transport === 'relay') {
        if (!this.bus || !this.peerId) return false;
        this.relaySendChain = this.relaySendChain
          .then(async () => {
            if (this.closed || !this.bus) return;
            if (this.relayKeyPromise) await this.relayKeyPromise;
            const cipher = await encryptRelayPayload(
              obj,
              this.relayKey,
              this._relayAad(),
              this._relayFallbackSecret()
            );
            if (!this.closed && this.bus) {
              this.bus.publish({
                sig: 'r',
                from: this.myId,
                to: this.peerId,
                enc: cipher.enc,
                iv: cipher.iv,
                ct: cipher.ct,
              });
            }
          })
          .catch(() => {});
        return true;
      }
      if (this.dc && this.dc.readyState === 'open') {
        try {
          this.dc.send(JSON.stringify(obj));
          return true;
        } catch (_) {
          return false;
        }
      }
      return false;
    }

    close() {
      this.closed = true;
      this._stopSignaling();
      this._stopHeartbeat();
      try {
        if (this.dc) this.dc.close();
      } catch (_) {}
      try {
        if (this.pc) this.pc.close();
      } catch (_) {}
    }

    _handleClose(reason) {
      if (this.closed) return;
      this.close();
      this._emit('Close', reason);
    }
  }

  function isMovePrefix(shorter, longer) {
    if (shorter.length > longer.length) return false;
    for (let i = 0; i < shorter.length; i++) {
      if (shorter[i] !== longer[i]) return false;
    }
    return true;
  }

  function isValidMoveList(moves, EngineCtor, variant) {
    if (!Array.isArray(moves)) return false;
    if (!EngineCtor) return true;
    const eng = new EngineCtor(variant || 'classic');
    for (let i = 0; i < moves.length; i++) {
      if (!eng.makeMove(moves[i])) return false;
    }
    return true;
  }

  function reconcileMoves(localMoves, remoteMoves, isHost, EngineCtor, variant) {
    const local = Array.isArray(localMoves) ? localMoves : [];
    const remote = Array.isArray(remoteMoves) ? remoteMoves : [];

    if (local.length === remote.length && isMovePrefix(local, remote)) {
      return { source: 'same', moves: local };
    }
    if (local.length < remote.length && isMovePrefix(local, remote) && isValidMoveList(remote, EngineCtor, variant)) {
      return { source: 'remote', moves: remote };
    }
    if (remote.length < local.length && isMovePrefix(remote, local) && isValidMoveList(local, EngineCtor, variant)) {
      return { source: 'local', moves: local };
    }
    if (isHost) {
      return { source: 'local', moves: local };
    }
    return isValidMoveList(remote, EngineCtor, variant)
      ? { source: 'remote', moves: remote }
      : { source: 'local', moves: local };
  }

  function formatCandidateEndpoint(cand) {
    if (!cand) return null;
    const rawAddr = cand.address || cand.ip || '';
    const port = cand.port !== undefined && cand.port !== null ? Number(cand.port) : null;
    const isMdns = /\.local$/i.test(rawAddr);
    return {
      address: rawAddr,
      port,
      protocol: String(cand.protocol || 'udp').toUpperCase(),
      candidateType: cand.candidateType || '',
      networkType: cand.networkType || '',
      isMdns,
    };
  }

  function extractNetworkStats(statsMap, fallbackRttMs) {
    if (!statsMap || typeof statsMap.forEach !== 'function') return null;

    let selectedPairId = null;
    let activePair = null;
    const byId = new Map();

    statsMap.forEach((report) => {
      if (!report || !report.id) return;
      byId.set(report.id, report);
      if (report.type === 'transport' && report.selectedCandidatePairId) {
        selectedPairId = report.selectedCandidatePairId;
      }
    });

    if (selectedPairId && byId.has(selectedPairId)) {
      activePair = byId.get(selectedPairId);
    }

    if (!activePair) {
      byId.forEach((report) => {
        if (report.type !== 'candidate-pair') return;
        if (report.state === 'succeeded' && (report.nominated || report.selected)) {
          activePair = report;
        } else if (!activePair && report.state === 'succeeded') {
          activePair = report;
        }
      });
    }

    const local = activePair ? formatCandidateEndpoint(byId.get(activePair.localCandidateId)) : null;
    const remote = activePair ? formatCandidateEndpoint(byId.get(activePair.remoteCandidateId)) : null;

    let rttMs = null;
    if (
      activePair &&
      typeof activePair.currentRoundTripTime === 'number' &&
      !Number.isNaN(activePair.currentRoundTripTime)
    ) {
      rttMs = activePair.currentRoundTripTime * 1000;
    } else if (typeof fallbackRttMs === 'number' && !Number.isNaN(fallbackRttMs)) {
      rttMs = fallbackRttMs;
    }

    const protocol = (local && local.protocol) || (remote && remote.protocol) || 'UDP';
    const routeType = (local && local.candidateType) || (remote && remote.candidateType) || '';

    return {
      local,
      remote,
      rttMs,
      protocol,
      routeType,
      bytesSent: activePair && typeof activePair.bytesSent === 'number' ? activePair.bytesSent : null,
      bytesReceived:
        activePair && typeof activePair.bytesReceived === 'number' ? activePair.bytesReceived : null,
    };
  }

  const TTTLAN = {
    Connection: LanConnection,
    isSupported,
    generateRoomCode,
    normalizeRoomCode,
    formatRoomCode,
    deriveTopic,
    encodeSignal,
    decodeSignal,
    reconcileMoves,
    extractNetworkStats,
    _crypto: {
      createEcdhKeyPair,
      deriveAesRelayKey,
      encryptRelayPayload,
      decryptRelayPayload,
    },
    _mqtt: {
      encodeVarInt,
      decodeVarInt,
      buildConnectPacket,
      buildSubscribePacket,
      buildPublishPacket,
      parseMqttPackets,
    },
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TTTLAN;
  }
  global.TTTLAN = TTTLAN;
})(typeof window !== 'undefined' ? window : globalThis);
