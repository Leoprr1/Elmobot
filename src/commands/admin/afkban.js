/**
 @author leo
 */
const groupStats = require("../../database/groupStats");
const { BOT_NUMBER } = require("../../config");
const { onlyNumbers } = require("../../utils");
const { isBotOwner } = require("../../middlewares");

const AFK_LIMIT = 7 * 24 * 60 * 60 * 1000; // 7 días
const START_DELAY_MS = 10000; // 10 segundos antes de empezar
const KICK_INTERVAL_MS = 2000; // 2 segundos entre cada eliminado

// Guarda el estado activo por grupo para poder cancelar tanto el temporizador inicial como el intervalo
const activeAfkCleanups = new Map();

module.exports = {
  name: "afkban",
  description: "Expulsa usuarios que lleven más de 7 días AFK",
  commands: ["afkban"],

  handle: async ({
    args,
    socket,
    remoteJid,
    sendReply,
    sendSuccessReact,
    getGroupMetadata,
  }) => {
    if (!remoteJid.endsWith("@g.us")) {
      return sendReply("❌ Este comando solo funciona en grupos.");
    }

    const subCommand = args?.[0]?.toLowerCase();

    // 🛑 SUBCOMANDO: .afkban cancelar
    if (subCommand === "cancelar") {
      const currentTask = activeAfkCleanups.get(remoteJid);

      if (!currentTask) {
        return sendReply("ℹ️ No hay ninguna eliminación AFK activa o pendiente en este grupo.");
      }

      if (currentTask.timeout) clearTimeout(currentTask.timeout);
      if (currentTask.interval) clearInterval(currentTask.interval);
      activeAfkCleanups.delete(remoteJid);

      if (typeof sendSuccessReact === "function") await sendSuccessReact();

      return sendReply("🛑 Eliminación de usuarios AFK cancelada.");
    }

    if (activeAfkCleanups.has(remoteJid)) {
      return sendReply(
        "⚠️ Ya hay una eliminación de AFK pendiente o en curso en este grupo. Usá *.afkban cancelar* para detenerla."
      );
    }

    const stats = groupStats[remoteJid];

    if (!stats || Object.keys(stats).length === 0) {
      return sendReply("No hay datos AFK en este grupo.");
    }

    const metadata = await getGroupMetadata();
    const participants = metadata.participants;

    const now = Date.now();
    const toKick = [];

    for (const participant of participants) {
      const jid = participant.id;

      // 1. Ignorar administradores
      if (participant.admin) continue;

      // 2. Ignorar al Bot
      const number = onlyNumbers(jid);
      if (number === onlyNumbers(BOT_NUMBER)) continue;

      // 3. 🛡️ PROTECCIÓN ANTI-BAN AL OWNER
      const isTargetOwner = isBotOwner({
        userJid: jid,
        isLid: jid.endsWith("@lid"),
      });

      if (isTargetOwner) continue;

      const data = stats[jid];

      if (!data) continue;

      const afkTime = now - data.lastMessage;

      if (afkTime >= AFK_LIMIT) {
        toKick.push(jid);
      }
    }

    if (toKick.length === 0) {
      return sendReply("✅ No hay usuarios con más de 7 días AFK.");
    }

    const cleanupState = {
      timeout: null,
      interval: null,
    };

    activeAfkCleanups.set(remoteJid, cleanupState);

    if (typeof sendSuccessReact === "function") await sendSuccessReact();

    await sendReply(
      `⏳ En 10 segundos empieza la eliminación de los inactivos (${toKick.length} usuario(s)), para cancelar ejecute el comando *.afkban cancelar*`
    );

    cleanupState.timeout = setTimeout(() => {
      // Si se canceló justo antes de arrancar, salimos
      if (!activeAfkCleanups.has(remoteJid)) return;

      cleanupState.timeout = null;
      let kickedCount = 0;

      cleanupState.interval = setInterval(async () => {
        if (!activeAfkCleanups.has(remoteJid)) {
          clearInterval(cleanupState.interval);
          return;
        }

        if (toKick.length === 0) {
          clearInterval(cleanupState.interval);
          activeAfkCleanups.delete(remoteJid);

          try {
            await socket.sendMessage(remoteJid, {
              text: `✅ Limpieza finalizada: se eliminaron ${kickedCount} usuario(s) por estar AFK más de 7 días.`,
            });
          } catch (notifyErr) {
            console.error("[AFKBAN NOTIFY ERROR]", notifyErr);
          }
          return;
        }

        const targetJid = toKick.shift();

        try {
          await socket.groupParticipantsUpdate(remoteJid, [targetJid], "remove");
          delete stats[targetJid];
          kickedCount++;
        } catch (err) {
          console.error(`[AFKBAN ERROR] No se pudo eliminar a ${targetJid}:`, err);
        }
      }, KICK_INTERVAL_MS);
    }, START_DELAY_MS);
  },
};
