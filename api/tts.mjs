import { metric } from '@vercel/functions';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

export const maxDuration = 20;

const VOICE_BY_PERSONA_LANG = {
  robot: {
    zh: 'zh-CN-YunxiNeural',
    ja: 'ja-JP-KeitaNeural',
    en: 'en-US-GuyNeural',
    fr: 'fr-FR-HenriNeural',
    de: 'de-DE-ConradNeural',
    es: 'es-ES-AlvaroNeural',
  },
  dino: {
    zh: 'zh-CN-XiaoyiNeural',
    ja: 'ja-JP-NanamiNeural',
    en: 'en-US-AnaNeural',
    fr: 'fr-FR-DeniseNeural',
    de: 'de-DE-KatjaNeural',
    es: 'es-ES-ElviraNeural',
  },
};

const PROSODY_BY_TIER = {
  brilliant: { rate: '+8%', pitch: '+10Hz' },
  excellent: { rate: '+5%', pitch: '+6Hz' },
  good: { rate: '+3%', pitch: '+4Hz' },
  inaccuracy: { rate: '-4%', pitch: '+2Hz' },
  blunder: { rate: '+9%', pitch: '+12Hz' },
  idle: { rate: '+3%', pitch: '+4Hz' },
  poke: { rate: '+8%', pitch: '+10Hz' },
};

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
      lang = VOICE_BY_PERSONA_LANG[persona][body.lang] ? body.lang : 'zh';
      tier = PROSODY_BY_TIER[body.tier] ? body.tier : 'good';
    } else {
      const url = new URL(request.url);
      text = cleanText(url.searchParams.get('text'));
      const qPersona = url.searchParams.get('persona') || 'robot';
      const qLang = url.searchParams.get('lang') || 'zh';
      const qTier = url.searchParams.get('tier') || 'good';
      persona = qPersona === 'dino' ? 'dino' : 'robot';
      lang = VOICE_BY_PERSONA_LANG[persona][qLang] ? qLang : 'zh';
      tier = PROSODY_BY_TIER[qTier] ? qTier : 'good';
    }
  } catch (err) {
    console.error('[api/tts] Invalid request:', err);
    return Response.json({ error: 'Invalid request payload' }, { status: 400 });
  }

  if (!text) {
    return Response.json({ error: 'Missing text parameter' }, { status: 400 });
  }

  const voice = VOICE_BY_PERSONA_LANG[persona][lang];
  const prosody = PROSODY_BY_TIER[tier];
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
