/**
 @author leo
 */
const fs = require("node:fs");
const path = require("node:path");
const { PREFIX } = require(`${BASE_DIR}/config`);
const { InvalidParameterError, WarningError } = require(`${BASE_DIR}/errors`);
const { toUserJid, onlyNumbers } = require(`${BASE_DIR}/utils`);

const MAX_PER_WINDOW = 50; // Máximo 50 personas por ventana
const WINDOW_MS = 30 * 60 * 1000; // 30 minutos
const ACTION_INTERVAL_MS = 6000; // 6 segundos entre cada usuario para reducir rate-overlimit
const RATE_LIMIT_RETRY_MS = 10000; // 10 segundos de pausa si salta 429
const WA_CALL_TIMEOUT_MS = 8000; // 8 segundos máximo por llamada a Baileys
const GROUP_INVITE_CARD_TIMEOUT_MS = 4500; // 4.5 segundos para intentar tarjeta groupInvite

const QUEUE_FILE = path.join(BASE_DIR, "database", "pendingAddQueue.json");

const groupQuotaHistory = new Map();
const activeAddJobs = new Set();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function withTimeout(promise, ms, label = "operación WhatsApp") {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Timeout (${ms}ms) en ${label}`));
    }, ms);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timer);
  });
}

function readPendingQueue() {
  try {
    if (!fs.existsSync(QUEUE_FILE)) return {};
    const raw = fs.readFileSync(QUEUE_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (err) {
    console.error("[AGREGAR QUEUE READ ERROR]", err);
    return {};
  }
}

function writePendingQueue(data) {
  try {
    const dir = path.dirname(QUEUE_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(QUEUE_FILE, JSON.stringify(data, null, 2), "utf8");
  } catch (err) {
    console.error("[AGREGAR QUEUE WRITE ERROR]", err);
  }
}

function saveGroupPendingJob(groupJid, jobData) {
  const queue = readPendingQueue();
  if (
    !jobData ||
    !Array.isArray(jobData.remainingNumbers) ||
    jobData.remainingNumbers.length === 0
  ) {
    delete queue[groupJid];
  } else {
    queue[groupJid] = {
      ...jobData,
      updatedAt: Date.now(),
    };
  }
  writePendingQueue(queue);
}

function clearGroupPendingJob(groupJid) {
  const queue = readPendingQueue();
  if (queue[groupJid]) {
    delete queue[groupJid];
    writePendingQueue(queue);
  }
}

function getRecentTimestamps(groupJid, now = Date.now()) {
  const history = groupQuotaHistory.get(groupJid) || [];
  const valid = history.filter((ts) => now - ts < WINDOW_MS);
  groupQuotaHistory.set(groupJid, valid);
  return valid;
}

function recordActionTimestamp(groupJid, ts = Date.now()) {
  const valid = getRecentTimestamps(groupJid, ts);
  valid.push(ts);
  groupQuotaHistory.set(groupJid, valid);
}

function formatRemainingTime(ms) {
  const totalSeconds = Math.max(1, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes > 0 && seconds > 0) return `${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m`;
  return `${seconds}s`;
}

function isRateLimitError(err) {
  const code = String(err?.data || err?.status || err?.output?.statusCode || "");
  const msg = String(err?.message || "").toLowerCase();
  return (
    code === "429" ||
    msg.includes("rate-overlimit") ||
    msg.includes("rate limit")
  );
}

function getFailureReason(statusOrError) {
  if (isRateLimitError(statusOrError)) {
    return "límite temporal de WhatsApp (429)";
  }

  const code = String(
    statusOrError?.status || statusOrError?.output?.statusCode || ""
  );
  const msg = String(statusOrError?.message || "").toLowerCase();

  if (msg.includes("timeout")) return "WhatsApp no respondió a tiempo";
  if (msg.includes("enlace de invitación") || msg.includes("código de invitación"))
    return "no se pudo obtener un enlace válido del grupo";
  if (code === "409") return "ya está en el grupo";
  if (code === "408")
    return "salió recientemente o WhatsApp bloquea el ingreso directo";
  if (code === "403")
    return "privacidad activada o no se pudo enviar invitación";
  if (code === "401") return "el bot no tiene permisos de administrador";
  if (code === "400" || msg.includes("bad-request"))
    return "solicitud rechazada por WhatsApp";
  if (msg.includes("not-authorized")) return "sin permisos para invitar";
  return statusOrError?.message || "error desconocido al enviar invitación";
}

function normalizeInviteCode(rawCode) {
  if (typeof rawCode !== "string") return null;
  const cleaned = rawCode
    .trim()
    .replace(/^https?:\/\/chat\.whatsapp\.com\//i, "")
    .split(/[?#]/)[0]
    .trim();

  if (!/^[A-Za-z0-9_-]{10,}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

/**
 * Resuelve los JIDs privados reales del usuario en Baileys (PN @s.whatsapp.net y LID @lid).
 */
async function resolvePrivateTargetJids(socket, result, resolvedNumber, isLid) {
  const cleanNum = onlyNumbers(resolvedNumber || result?.jid || "");
  const pnJid =
    result?.jid && String(result.jid).endsWith("@s.whatsapp.net")
      ? result.jid
      : cleanNum
      ? `${cleanNum}@s.whatsapp.net`
      : null;

  let lidJid =
    result?.lid && String(result.lid).endsWith("@lid") ? result.lid : null;

  if (!lidJid && pnJid && socket?.signalRepository?.lidMapping?.getLIDForPN) {
    try {
      const mapped = await withTimeout(
        socket.signalRepository.lidMapping.getLIDForPN(pnJid),
        2500,
        "getLIDForPN"
      );
      if (mapped && String(mapped).endsWith("@lid")) {
        lidJid = mapped;
      }
    } catch {}
  }

  const ordered = [];
  const pushUnique = (jid) => {
    if (jid && !ordered.includes(jid)) ordered.push(jid);
  };

  // Para groupInvite priorizamos pnJid (@s.whatsapp.net) si existe y luego lidJid (@lid)
  pushUnique(pnJid);
  pushUnique(lidJid);

  return ordered;
}

async function fetchThumbnailWithTimeout(socket, groupJid, timeoutMs = 3000) {
  try {
    const ppUrl = await withTimeout(
      socket.profilePictureUrl(groupJid, "image"),
      timeoutMs,
      "profilePictureUrl"
    );
    if (!ppUrl) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(ppUrl, { signal: controller.signal });
      if (!res.ok) return null;
      return Buffer.from(await res.arrayBuffer());
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

async function fetchOfficialGroupInviteCode(socket, groupJid) {
  const raw = await withTimeout(
    socket.groupInviteCode(groupJid),
    WA_CALL_TIMEOUT_MS,
    "groupInviteCode"
  );
  return normalizeInviteCode(raw);
}

async function buildGroupContext(socket, groupJid) {
  const groupContext = {
    groupName: "el grupo",
    groupInviteCode: null,
    jpegThumbnail: null,
  };

  try {
    const metadata = await withTimeout(
      socket.groupMetadata(groupJid),
      WA_CALL_TIMEOUT_MS,
      "groupMetadata"
    );
    if (metadata?.subject) groupContext.groupName = metadata.subject;
  } catch {}

  try {
    const code = await fetchOfficialGroupInviteCode(socket, groupJid);
    if (code) {
      groupContext.groupInviteCode = code;
    }
  } catch (err) {
    console.warn(
      "[AGREGAR] No se pudo obtener inviteCode del grupo:",
      err?.message || err
    );
  }

  groupContext.jpegThumbnail = await fetchThumbnailWithTimeout(
    socket,
    groupJid,
    3000
  );
  return groupContext;
}

async function getGroupInviteCodeAndUrl(socket, groupJid, responseItem, groupContext) {
  let inviteCode = normalizeInviteCode(groupContext?.groupInviteCode);
  if (!inviteCode) {
    try {
      inviteCode = await fetchOfficialGroupInviteCode(socket, groupJid);
      if (inviteCode) {
        groupContext.groupInviteCode = inviteCode;
      }
    } catch {}
  }

  const content = Array.isArray(responseItem?.content?.content)
    ? responseItem.content.content
    : [];
  const addRequest = content.find((node) => node?.tag === "add_request");

  if (!inviteCode) {
    inviteCode = normalizeInviteCode(addRequest?.attrs?.code);
  }

  if (!inviteCode) {
    throw new Error(
      "No se pudo obtener un enlace de invitación válido del grupo"
    );
  }

  const inviteExpiration = addRequest?.attrs?.expiration
    ? Number(addRequest.attrs.expiration)
    : Math.floor(Date.now() / 1000) + 3 * 24 * 60 * 60;

  return {
    inviteCode,
    groupUrl: `https://chat.whatsapp.com/${inviteCode}`,
    inviteExpiration,
  };
}

/**
 * Cuando no se puede agregar directamente al usuario:
 * 1) Intenta enviar la tarjeta groupInvite priorizando el JID @s.whatsapp.net (y luego @lid) con timeout corto.
 * 2) Luego (y siempre) envía el mensaje privado con el enlace normal del grupo invitándolo a unirse.
 */
async function sendDirectGroupInvite(
  socket,
  groupJid,
  privateJids,
  responseItem,
  groupContext
) {
  const groupName = groupContext?.groupName || "el grupo";
  const { inviteCode, groupUrl, inviteExpiration } =
    await getGroupInviteCodeAndUrl(socket, groupJid, responseItem, groupContext);

  if (!Array.isArray(privateJids) || privateJids.length === 0) {
    throw new Error("No se encontró JID privado válido para el usuario");
  }

  const expirationUnix =
    Number.isFinite(Number(inviteExpiration)) && Number(inviteExpiration) > 0
      ? Number(inviteExpiration)
      : Math.floor(Date.now() / 1000) + 3 * 24 * 60 * 60;

  const groupInvitePayload = {
    groupInvite: {
      groupJid,
      inviteCode,
      inviteExpiration: expirationUnix,
      groupName,
      caption: `Te invitaron a unirte a *${groupName}*`,
      ...(groupContext?.jpegThumbnail
        ? { jpegThumbnail: groupContext.jpegThumbnail }
        : {}),
    },
  };

  let sentAny = false;
  let lastError = null;

  for (let i = 0; i < privateJids.length; i++) {
    const targetJid = privateJids[i];
    const perAttemptTimeout = i === 0 ? GROUP_INVITE_CARD_TIMEOUT_MS : 2500;

    try {
      console.log(
        `[AGREGAR] Enviando tarjeta groupInvite a ${targetJid} para ${groupJid}...`
      );
      await withTimeout(
        socket.sendMessage(targetJid, groupInvitePayload),
        perAttemptTimeout,
        `sendMessage(groupInvite -> ${targetJid})`
      );
      console.log(`[AGREGAR] Tarjeta groupInvite enviada OK a ${targetJid}`);
      sentAny = true;
      break;
    } catch (cardErr) {
      lastError = cardErr;
      console.warn(
        `[AGREGAR] groupInvite falló en ${targetJid}: ${cardErr?.message || cardErr}`
      );
    }
  }

  const inviteMessage =
    `📩 *Invitación al grupo*\n\n` +
    `Te invitamos a unirte al grupo *${groupName}*.\n\n` +
    `🔗 *Enlace del grupo:*\n${groupUrl}`;

  let textSent = false;
  for (const targetJid of privateJids) {
    try {
      console.log(
        `[AGREGAR] Enviando mensaje con enlace del grupo a ${targetJid} para *${groupName}*...`
      );
      await withTimeout(
        socket.sendMessage(targetJid, {
          text: inviteMessage,
        }),
        WA_CALL_TIMEOUT_MS,
        `sendMessage(group link -> ${targetJid})`
      );
      console.log(`[AGREGAR] Mensaje con enlace enviado OK a ${targetJid}`);
      sentAny = true;
      textSent = true;
      break;
    } catch (textErr) {
      lastError = textErr;
      console.warn(
        `[AGREGAR] Falló envío de enlace privado a ${targetJid}:`,
        textErr?.message || textErr
      );
    }
  }

  if (!sentAny && !textSent) {
    throw (
      lastError ||
      new Error("No se pudo enviar la invitación al chat privado del usuario")
    );
  }

  return privateJids[0];
}

async function resolveWhatsAppNumber(socket, number) {
  const candidates = [number];
  if (number.startsWith("549") && number.length > 10) {
    candidates.push(`54${number.slice(3)}`);
  }

  for (const candidate of candidates) {
    try {
      const list = await withTimeout(
        socket.onWhatsApp(candidate),
        WA_CALL_TIMEOUT_MS,
        `onWhatsApp(${candidate})`
      );
      const found = Array.isArray(list) ? list[0] : list;
      if (found && (found.exists || found.jid || found.lid)) {
        return { result: found, resolvedNumber: candidate };
      }
    } catch (err) {
      console.warn(
        `[AGREGAR] onWhatsApp falló para ${candidate}:`,
        err?.message || err
      );
    }
  }

  return { result: null, resolvedNumber: number };
}

async function tryGroupAdd(socket, remoteJid, jidToAdd, resolvedNumber) {
  return await withTimeout(
    socket.groupParticipantsUpdate(remoteJid, [jidToAdd], "add"),
    WA_CALL_TIMEOUT_MS,
    `groupParticipantsUpdate(${resolvedNumber})`
  );
}

async function processSingleTarget(
  socket,
  remoteJid,
  sendReply,
  isLid,
  number,
  groupContext,
  { notifyInvite = true, notifySingleResult = false } = {}
) {
  console.log(`[AGREGAR] Consultando WhatsApp para ${number}...`);
  const { result, resolvedNumber } = await resolveWhatsAppNumber(socket, number);

  if (!result) {
    console.log(`[AGREGAR] ${number} no figura en WhatsApp.`);
    return { status: "not_on_wa", number, reason: "no tiene WhatsApp" };
  }

  const jidToAdd =
    isLid && result.lid
      ? result.lid
      : result.jid || toUserJid(resolvedNumber);
  const privateJids = await resolvePrivateTargetJids(
    socket,
    result,
    resolvedNumber,
    isLid
  );

  console.log(`[AGREGAR] Intentando agregar ${resolvedNumber} (${jidToAdd})...`);

  let response;
  try {
    response = await tryGroupAdd(socket, remoteJid, jidToAdd, resolvedNumber);
  } catch (error) {
    console.error(
      `[AGREGAR] Error al agregar a ${resolvedNumber}:`,
      error?.message || error
    );

    if (isRateLimitError(error)) {
      console.log(
        `[AGREGAR] Rate limit en ${resolvedNumber}, pausando ${RATE_LIMIT_RETRY_MS}ms para reintentar...`
      );
      await sleep(RATE_LIMIT_RETRY_MS);
      try {
        response = await tryGroupAdd(socket, remoteJid, jidToAdd, resolvedNumber);
      } catch (retryErr) {
        console.error(
          `[AGREGAR] Reintento falló en ${resolvedNumber}:`,
          retryErr?.message || retryErr
        );
        return {
          status: "failed",
          number,
          reason: getFailureReason(retryErr),
        };
      }
    } else {
      try {
        await sendDirectGroupInvite(
          socket,
          remoteJid,
          privateJids,
          null,
          groupContext
        );
        recordActionTimestamp(remoteJid);
        if (notifyInvite) {
          await sendReply(`📩 Enviando invitación a *${number}*...`);
        }
        return { status: "invited", number };
      } catch (inviteError) {
        console.error(
          `[AGREGAR] Error al invitar a ${resolvedNumber}:`,
          inviteError?.message || inviteError
        );
        return {
          status: "failed",
          number,
          reason: getFailureReason(inviteError),
        };
      }
    }
  }

  const r = Array.isArray(response) ? response[0] : response;
  console.log(`[AGREGAR] Respuesta para ${resolvedNumber}:`, r?.status || r);

  if (r?.status === "200") {
    recordActionTimestamp(remoteJid);
    if (notifySingleResult) {
      await sendReply(`✅ Usuario *${number}* agregado exitosamente.`);
    }
    return { status: "added", number };
  }

  if (r?.status === "409") {
    return { status: "failed", number, reason: "ya está en el grupo" };
  }

  if (r?.status === "429") {
    return {
      status: "failed",
      number,
      reason: "límite temporal de WhatsApp (429)",
    };
  }

  try {
    await sendDirectGroupInvite(
      socket,
      remoteJid,
      privateJids,
      r,
      groupContext
    );
    recordActionTimestamp(remoteJid);
    if (notifyInvite) {
      await sendReply(`📩 Enviando invitación a *${number}*...`);
    }
    return { status: "invited", number };
  } catch (inviteErr) {
    console.error(
      `[AGREGAR] Error al enviar invitación a ${resolvedNumber}:`,
      inviteErr?.message || inviteErr
    );
    return {
      status: "failed",
      number,
      reason: getFailureReason(r?.status === "403" ? r : inviteErr),
    };
  }
}

function buildSummaryReport(summary) {
  let report =
    `📋 *Resumen:*\n` +
    `✅ Agregados: *${summary.added}*\n` +
    `📩 Invitaciones enviadas: *${summary.invited}*\n` +
    `⚠️ Sin WhatsApp: *${summary.notOnWaList.length}*\n` +
    `❌ Fallidos: *${summary.failedList.length}*`;

  if (summary.notOnWaList.length > 0) {
    report += `\n\n*No tienen WhatsApp:*\n${summary.notOnWaList.join("\n")}`;
  }

  if (summary.failedList.length > 0) {
    const failedLines = summary.failedList.map(
      (item) => `${item.number} (${item.reason})`
    );
    report += `\n\n*No se pudieron agregar:*\n${failedLines.join("\n")}`;
  }

  return report;
}

async function runSequentialBatch({
  socket,
  remoteJid,
  isLid,
  numbers,
  initialSummary = null,
  onSendMessage,
}) {
  if (activeAddJobs.has(remoteJid)) {
    return false;
  }

  activeAddJobs.add(remoteJid);

  const summary = initialSummary
    ? {
        added: Number(initialSummary.added) || 0,
        invited: Number(initialSummary.invited) || 0,
        notOnWaList: Array.isArray(initialSummary.notOnWaList)
          ? [...initialSummary.notOnWaList]
          : [],
        failedList: Array.isArray(initialSummary.failedList)
          ? [...initialSummary.failedList]
          : [],
      }
    : {
        added: 0,
        invited: 0,
        notOnWaList: [],
        failedList: [],
      };

  const remaining = [...numbers];
  saveGroupPendingJob(remoteJid, {
    isLid: Boolean(isLid),
    remainingNumbers: remaining,
    summary,
  });

  const groupContext = await buildGroupContext(socket, remoteJid);

  try {
    while (remaining.length > 0) {
      const currentNumber = remaining[0];

      try {
        const outcome = await processSingleTarget(
          socket,
          remoteJid,
          onSendMessage,
          isLid,
          currentNumber,
          groupContext,
          { notifyInvite: true, notifySingleResult: false }
        );

        if (outcome.status === "added") {
          summary.added++;
        } else if (outcome.status === "invited") {
          summary.invited++;
        } else if (outcome.status === "not_on_wa") {
          summary.notOnWaList.push(outcome.number);
        } else {
          summary.failedList.push({
            number: outcome.number,
            reason: outcome.reason,
          });
        }
      } catch (stepErr) {
        console.error(`[AGREGAR STEP ERROR] ${currentNumber}:`, stepErr);
        summary.failedList.push({
          number: currentNumber,
          reason: getFailureReason(stepErr),
        });
      }

      remaining.shift();
      if (remaining.length > 0) {
        saveGroupPendingJob(remoteJid, {
          isLid: Boolean(isLid),
          remainingNumbers: remaining,
          summary,
        });
        await sleep(ACTION_INTERVAL_MS);
      } else {
        clearGroupPendingJob(remoteJid);
      }
    }

    console.log("[AGREGAR] Lote finalizado, enviando resumen...");
    try {
      await onSendMessage(buildSummaryReport(summary));
    } catch (reportErr) {
      console.error("[AGREGAR SUMMARY ERROR]", reportErr);
    }

    return true;
  } finally {
    clearGroupPendingJob(remoteJid);
    activeAddJobs.delete(remoteJid);
  }
}

async function resumePendingAddJobs(socket) {
  const queue = readPendingQueue();
  const entries = Object.entries(queue);

  for (const [groupJid, job] of entries) {
    if (!Array.isArray(job?.remainingNumbers) || job.remainingNumbers.length === 0) {
      clearGroupPendingJob(groupJid);
      continue;
    }

    if (activeAddJobs.has(groupJid)) continue;

    const sendToGroup = async (text) => {
      await socket.sendMessage(groupJid, { text });
    };

    try {
      await sendToGroup(
        `🔄 Retomando agregado pendiente de *${job.remainingNumbers.length}* número(s)...`
      );
    } catch {}

    runSequentialBatch({
      socket,
      remoteJid: groupJid,
      isLid: Boolean(job.isLid),
      numbers: job.remainingNumbers,
      initialSummary: job.summary,
      onSendMessage: sendToGroup,
    });

    await sleep(1500);
  }
}

module.exports = {
  name: "agregar",
  description:
    "Agrega uno o varios participantes al grupo de forma secuencial (si no se puede, envía invitación directa al privado)",
  commands: ["agregar", "add"],
  usage: `${PREFIX}agregar 1123456789 1198765432`,
  resumePendingAddJobs,
  /**
   * @param {CommandHandleProps} props
   * @returns {Promise<void>}
   */
  handle: async ({
    args,
    fullArgs,
    socket,
    remoteJid,
    sendReply,
    isLid,
    isGroupWithLid,
  }) => {
    const effectiveIsLid = Boolean(isLid ?? isGroupWithLid);

    if (!args?.length && !fullArgs) {
      throw new InvalidParameterError("¡Debes proporcionar uno o más números!");
    }

    const firstArg = String(args?.[0] || "").toLowerCase();
    if (firstArg === "continuar" || firstArg === "reanudar") {
      const queue = readPendingQueue();
      const saved = queue[remoteJid];

      if (
        !saved ||
        !Array.isArray(saved.remainingNumbers) ||
        saved.remainingNumbers.length === 0
      ) {
        return sendReply("ℹ️ No hay números pendientes guardados en este grupo.");
      }

      if (activeAddJobs.has(remoteJid)) {
        return sendReply("⚠️ Ya hay un proceso de agregado en curso en este grupo.");
      }

      await sendReply(
        `🔄 Retomando *${saved.remainingNumbers.length}* número(s) pendiente(s) de a 1 cada *6s*...`
      );

      runSequentialBatch({
        socket,
        remoteJid,
        isLid: Boolean(saved.isLid ?? effectiveIsLid),
        numbers: saved.remainingNumbers,
        initialSummary: saved.summary,
        onSendMessage: sendReply,
      });
      return;
    }

    if (activeAddJobs.has(remoteJid)) {
      return sendReply(
        "⚠️ Ya hay un proceso de agregado en curso en este grupo. Esperá a que termine."
      );
    }

    const rawTokens = (fullArgs || args.join(" "))
      .split(/[\s,;]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    const uniqueNumbers = [];
    const seen = new Set();

    for (const token of rawTokens) {
      const cleaned = onlyNumbers(token);
      if (cleaned.length < 7 || cleaned.length > 15) {
        continue;
      }
      if (!seen.has(cleaned)) {
        seen.add(cleaned);
        uniqueNumbers.push(cleaned);
      }
    }

    if (!uniqueNumbers.length) {
      throw new InvalidParameterError("¡Número inválido!");
    }

    const now = Date.now();
    const recentTimestamps = getRecentTimestamps(remoteJid, now);
    const availableSlots = Math.max(0, MAX_PER_WINDOW - recentTimestamps.length);

    if (availableSlots === 0) {
      const oldestTs = recentTimestamps[0];
      const waitMs = WINDOW_MS - (now - oldestTs);
      throw new WarningError(
        `⏳ Se alcanzó el límite de *${MAX_PER_WINDOW}* agregados/invitaciones cada 30 minutos. Podrás volver a intentar en *${formatRemainingTime(waitMs)}*.`
      );
    }

    const targetsToProcess = uniqueNumbers.slice(0, availableSlots);
    const skippedByQuota = uniqueNumbers.length - targetsToProcess.length;

    if (targetsToProcess.length === 1) {
      activeAddJobs.add(remoteJid);
      try {
        const groupContext = await buildGroupContext(socket, remoteJid);
        const outcome = await processSingleTarget(
          socket,
          remoteJid,
          sendReply,
          effectiveIsLid,
          targetsToProcess[0],
          groupContext,
          { notifyInvite: true, notifySingleResult: true }
        );

        if (outcome.status === "not_on_wa") {
          await sendReply(
            `⚠️ No se pudo agregar a *${outcome.number}*: no tiene WhatsApp.`
          );
        } else if (outcome.status === "failed") {
          await sendReply(
            `❌ No se pudo agregar a *${outcome.number}*: ${outcome.reason}.`
          );
        }
      } finally {
        activeAddJobs.delete(remoteJid);
      }
      return;
    }

    let startMsg = `🚀 Iniciando agregado secuencial de *${targetsToProcess.length}* número(s) (1 por vez cada *6s*, cupo restante: *${availableSlots}/${MAX_PER_WINDOW}* en 30m).`;
    if (skippedByQuota > 0) {
      startMsg += `\n⚠️ *${skippedByQuota}* fuera por límite de ${MAX_PER_WINDOW} cada 30 minutos.`;
    }
    await sendReply(startMsg);

    runSequentialBatch({
      socket,
      remoteJid,
      isLid: effectiveIsLid,
      numbers: targetsToProcess,
      initialSummary: null,
      onSendMessage: sendReply,
    });
  },
};