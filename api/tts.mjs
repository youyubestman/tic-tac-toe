import { metric } from '@vercel/functions';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

export const maxDuration = 20;

// 自然清脆小萌娃（约 5～6 岁）音色与基础音调配置（全部经 msedge-tts 免费接口实测可用）：
// - robot: 🤖 萌萌男宝宝（清脆元气小男孩声线）
// - dino : 🦖 软萌女宝宝（甜美柔和偏奶萌小女孩声线）
const VOICE_CONFIG_BY_PERSONA_LANG = {
  robot: {
    zh: { voice: 'zh-CN-YunxiaNeural', basePitchHz: 8 },
    ja: { voice: 'ja-JP-NanamiNeural', basePitchHz: 12 },
    en: { voice: 'en-US-AnaNeural', basePitchHz: -8 },
    fr: { voice: 'fr-FR-EloiseNeural', basePitchHz: -6 },
    de: { voice: 'de-DE-TanjaNeural', basePitchHz: 18 },
    es: { voice: 'es-ES-XimenaNeural', basePitchHz: 18 },
  },
  dino: {
    zh: { voice: 'zh-CN-XiaoyiNeural', basePitchHz: 20 },
    ja: { voice: 'ja-JP-NanamiNeural', basePitchHz: 28 },
    en: { voice: 'en-US-AnaNeural', basePitchHz: 12 },
    fr: { voice: 'fr-FR-EloiseNeural', basePitchHz: 12 },
    de: { voice: 'de-DE-KatjaNeural', basePitchHz: 28 },
    es: { voice: 'es-ES-ElviraNeural', basePitchHz: 28 },
  },
};

const PROSODY_DELTA_BY_TIER = {
  brilliant: { rate: '+6%', pitchHz: 6 },
  excellent: { rate: '+4%', pitchHz: 4 },
  good: { rate: '+3%', pitchHz: 2 },
  inaccuracy: { rate: '-2%', pitchHz: -2 },
  blunder: { rate: '+6%', pitchHz: 8 },
  idle: { rate: '+2%', pitchHz: 2 },
  poke: { rate: '+6%', pitchHz: 6 },
};

function formatPitchHz(hz) {
  const rounded = Math.round(hz);
  return `${rounded >= 0 ? '+' : ''}${rounded}Hz`;
}

function buildProsody(basePitchHz, tier) {
  const delta = PROSODY_DELTA_BY_TIER[tier] || PROSODY_DELTA_BY_TIER.good;
  return {
    rate: delta.rate,
    pitch: formatPitchHz((basePitchHz || 0) + delta.pitchHz),
  };
}

const MAX_TEXT_LENGTH = 260;

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function cleanText(raw) {
  return String(raw || '')
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT_LENGTH);
}

async function synthesizeWithAzureOfficial(text, voice, prosody) {
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  if (!key || !region) return null;

  const locale = voice.split('-').slice(0, 2).join('-');
  const ssml = `<speak version="1.0" xml:lang="${locale}"><voice name="${voice}"><prosody rate="${prosody.rate}" pitch="${prosody.pitch}">${escapeXml(text)}</prosody></voice></speak>`;

  const resp = await fetch(
    `https://${encodeURIComponent(region)}.tts.speech.microsoft.com/cognitiveservices/v1`,
    {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': key,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        'User-Agent': 'FamilyTicTacToeCoach/1.0',
      },
      body: ssml,
      signal: AbortSignal.timeout(10000),
    }
  );
  if (!resp.ok) {
    throw new Error(`Azure TTS HTTP ${resp.status}`);
  }
  return Buffer.from(await resp.arrayBuffer());
}

async function synthesizeWithEdgeNeural(text, voice, prosody) {
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 8000,
    synthesisTimeoutMs: 12000,
  });
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(escapeXml(text), {
      rate: prosody.rate,
      pitch: prosody.pitch,
    });
    const chunks = [];
    await new Promise((resolve, reject) => {
      audioStream.on('data', (chunk) => chunks.push(chunk));
      audioStream.on('end', resolve);
      audioStream.on('error', reject);
    });
    const buf = Buffer.concat(chunks);
    if (!buf.length) {
      throw new Error('Empty audio buffer from Edge Neural TTS');
    }
    return buf;
  } finally {
    tts.close();
  }
}

async function handleRequest(request) {
  const startedAt = performance.now();
  let lang = 'zh';
  let tier = 'good';
  let persona = 'robot';
  let text = '';

  try {
    if (request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      text = cleanText(body.text);
      persona = body.persona === 'dino' ? 'dino' : 'robot';
      lang = VOICE_CONFIG_BY_PERSONA_LANG[persona][body.lang] ? body.lang : 'zh';
      tier = PROSODY_DELTA_BY_TIER[body.tier] ? body.tier : 'good';
    } else {
      const url = new URL(request.url);
      text = cleanText(url.searchParams.get('text'));
      const qPersona = url.searchParams.get('persona') || 'robot';
      const qLang = url.searchParams.get('lang') || 'zh';
      const qTier = url.searchParams.get('tier') || 'good';
      persona = qPersona === 'dino' ? 'dino' : 'robot';
      lang = VOICE_CONFIG_BY_PERSONA_LANG[persona][qLang] ? qLang : 'zh';
      tier = PROSODY_DELTA_BY_TIER[qTier] ? qTier : 'good';
    }
  } catch (err) {
    console.error('[api/tts] Invalid request:', err);
    return Response.json({ error: 'Invalid request payload' }, { status: 400 });
  }

  if (!text) {
    return Response.json({ error: 'Missing text parameter' }, { status: 400 });
  }

  const voiceCfg = VOICE_CONFIG_BY_PERSONA_LANG[persona][lang];
  const voice = voiceCfg.voice;
  const prosody = buildProsody(voiceCfg.basePitchHz, tier);
  let provider = 'edge-neural';

  try {
    let audioBuffer = null;
    if (process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION) {
      provider = 'azure-speech';
      try {
        audioBuffer = await synthesizeWithAzureOfficial(text, voice, prosody);
      } catch (azureErr) {
        console.error('[api/tts] Azure Speech failed, falling back to Edge Neural:', azureErr);
        provider = 'edge-neural';
      }
    }

    if (!audioBuffer) {
      audioBuffer = await synthesizeWithEdgeNeural(text, voice, prosody);
    }

    const durationMs = Math.round(performance.now() - startedAt);
    metric('tts.requests', 1, { outcome: 'success', lang, persona, provider });
    metric('tts.duration_ms', durationMs, { outcome: 'success', lang, persona, provider });

    return new Response(audioBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Content-Length': String(audioBuffer.length),
        'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400',
        'X-TTS-Provider': provider,
        'X-TTS-Voice': voice,
      },
    });
  } catch (err) {
    const durationMs = Math.round(performance.now() - startedAt);
    console.error('[api/tts] Synthesis failed:', {
      lang,
      persona,
      voice,
      tier,
      message: err?.message || String(err),
    });
    metric('tts.requests', 1, { outcome: 'error', lang, persona, provider });
    metric('tts.duration_ms', durationMs, { outcome: 'error', lang, persona, provider });
    return Response.json({ error: 'TTS synthesis failed' }, { status: 502 });
  }
}

export async function GET(request) {
  return handleRequest(request);
}

export async function POST(request) {
  return handleRequest(request);
}
