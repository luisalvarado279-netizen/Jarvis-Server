// Jarvis para Luis — servidor de IA y voz de nube.
// Una sola llave: GEMINI_API_KEY (variable de entorno). La llave NUNCA
// va en el codigo ni en el repo.
//
// Que hace:
//   - Chat con IA que busca en la web: Gemini (gemini-flash-lite-latest,
//     el modelo con más cuota gratuita; gemini-3-flash-preview se agota
//     con 429 tras pocas peticiones, y gemini-2.5-flash ya no está
//     disponible para usuarios nuevos). La búsqueda web NO usa la
//     herramienta google_search de Gemini, porque esa también devuelve
//     429 en el nivel gratuito: el servidor busca primero en DuckDuckGo
//     (gratis, sin llave) y pasa los resultados a Gemini en el prompt.
//     Devuelve la respuesta en español mexicano formal y las fuentes.
//   - Voz de nube: Gemini TTS (gemini-2.5-flash-preview-tts). Devuelve un
//     archivo WAV con la respuesta leida en voz alta.
//
// Voz elegida: Charon.
//   La lista de voces de Gemini TTS (docs de Google, ai.google.dev) describe:
//     Charon  = profunda y con autoridad ("deep, authoritative, serious")
//     Fenrir  = profunda y calmada en algunas listas, "excitable" en otras
//               (las descripciones se contradicen segun la fuente)
//     Gacrux = madura
//     Kore   = firme, pero FEMENINA (no sirve para la voz grave masculina
//               que pidio Luis)
//     Puck   = animada/joven, Zephyr = brillante, Leda = juvenil.
//   Charon es la opcion mas consistente para lo que pidio Luis: voz
//   masculina, grave, formal y serena, estilo mayordomo. NO es Milton
//   Wolch, NO es un clon de nadie: es una voz predefinida de Google.
//   Si Luis la escucha y no le convence, se cambia con la variable
//   GEMINI_TTS_VOICE (probar Fenrir o Gacrux). La voz del demo que le
//   gusto (avocado_v2:vdc_2561_es_mx) es el TTS interno de Muse y no se
//   puede instalar en Android ni usarla desde una app propia.
//
// Modelos (diciembre 2026, verificados en la documentacion de Google):
//   Chat: gemini-2.5-flash, endpoint
//     POST https://generativelanguage.googleapis.com/v1beta/models/
//          gemini-3-flash-preview:generateContent
//     con tools: [{ google_search: {} }]. Las fuentes llegan en
//     candidates[0].groundingMetadata.groundingChunks[].web {uri, title}.
//   TTS: gemini-2.5-flash-preview-tts, mismo endpoint :generateContent,
//     con generationConfig { responseModalities: ["AUDIO"],
//     speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } },
//                     languageCode: "es-MX" } }.
//     La respuesta trae audio PCM crudo (L16, 24 kHz, mono) en base64 en
//     candidates[0].content.parts[].inlineData.data. Este servidor lo
//     envuelve en un encabezado WAV para que lo pueda reproducir cualquier
//     navegador o Android sin decodificar PCM a mano.
//   Nota: Google ya documenta tambien gemini-3.8-flash-tts con un endpoint
//   nuevo (/v1beta/interactions). Si Google retira el modelo 2.5, se
//   cambia GEMINI_TTS_MODEL (y en ese caso habria que adaptar el formato
//   de la peticion al nuevo endpoint). Los modelos se pueden cambiar por
//   variables de entorno sin tocar el codigo.

'use strict';

const express = require('express');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.GEMINI_API_KEY || '';
const CHAT_MODEL = process.env.GEMINI_CHAT_MODEL || 'gemini-flash-lite-latest';
const TTS_MODEL = process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
const TTS_VOICE = process.env.GEMINI_TTS_VOICE || 'Charon';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

// ---------------------------------------------------------------------------
// Seguridad basica: CORS abierto por ahora (la app de GitHub Pages y el APK
// llaman desde cualquier origen). Si se abusa de la llave, cerrar esto a
// los dos origenes conocidos. Limite simple por IP para no agotar la
// cuota gratuita con un bucle accidental: 30 peticiones por minuto por IP.
// ---------------------------------------------------------------------------
app.use(cors()); // TODO: restringir a https://luisalvarado279-netizen.github.io si hay abuso
app.use(express.json({ limit: '100kb' }));

const hits = new Map(); // ip -> [timestamps]
app.use((req, res, next) => {
  const now = Date.now();
  const list = (hits.get(req.ip) || []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(req.ip, list);
  if (list.length > 30) {
    return res.status(429).json({
      error: 'Demasiadas peticiones, señor Alvarado. Espere un minuto e inténtelo de nuevo.',
    });
  }
  next();
});

// ---------------------------------------------------------------------------
// Ayudas
// ---------------------------------------------------------------------------
function missingKey(res) {
  return res.status(503).json({
    error:
      'Falta la llave de Gemini en el servidor (GEMINI_API_KEY). ' +
      'Sin ella no puedo buscar en la web ni hablar. Pídale a Luis que la configure en Railway.',
  });
}

function geminiUrl(model, action) {
  return `${GEMINI_BASE}/${encodeURIComponent(model)}:${action}?key=${encodeURIComponent(API_KEY)}`;
}

function systemPrompt(addressAs) {
  const hoy = new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City' });
  return (
    'Eres Jarvis, el asistente personal de Luis Antonio Alvarado Mendoza. ' +
    `Hoy es ${hoy} (hora de Monterrey). ` +
    'Hablas español mexicano, formal y cálido, de usted. ' +
    `Te diriges a quien habla como "${addressAs}". ` +
    'Uso personal y vida cotidiana solamente: casa, familia, horarios, mandados, ' +
    'cocina, música, películas, clima, noticias y conversación. ' +
    'Si te preguntan de trabajo, de GMVYKON, de SANY, de refacciones o de números ' +
    'de parte, responde amablemente que este Jarvis es solo para uso personal. ' +
    'Responde corto y claro, en español mexicano (nada de "vale", "vosotros" ni ' +
    'expresiones de España). Cuando la pregunta sea de actualidad o necesite un ' +
    'dato concreto, usa la búsqueda web y cita las fuentes al final. ' +
    'Nunca inventes precios, horarios, clima ni resultados: si no lo encontraste ' +
    'en la web, dilo tal cual. ' +
    'Si hay mensajes anteriores de la conversación, tenlos en cuenta para entender ' +
    'preguntas de seguimiento como "¿y mañana?" o "¿y ese cuánto cuesta?".'
  );
}

function cleanText(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

// Memoria de conversación: la app manda los últimos mensajes con la IA en
// `history` ([{role:"user"|"model", text}]). El servidor NO los guarda. Es
// opcional: una app que no lo mande (el APK 1.4) funciona igual que antes.
function cleanHistory(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const m of value.slice(-12)) {
    const role = m && (m.role === 'user' || m.role === 'model') ? m.role : '';
    const text = cleanText(m && m.text, 1000);
    // Gemini espera que empiece el usuario y que los turnos se alternen.
    if (!role || !text || role !== (out.length % 2 ? 'model' : 'user')) continue;
    out.push({ role, parts: [{ text }] });
  }
  if (out.length % 2) out.pop(); // el mensaje nuevo es del usuario
  return out;
}

// Qué buscar en la web, o '' si no hace falta. Una pregunta corta de
// seguimiento ("¿y mañana?") hereda el tema de la pregunta anterior.
function searchQuery(text, history) {
  if (needsWeb(text)) return text;
  const prev = history.length ? history[history.length - 2].parts[0].text : '';
  if (prev && needsWeb(prev) && text.length <= 60 && /^[¿\s]*(y|pero|entonces|para|en|ma[nñ]ana|hoy|ayer)(?![a-záéíóúñ])/i.test(text)) return `${prev} ${text}`;
  return '';
}

// DuckDuckGo entrega enlaces de redirección (//duckduckgo.com/l/?uddg=...):
// se saca la dirección real para que las fuentes abran bien.
function realUrl(href) {
  try {
    const u = new URL(href.replace(/&amp;/g, '&'), 'https://duckduckgo.com');
    const real = /(^|\.)duckduckgo\.com$/.test(u.hostname) ? u.searchParams.get('uddg') : u.href;
    return real && /^https?:\/\//.test(real) ? real : '';
  } catch {
    return '';
  }
}

// Búsqueda web gratis sin llave (DuckDuckGo). Devuelve [{title,url,snippet}].
// Solo se llama cuando la pregunta parece de actualidad/dato concreto.
async function webSearch(query) {
  try {
    const r = await fetch('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(query), {
      headers: { 'User-Agent': 'Mozilla/5.0 Jarvis-personal' },
      signal: AbortSignal.timeout(3000),
    });
    if (!r.ok) return [];
    const html = await r.text();
    const out = [];
    const re = /<a[^>]+class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>[\s\S]{0,600}?<a[^>]+class="result__snippet"[^>]*>(.*?)<\/a>/g;
    let m;
    while ((m = re.exec(html)) && out.length < 5) {
      const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
      const url = realUrl(m[1]);
      if (url) out.push({ title: strip(m[2]), url, snippet: strip(m[3]) });
    }
    return out;
  } catch {
    return [];
  }
}

function needsWeb(text) {
  // Solo información de actualidad: la búsqueda web es la parte lenta del
  // chat (varios segundos). NO se dispara para la hora, la fecha, saludos,
  // conversación general, ni "qué es / quién es" — esas las responde Gemini
  // solo. "Hoy" solo cuenta si va con clima o noticias.
  const t = text.toLowerCase();
  if (/clima|pron[oó]stico|lluv|noticia|noticias|precio|d[oó]lar|resultad|partido|tr[aá]fico|tr[aá]nsito|bolsa|tipo de cambio/i.test(t)) return true;
  if (/\bhoy\b/.test(t) && /clima|noticia|noticias|tiempo|hace|temperatura/i.test(t)) return true;
  if (/\bayer\b/.test(t) && /noticia|noticias|resultad|partido/i.test(t)) return true;
  return false;
}

// Envuelve PCM crudo (L16, 24 kHz, mono) en un WAV estandar.
function pcmToWav(pcmBuffer) {
  const sampleRate = 24000;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // tamano del bloque fmt
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // bytes por segundo
  header.writeUInt16LE(2, 32); // bytes por muestra (bloque)
  header.writeUInt16LE(16, 34); // bits por muestra
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

// ---------------------------------------------------------------------------
// GET / — pagina de estado
// ---------------------------------------------------------------------------
app.get('/', (req, res) => {
  res.type('html').send(`<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>Jarvis — servidor</title></head>
<body style="background:#050A14;color:#fff;font-family:system-ui,sans-serif;padding:2em">
<h1 style="color:#00D4FF">JARVIS — servidor en marcha</h1>
<p>IA con búsqueda web y voz de nube para Luis. Uso personal y vida cotidiana.</p>
<p>Estado de la llave: <strong>${API_KEY ? 'configurada' : 'FALTA (GEMINI_API_KEY)'}</strong></p>
<p>Modelo de chat: ${CHAT_MODEL} · Modelo de voz: ${TTS_MODEL} · Voz: ${TTS_VOICE}</p>
<p>App web: <a style="color:#00D4FF" href="https://luisalvarado279-netizen.github.io/Jarvis-Luis/">https://luisalvarado279-netizen.github.io/Jarvis-Luis/</a></p>
<p>Endpoints: GET /api/health · POST /api/chat · POST /api/tts</p>
</body></html>`);
});

// ---------------------------------------------------------------------------
// GET /api/health
// ---------------------------------------------------------------------------
app.get('/api/health', (req, res) => {
  res.json({ ok: true, keyConfigured: Boolean(API_KEY), chatModel: CHAT_MODEL, ttsModel: TTS_MODEL, voice: TTS_VOICE });
});

// ---------------------------------------------------------------------------
// POST /api/chat { text, profileName, addressAs, history? } -> { reply, sources }
// ---------------------------------------------------------------------------
app.post('/api/chat', async (req, res) => {
  const text = cleanText(req.body && req.body.text, 2000);
  const addressAs = cleanText(req.body && req.body.addressAs, 60) || 'señor Alvarado';
  const profileName = cleanText(req.body && req.body.profileName, 60) || 'Luis';
  if (!text) return res.status(400).json({ error: 'Escriba su mensaje, señor Alvarado.' });
  if (!API_KEY) return missingKey(res);

  try {
    let sources = [];
    let promptText = `(${profileName} pregunta) ${text}`;
    const history = cleanHistory(req.body && req.body.history);
    const query = searchQuery(text, history);
    if (query) {
      sources = await webSearch(query);
      if (sources.length) {
        promptText += '\n\nResultados web (úsalos y cita sus URLs al final, no inventes datos):\n' +
          sources.map((s, i) => `[${i + 1}] ${s.title} — ${s.url}\n${s.snippet}`).join('\n');
      }
    }
    const r = await fetch(geminiUrl(CHAT_MODEL, 'generateContent'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt(addressAs) }] },
        contents: [...history, { role: 'user', parts: [{ text: promptText }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 500 },
      }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = (data.error && data.error.message) || `Gemini respondió ${r.status}`;
      if (r.status === 429) {
        return res.status(502).json({ error: 'La cuota gratuita de Gemini se agotó por ahora, señor Alvarado. Espere un minuto e inténtelo de nuevo.' });
      }
      return res.status(502).json({ error: `No pude consultar la IA: ${msg}` });
    }
    const candidate = (data.candidates && data.candidates[0]) || {};
    const parts = (candidate.content && candidate.content.parts) || [];
    const reply = parts.map((p) => p.text || '').join('').trim();
    if (!reply) return res.status(502).json({ error: 'La IA no devolvió respuesta. Inténtelo de nuevo.' });
    return res.json({ reply, sources });
  } catch (err) {
    return res.status(502).json({ error: `No pude conectar con Gemini: ${err.message}` });
  }
});

// ---------------------------------------------------------------------------
// POST /api/tts { text } -> audio/wav (voz Charon, es-MX)
// El cliente reproduce a 1.12x; el archivo en si va a velocidad normal.
// ---------------------------------------------------------------------------
app.post('/api/tts', async (req, res) => {
  const text = cleanText(req.body && req.body.text, 2000);
  if (!text) return res.status(400).json({ error: 'No hay texto que leer en voz alta.' });
  if (!API_KEY) return missingKey(res);

  try {
    const r = await fetch(geminiUrl(TTS_MODEL, 'generateContent'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } },
            languageCode: 'es-MX',
          },
        },
      }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = (data.error && data.error.message) || `Gemini respondió ${r.status}`;
      return res.status(502).json({ error: `No pude generar la voz: ${msg}` });
    }
    const parts = (((data.candidates || [])[0] || {}).content || {}).parts || [];
    const audioPart = parts.find((p) => p.inlineData && p.inlineData.data);
    if (!audioPart) return res.status(502).json({ error: 'Gemini no devolvió audio. Inténtelo de nuevo.' });
    const pcm = Buffer.from(audioPart.inlineData.data, 'base64');
    res.type('audio/wav').send(pcmToWav(pcm));
  } catch (err) {
    return res.status(502).json({ error: `No pude conectar con Gemini: ${err.message}` });
  }
});

app.listen(PORT, () => {
  console.log(`Jarvis server en puerto ${PORT} | chat=${CHAT_MODEL} tts=${TTS_MODEL} voz=${TTS_VOICE} | llave=${API_KEY ? 'configurada' : 'FALTA'}`);
});
