# Jarvis — servidor de IA y voz de nube

Servidor para que el Jarvis de Luis sea una IA real en su APK de Android y en
su página de GitHub Pages: busca información en la web y habla con una voz
de nube, en vez de solo contestar lo básico con la voz del teléfono.

## Qué hace

- **Chat con IA y búsqueda web:** Gemini 2.5 Flash con Google Search
  grounding. Responde en español mexicano formal, llamando a Luis
  "señor Alvarado", y cita las fuentes cuando usa la web.
- **Voz de nube:** Gemini TTS (`gemini-2.5-flash-preview-tts`), voz **Charon**:
  masculina, grave y formal. No es Milton Wolch ni un clon de nadie: es
  una voz predefinida de Google. La voz del demo que le gustó a Luis
  (avocado_v2:vdc_2561_es_mx) es el TTS interno de Muse y no se puede
  instalar en Android ni usarla desde una app propia. Si Charon no le
  convence al escucharla, se cambia con `GEMINI_TTS_VOICE` (probar
  `Fenrir` o `Gacrux`).
- **Uso personal y vida cotidiana solamente.** Si le preguntan de trabajo,
  GMVYKON, SANY o refacciones, responde que este Jarvis es solo personal.
- **Una sola llave:** Google Gemini. La llave va solo en la variable de
  entorno `GEMINI_API_KEY`. Nunca va en el código ni en el repo.

## Endpoints

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/` | Página de estado del servidor |
| GET | `/api/health` | `{ok:true, keyConfigured, chatModel, ttsModel, voice}` |
| POST | `/api/chat` | `{text, profileName, addressAs}` → `{reply, sources:[{title,url}]}` |
| POST | `/api/tts` | `{text}` → audio WAV (voz Charon, es-MX, velocidad normal; el cliente lo reproduce a 1.12×) |

Sin llave, `/api/chat` y `/api/tts` responden un error claro en español
(503) y no inventan respuesta.

## Conseguir la llave gratis de Gemini

1. Entrar a Google AI Studio: https://aistudio.google.com/apikey
2. Iniciar sesión con su cuenta de Google.
3. "Create API key" y copiarla.
4. Guardarla solo en Railway (ver abajo) o en un archivo `.env` local.
   No la pegue en el chat, en GitHub ni en el código.

## Costos (revisar en AI Studio, no inventar cuotas)

- **Gemini:** el nivel gratuito (free tier) de AI Studio cubre uso personal
  como este. Las cuotas exactas (peticiones por minuto/día) cambian y se
  consultan en AI Studio; si se agotan, el servidor devuelve el error de
  Google tal cual. La búsqueda con grounding puede tener costo aparte
  fuera del nivel gratuito: revisar en AI Studio antes de usarlo mucho.
- **Railway:** Luis ya tiene un proxy ahí con $5 de crédito de prueba por
  30 días, sin tarjeta. Seguir después del trial requiere el plan Hobby,
  $5 USD al mes con tarjeta. Nada de esto se ha pagado ni contratado
  en este trabajo.

## Publicarlo en Railway

1. Subir este código a un repositorio (por ejemplo `Jarvis-server`) o
   desplegarlo desde la carpeta.
2. En Railway: New Project → Deploy from GitHub repo (o subir el código).
3. Variables (Settings → Variables): `GEMINI_API_KEY` con la llave de
   Google AI Studio. Opcional: `GEMINI_CHAT_MODEL`, `GEMINI_TTS_MODEL`,
   `GEMINI_TTS_VOICE`.
4. Railway pone el `PORT` solo. El comando de inicio es `npm start`.
5. Copiar la URL pública de Railway (algo como
   `https://jarvis-server-production.up.railway.app`) y ponerla en la
   app web de GitHub Pages y en el APK como base de la API.

## Correrlo en local

```bash
npm install
cp .env.example .env   # y poner la llave en .env (nunca subirlo a GitHub)
npm start
# Probar: curl http://localhost:3000/api/health
```

## Límites, dichos claro

- La voz es una voz de nube de Google (Charon), no la del demo ni un clon
  de Milton Wolch. Luis debe escucharla antes de decidir si le gusta.
- La búsqueda web depende de Gemini grounding: si Gemini decide no buscar,
  no hay fuentes. No se inventan fuentes.
- CORS está abierto por ahora para que puedan llamar la app de GitHub
  Pages y el APK. Hay un límite simple de 30 peticiones por minuto por IP.
  Si alguien abusa de la llave, hay que cerrar CORS a los dos orígenes
  conocidos y rotar la llave en AI Studio.
- El servidor no guarda conversaciones, recordatorios ni perfiles: eso
  sigue viviendo en cada aparato (APK / web). Solo responde chat y voz.
