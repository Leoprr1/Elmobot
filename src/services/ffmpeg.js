/**
 * Servicios de procesamiento de media con ffmpeg + sharp.
 * Versión optimizada y estable para stickers (imagen + video + auto-recorte + escala a 360p antes de bajar FPS).
 * @author leo
 */

const fs = require("node:fs");
const path = require("node:path");
const https = require("https");
const http = require("http");
const ffmpeg = require("fluent-ffmpeg");
const sharp = require("sharp");
const { exec } = require("node:child_process");

// Binario centralizado
const ffmpegPath = require("@ffmpeg-installer/ffmpeg").path;
ffmpeg.setFfmpegPath(ffmpegPath);

const { getRandomNumber } = require("../utils");
const { errorLog } = require("../utils/logger");
const { TEMP_DIR } = require("../config");

// Límite estricto de 1 MB para el sticker final (y margen seguro para audio)
const MAX_STICKER_BYTES = 1024 * 1024;
const MAX_SOUND_STICKER_BYTES = 920 * 1024;
const MAX_VIDEO_STICKER_SECONDS = 10;

class FfmpegService {
  constructor() {
    this.tempDir = TEMP_DIR;
  }

  // -------------------
  // CREAR RUTA TEMPORAL
  // -------------------
  async _createTempFilePath(extension = "png") {
    return path.join(
      this.tempDir,
      `${getRandomNumber(10000, 99999)}.${extension}`
    );
  }

  // -------------------
  // DESCARGAR IMAGEN DESDE URL
  // -------------------
  async downloadImage(url, outputPath) {
    return new Promise((resolve, reject) => {
      const client = url.startsWith("https") ? https : http;
      client
        .get(url, (res) => {
          if (res.statusCode !== 200)
            return reject(new Error(`HTTP ${res.statusCode}`));
          const file = fs.createWriteStream(outputPath);
          res.pipe(file);
          file.on("finish", () => {
            file.close(resolve);
          });
        })
        .on("error", reject);
    });
  }

  // -------------------
  // EJECUTAR FFmpeg (SIN VENTANA DE CMD)
  // -------------------
  _runFfmpeg(inputPath, outputPath, options = []) {
    return new Promise((resolve, reject) => {
      const command = ffmpeg(inputPath)
        .outputOptions(options)
        .save(outputPath);

      // ⚡ Ocultar ventana de CMD para fluidez en Windows
      if (command._process) {
        command._process.options = {
          ...command._process.options,
          windowsHide: true,
          creationFlags: 0x08000000,
        };
      }

      command
        .on("end", () => resolve(outputPath))
        .on("error", (err) => {
          errorLog("FFmpeg error:", err);
          reject(err);
        });
    });
  }

  // -------------------
  // FILTROS DE IMAGEN
  // -------------------
  async applyBlur(inputPath, intensity = "7:5") {
    const outputPath = await this._createTempFilePath();
    return this._runFfmpeg(inputPath, outputPath, [`-vf boxblur=${intensity}`]);
  }

  async convertToGrayscale(inputPath) {
    const outputPath = await this._createTempFilePath();
    return this._runFfmpeg(inputPath, outputPath, ["-vf format=gray"]);
  }

  async mirrorImage(inputPath) {
    const outputPath = await this._createTempFilePath();
    return this._runFfmpeg(inputPath, outputPath, ["-vf hflip"]);
  }

  async adjustContrast(inputPath, contrast = 1.2) {
    const outputPath = await this._createTempFilePath();
    return this._runFfmpeg(inputPath, outputPath, [`-vf eq=contrast=${contrast}`]);
  }

  async applyPixelation(inputPath) {
    const outputPath = await this._createTempFilePath();
    return this._runFfmpeg(inputPath, outputPath, [
      "-vf scale=iw/6:ih/6,scale=iw*6:iw*6:flags=neighbor",
    ]);
  }

  // -------------------
  // DETECTAR SI WEBP ES ANIMADO
  // -------------------
  async isWebpAnimated(inputPath) {
    try {
      const metadata = await sharp(inputPath, { animated: true }).metadata();
      return Boolean(metadata.pages && metadata.pages > 1);
    } catch {
      return false;
    }
  }

  // -------------------
  // CONVERTIR WEBP ANIMADO A MP4 (COMPATIBLE CON WHATSAPP)
  // -------------------
  async convertWebpToGif(inputPath, outputPath = null) {
    const tempGifPath = await this._createTempFilePath("gif");
    if (!outputPath) outputPath = await this._createTempFilePath("mp4");

    try {
      await sharp(inputPath, { animated: true })
        .gif({ loop: 0 })
        .toFile(tempGifPath);

      const options = [
        "-c:v libx264",
        "-pix_fmt yuv420p",
        "-vf scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-movflags +faststart",
      ];

      const result = await this._runFfmpeg(tempGifPath, outputPath, options);
      await this.cleanup(tempGifPath);
      return result;
    } catch (err) {
      await this.cleanup(tempGifPath);
      throw err;
    }
  }

  // -------------------
  // CONVERTIR WEBP A PNG (ESTÁTICO)
  // -------------------
  async convertWebpToPng(inputPath, outputPath = null) {
    if (!outputPath) outputPath = await this._createTempFilePath("png");

    try {
      await sharp(inputPath, { animated: false })
        .png()
        .toFile(outputPath);

      return outputPath;
    } catch {
      return this._runFfmpeg(inputPath, outputPath, ["-vcodec png"]);
    }
  }

  // -------------------
  // HELPER DE ESCALADO TRANSPARENTE
  // -------------------
  _buildStickerFilter(size = 512, fps = null) {
    const base =
      "format=yuva420p," +
      `scale=${size}:${size}:force_original_aspect_ratio=decrease,` +
      `pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`;
    return fps ? `${base},fps=${fps}` : base;
  }

  // -------------------
  // CONVERTIR A STICKER (TRANSPARENTE PRO + AUTO-RECORTE 10s)
  // -------------------
  async convertToSticker(inputPath, outputPath = null, isImage = false, encodeOpts = {}) {
    if (!outputPath) outputPath = await this._createTempFilePath("webp");

    const size = encodeOpts.size || 512;
    const fps = encodeOpts.fps || 12;
    const qscale = encodeOpts.qscale ?? (isImage ? 90 : 60);
    const maxSeconds = encodeOpts.maxSeconds || MAX_VIDEO_STICKER_SECONDS;
    const compressionLevel = encodeOpts.compressionLevel ?? 6;

    if (isImage) {
      const options = [
        "-vcodec libwebp",
        `-vf ${this._buildStickerFilter(size)}`,
        "-pix_fmt yuva420p",
        "-lossless 0",
        `-compression_level ${compressionLevel}`,
        `-qscale ${qscale}`,
      ];
      return this._runFfmpeg(inputPath, outputPath, options);
    }

    const options = [
      "-ss",
      "0",
      "-t",
      String(maxSeconds),
      "-vcodec libwebp",
      `-vf ${this._buildStickerFilter(size, fps)}`,
      "-pix_fmt yuva420p",
      "-loop 0",
      "-an",
      "-preset picture",
      "-lossless 0",
      `-compression_level ${compressionLevel}`,
      `-qscale ${qscale}`,
      "-metadata title=",
      "-metadata author=",
    ];
    return this._runFfmpeg(inputPath, outputPath, options);
  }

  // -------------------
  // CONVERTIR A STICKER AJUSTADO A <= maxBytes (RES 360p PRIMERO, FPS DESPUÉS)
  // -------------------
  async convertToStickerUnderLimit(
    inputPath,
    outputPath = null,
    isImage = false,
    maxBytes = MAX_STICKER_BYTES
  ) {
    if (!outputPath) outputPath = await this._createTempFilePath("webp");

    const profiles = isImage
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

    let lastSize = Infinity;

    for (const profile of profiles) {
      await this.cleanup(outputPath);
      await this.convertToSticker(inputPath, outputPath, isImage, profile);

      if (!fs.existsSync(outputPath)) continue;
      const size = fs.statSync(outputPath).size;
      lastSize = size;

      if (size <= maxBytes) {
        return { outputPath, size, profile };
      }
    }

    return { outputPath, size: lastSize, profile: profiles[profiles.length - 1] };
  }

  // -------------------
  // DETECTAR SI EL MEDIA TIENE PISTA DE AUDIO
  // -------------------
  async hasAudioStream(inputPath) {
    return new Promise((resolve) => {
      exec(
        `"${ffmpegPath}" -i "${inputPath}" 2>&1`,
        { windowsHide: true, creationFlags: 0x08000000 },
        (err, stdout, stderr) => {
          const output = stderr || stdout || "";
          resolve(/Audio:\s/i.test(output));
        }
      );
    });
  }

  // -------------------
  // EXTRAER AUDIO A OGG OPUS LIMPIO (MONO 48kHz, <=10s, <=920KB)
  // -------------------
  async extractAudioToOggOpus(
    inputPath,
    outputPath = null,
    maxSeconds = MAX_VIDEO_STICKER_SECONDS
  ) {
    if (!outputPath) outputPath = await this._createTempFilePath("ogg");

    const hasAudio = await this.hasAudioStream(inputPath);
    if (!hasAudio) return null;

    const bitrates = ["64k", "48k", "32k"];

    for (const bitrate of bitrates) {
      const options = [
        "-vn",
        "-map",
        "0:a:0?",
        "-fflags",
        "+genpts",
        "-avoid_negative_ts",
        "make_zero",
        "-map_metadata",
        "-1",
        "-t",
        String(maxSeconds),
        "-c:a",
        "libopus",
        "-application",
        "audio",
        "-ar",
        "48000",
        "-ac",
        "1",
        "-b:a",
        bitrate,
      ];

      try {
        await this._runFfmpeg(inputPath, outputPath, options);
        if (!fs.existsSync(outputPath)) continue;

        const stat = fs.statSync(outputPath);
        if (stat.size === 0) {
          await this.cleanup(outputPath);
          continue;
        }

        if (stat.size <= MAX_SOUND_STICKER_BYTES) {
          return outputPath;
        }
      } catch {
        await this.cleanup(outputPath);
      }
    }

    await this.cleanup(outputPath);
    return null;
  }

  // -------------------
  // OBTENER DURACIÓN (FIX WINDOWS OCULTO)
  // -------------------
  async getDuration(inputPath) {
    return new Promise((resolve) => {
      exec(
        `"${ffmpegPath}" -i "${inputPath}" 2>&1`,
        { windowsHide: true, creationFlags: 0x08000000 },
        (err, stdout, stderr) => {
          const output = stderr || stdout;
          if (!output) return resolve(0);

          const match = output.match(/Duration: (\d+):(\d+):([\d.]+)/);
          if (!match) return resolve(0);

          const hours = parseInt(match[1], 10);
          const minutes = parseInt(match[2], 10);
          const seconds = parseFloat(match[3]);

          resolve(hours * 3600 + minutes * 60 + seconds);
        }
      );
    });
  }

  // -------------------
  // CONVERTIR AUDIO A OGG OPUS (WhatsApp)
  // -------------------
  async convertToOggOpus(inputPath, outputPath = null) {
    if (!outputPath) outputPath = await this._createTempFilePath("ogg");

    const options = [
      "-vn",
      "-map",
      "0:a:0?",
      "-avoid_negative_ts",
      "make_zero",
      "-c:a",
      "libopus",
      "-ar",
      "48000",
      "-ac",
      "1",
      "-b:a",
      "64k",
    ];
    return this._runFfmpeg(inputPath, outputPath, options);
  }

  // -------------------
  // LIMPIEZA
  // -------------------
  async cleanup(filePath) {
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {}
    }
  }
}

module.exports = new FfmpegService();