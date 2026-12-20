/**
 * Comando sticker next-gen: detecta imagen/GIF/Video, auto-recorta videos largos a 10s,
 * baja resolución hasta 360p y calidad antes de reducir FPS para quedar en <=1MB (con metadatos),
 * soporta audio opcional vía STICKER_SOUND_MODE=experimental y limpia temporales.
 *
 * @author leo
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
const MAX_STICKER_BYTES = 1024 * 1024; // 1 MB máximo para evitar fallos de reproducción
const MAX_VIDEO_SECONDS = 10;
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

async function buildMetadataStickerUnderLimit(
  inputPath,
  outputPath,
  isImage,
  metadata,
  maxBytes = MAX_STICKER_BYTES
) {
  // Prioriza bajar resolución hasta 360p y calidad conservando 12 FPS; solo baja FPS si sigue > 1 MB
  const fallbackProfiles = isImage
    ? [
        { size: 512, qscale: 90, compressionLevel: 6 },
        { size: 512, qscale: 72, compressionLevel: 6 },
        { size: 420, qscale: 60, compressionLevel: 6 },
        { size: 360, qscale: 50, compressionLevel: 6 },
        { size: 360, qscale: 35, compressionLevel: 6 },
      ]
    : [
        { size: 512, fps: 12, qscale: 60, maxSeconds: 10, compressionLevel: 6 },
        { size: 512, fps: 12, qscale: 48, maxSeconds: 10, compressionLevel: 6 },
        { size: 420, fps: 12, qscale: 42, maxSeconds: 10, compressionLevel: 6 },
        { size: 360, fps: 12, qscale: 38, maxSeconds: 10, compressionLevel: 6 },
        { size: 360, fps: 12, qscale: 28, maxSeconds: 10, compressionLevel: 6 },
        { size: 360, fps: 10, qscale: 26, maxSeconds: 10, compressionLevel: 6 },
        { size: 360, fps: 8, qscale: 24, maxSeconds: 10, compressionLevel: 6 },
        { size: 360, fps: 6, qscale: 20, maxSeconds: 10, compressionLevel: 6 },
        { size: 360, fps: 4, qscale: 18, maxSeconds: 8, compressionLevel: 6 },
      ];

  let stickerPath = null;
  let lastSize = Infinity;

  for (const profile of fallbackProfiles) {
    await Ffmpeg.cleanup(outputPath);
    await Ffmpeg.convertToSticker(inputPath, outputPath, isImage, profile);

    if (!fs.existsSync(outputPath)) {
      throw new Error("FFmpeg no creó el archivo de salida");
    }

    const nextStickerPath = await addStickerMetadata(
      await fs.promises.readFile(outputPath),
      metadata
    );

    if (stickerPath && stickerPath !== nextStickerPath) {
      await Ffmpeg.cleanup(stickerPath);
    }
    stickerPath = nextStickerPath;

    const size = fs.existsSync(stickerPath)
      ? fs.statSync(stickerPath).size
      : Infinity;
    lastSize = size;

    if (size <= maxBytes) {
      return { stickerPath, size, profile };
    }
  }

  return {
    stickerPath,
    size: lastSize,
    profile: fallbackProfiles[fallbackProfiles.length - 1],
  };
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
  description:
    "Crea stickers de imagen, GIF o video (auto-recorta a 10s, ajusta a 360p y ≤1MB antes de bajar FPS)",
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
      // AUTO-RECORTE A 10s (SIN RECHAZAR VIDEOS LARGOS)
      // -------------------
      if (isVideo) {
        const duration = await Ffmpeg.getDuration(inputPath);
        if (duration > MAX_VIDEO_SECONDS) {
          console.log(
            `[STICKER] Video de ${duration.toFixed(1)}s auto-recortado a ${MAX_VIDEO_SECONDS}s`
          );
        }
      }

      // -------------------
      // CONVERTIR + AJUSTAR A 360p / <= 1 MB (CON METADATOS)
      // -------------------
      const built = await buildMetadataStickerUnderLimit(
        inputPath,
        outputPath,
        isImage,
        metadata,
        MAX_STICKER_BYTES
      );
      stickerPath = built.stickerPath;

      if (isVideo && built.profile?.fps) {
        console.log(
          `[STICKER] WebP final: ${(built.size / 1024).toFixed(1)} KB @ ${built.profile.fps} fps (${built.profile.size}px)`
        );
      }

      // -------------------
      // EXTRACCIÓN OPCIONAL DE AUDIO (SOLO VIDEO EN MODO EXPERIMENTAL)
      // -------------------
      if (isVideo && STICKER_SOUND_MODE === "experimental") {
        audioPath = await Ffmpeg.extractAudioToOggOpus(
          inputPath,
          null,
          MAX_VIDEO_SECONDS
        );
      }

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

