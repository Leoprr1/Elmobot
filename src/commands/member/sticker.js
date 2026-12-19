/**
 * Comando sticker next-gen: detecta imagen/GIF/Video y crea sticker WebP automáticamente.
 * Mantiene el envío normal intacto, habilita sonido opcional vía STICKER_SOUND_MODE=experimental
 * usando `sound: { url }` con fallback limpio al sticker estándar y limpieza de temporales.
 *
 * @author MRX + Dev Gui
 */
const fs = require("node:fs");
const path = require("node:path");
const { getRandomName } = require(`${BASE_DIR}/utils`);
const { addStickerMetadata } = require(`${BASE_DIR}/services/sticker`);
const { InvalidParameterError } = require(`${BASE_DIR}/errors`);
const { PREFIX, BOT_NAME, BOT_EMOJI, TEMP_DIR } = require(`${BASE_DIR}/config`);
const Ffmpeg = require(`${BASE_DIR}/services/ffmpeg`);

// "off": envía sticker estándar sin tocar compatibilidad.
// "experimental" (por defecto aquí): intenta adjuntar audio OGG Opus extraído de videos con sonido.
const STICKER_SOUND_MODE = process.env.STICKER_SOUND_MODE || "experimental";
const STALE_TEMP_MAX_AGE_MS = 5 * 60 * 1000; // 5 minutos para no pisar procesos activos
const CLEANABLE_EXTENSIONS = new Set([
  ".webp",
  ".ogg",
  ".mp4",
  ".gif",
  ".png",
  ".jpg",
  ".jpeg",
  ".tmp",
]);

function canSendSoundStickerToJid(remoteJid) {
  if (!remoteJid || typeof remoteJid !== "string") return false;
  if (remoteJid === "status@broadcast") return false;
  if (remoteJid.endsWith("@newsletter")) return false;
  if (remoteJid.endsWith("@bot")) return false;
  return true;
}

async function cleanupStaleTempFiles(
  referencePaths = [],
  maxAgeMs = STALE_TEMP_MAX_AGE_MS
) {
  const dirsToScan = new Set();

  if (TEMP_DIR && fs.existsSync(TEMP_DIR)) {
    dirsToScan.add(path.resolve(TEMP_DIR));
  }

  for (const filePath of referencePaths) {
    if (filePath) {
      dirsToScan.add(path.dirname(path.resolve(filePath)));
    }
  }

  const now = Date.now();

  for (const dir of dirsToScan) {
    try {
      const entries = await fs.promises.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (!CLEANABLE_EXTENSIONS.has(ext)) continue;

        const fullPath = path.join(dir, entry.name);
        try {
          const stat = await fs.promises.stat(fullPath);
          if (now - stat.mtimeMs >= maxAgeMs) {
            await Ffmpeg.cleanup(fullPath);
          }
        } catch {}
      }
    } catch {}
  }
}

async function cleanupAllTempFiles(paths, { sweepStale = false } = {}) {
  for (const filePath of paths) {
    if (filePath) {
      await Ffmpeg.cleanup(filePath);
    }
  }

  if (sweepStale) {
    await cleanupStaleTempFiles(paths);
  }
}

async function sendStickerWithOptionalAudio(
  socket,
  remoteJid,
  stickerPath,
  audioPath
) {
  const stickerBuffer = fs.readFileSync(stickerPath);

  if (
    STICKER_SOUND_MODE === "experimental" &&
    audioPath &&
    fs.existsSync(audioPath) &&
    canSendSoundStickerToJid(remoteJid)
  ) {
    try {
      await socket.sendMessage(remoteJid, {
        sticker: stickerBuffer,
        sound: { url: audioPath },
      });
      return;
    } catch (soundErr) {
      console.warn(
        "[STICKER] Falló envío con sound, usando sticker estándar:",
        soundErr?.message || soundErr
      );
    }
  }

  await socket.sendMessage(remoteJid, {
    sticker: stickerBuffer,
  });
}

module.exports = {
  name: "sticker",
  description: "Crea stickers de cualquier imagen, GIF o video ≤10s automáticamente",
  commands: ["f", "s", "sticker", "fig", "adhesivo", "calcomanía"],
  usage: `${PREFIX}sticker (marca o responde a media)`,
  handle: async ({
    isImage,
    isVideo,
    downloadImage,
    downloadVideo,
    webMessage,
    sendErrorReply,
    sendWaitReact,
    sendSuccessReact,
    remoteJid,
    socket,
    userJid,
  }) => {
    if (!isImage && !isVideo) {
      throw new InvalidParameterError(
        `¡Necesitas marcar o responder a una imagen/GIF/video!`
      );
    }

    await sendWaitReact();

    const username =
      webMessage.pushName ||
      webMessage.notifyName ||
      userJid.replace(/@s.whatsapp.net/, "");

    const metadata = {
      username,
      botName: `${BOT_EMOJI} ${BOT_NAME}`,
    };

    const outputPath = getRandomName("webp");
    let inputPath = null;
    let stickerPath = null;
    let audioPath = null;

    try {
      // -------------------
      // DESCARGA
      // -------------------
      inputPath = isImage
        ? await downloadImage(webMessage, getRandomName())
        : await downloadVideo(webMessage, getRandomName());

      // -------------------
      // VERIFICAR DURACIÓN PARA VIDEO/GIF
      // -------------------
      if (isVideo) {
        const duration = await Ffmpeg.getDuration(inputPath);
        if (duration > 10) {
          await cleanupAllTempFiles([inputPath, outputPath], {
            sweepStale: true,
          });
          return sendErrorReply(
            `¡El video/GIF tiene más de 10 segundos! Envía uno más corto.`
          );
        }
      }

      // -------------------
      // CONVERTIR A STICKER WEBP
      // -------------------
      await Ffmpeg.convertToSticker(inputPath, outputPath, isImage);

      if (!fs.existsSync(outputPath)) {
        throw new Error("FFmpeg no creó el archivo de salida");
      }

      // -------------------
      // EXTRACCIÓN OPCIONAL DE AUDIO (SOLO VIDEO EN MODO EXPERIMENTAL)
      // -------------------
      if (isVideo && STICKER_SOUND_MODE === "experimental") {
        audioPath = await Ffmpeg.extractAudioToOggOpus(inputPath, null, 10);
      }

      // -------------------
      // AGREGAR METADATOS
      // -------------------
      stickerPath = await addStickerMetadata(
        await fs.promises.readFile(outputPath),
        metadata
      );

      await sendSuccessReact();

      // -------------------
      // ENVIAR STICKER SIN CITA / SIN CONTORNO
      // -------------------
      await sendStickerWithOptionalAudio(
        socket,
        remoteJid,
        stickerPath,
        audioPath
      );

      // -------------------
      // LIMPIEZA (ACTUALES + RESIDUALES ANTIGUOS)
      // -------------------
      await cleanupAllTempFiles(
        [inputPath, outputPath, stickerPath, audioPath],
        { sweepStale: true }
      );
    } catch (err) {
      console.error("Error detallado en sticker:", err);
      await cleanupAllTempFiles(
        [inputPath, outputPath, stickerPath, audioPath],
        { sweepStale: true }
      );
      return sendErrorReply(`❌ Error al procesar el sticker: ${err.message}`);
    }
  },
};

