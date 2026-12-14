const fs = require('node:fs/promises');

class TelegramDeliveryError extends Error {
  constructor(message, code = 'telegram_delivery_failed', { httpStatus = null, telegramErrorCode = null } = {}) {
    super(message);
    this.name = 'TelegramDeliveryError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.telegramErrorCode = telegramErrorCode;
  }
}

function configuredTelegram() {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim() && process.env.TELEGRAM_CHAT_ID?.trim());
}

function classifyTelegramRejection(response, payload) {
  const httpStatus = Number.isInteger(response.status) ? response.status : null;
  const telegramErrorCode = Number.isInteger(payload?.error_code) ? payload.error_code : httpStatus;
  const description = String(payload?.description || '').toLowerCase();
  const details = { httpStatus, telegramErrorCode };

  if (httpStatus === 401 || telegramErrorCode === 401) {
    return new TelegramDeliveryError('Telegram rejected bot authentication. Check TELEGRAM_BOT_TOKEN in Render.', 'telegram_invalid_token', details);
  }
  if (description.includes('chat not found')) {
    return new TelegramDeliveryError('Telegram cannot find the configured chat. Check TELEGRAM_CHAT_ID and send /start to the bot in that private chat.', 'telegram_chat_not_found', details);
  }
  if (description.includes('bot was blocked') || description.includes('bot is blocked')) {
    return new TelegramDeliveryError('The Telegram user has blocked this bot. Unblock the bot in Telegram, then retry.', 'telegram_bot_blocked', details);
  }
  if (description.includes("can't initiate conversation") || description.includes('cannot initiate conversation')) {
    return new TelegramDeliveryError('The private conversation has not been started. Open the bot in Telegram and send /start, then retry.', 'telegram_bot_not_started', details);
  }
  if (httpStatus === 403 || description.includes('not enough rights') || description.includes('not a member') || description.includes('administrator rights')) {
    return new TelegramDeliveryError('Telegram denied the bot permission to send to this chat. Check the bot’s access to the configured chat.', 'telegram_permission_denied', details);
  }
  if (httpStatus === 413 || /(?:file|document|request).*(?:too big|too large|exceed)/.test(description)) {
    return new TelegramDeliveryError('Telegram refused the document because it exceeds an upload limit.', 'telegram_file_too_large', details);
  }

  const statusText = httpStatus ? `HTTP ${httpStatus}` : 'an unknown HTTP status';
  const errorText = telegramErrorCode ? `, Telegram error ${telegramErrorCode}` : '';
  return new TelegramDeliveryError(`Telegram rejected the document (${statusText}${errorText}). Check the redacted Render diagnostic log for the error category.`, 'telegram_rejected', details);
}

function logTelegramFailure(error) {
  // Never log the bot token, chat ID, request URL, raw Telegram description, or file contents.
  console.warn('[PhoneForge Telegram]', JSON.stringify({
    event: 'sendDocument_failed',
    category: error.code,
    httpStatus: error.httpStatus,
    telegramErrorCode: error.telegramErrorCode,
  }));
}

async function sendDocument({
  filePath,
  filename,
  caption,
  mimeType = 'text/plain',
  token = process.env.TELEGRAM_BOT_TOKEN,
  chatId = process.env.TELEGRAM_CHAT_ID,
  apiBaseUrl = process.env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org',
  fetchImpl = fetch,
}) {
  const safeToken = String(token || '').trim();
  const safeChatId = String(chatId || '').trim();
  if (!safeToken || !safeChatId) {
    throw new TelegramDeliveryError('Telegram delivery is not configured. Check TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in Render.', 'telegram_not_configured');
  }

  let file;
  try {
    file = await fs.readFile(filePath);
  } catch {
    const failure = new TelegramDeliveryError('The generated file is missing or cannot be read by the server.', 'telegram_file_read_failed');
    logTelegramFailure(failure);
    throw failure;
  }
  if (file.length === 0) {
    const failure = new TelegramDeliveryError('The generated file is empty, so Telegram cannot receive it.', 'telegram_file_empty');
    logTelegramFailure(failure);
    throw failure;
  }

  const form = new FormData();
  form.append('chat_id', safeChatId);
  form.append('caption', caption);
  form.append('document', new Blob([file], { type: mimeType }), filename);

  let response;
  try {
    response = await fetchImpl(`${apiBaseUrl.replace(/\/$/, '')}/bot${safeToken}/sendDocument`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    const failure = new TelegramDeliveryError(
      timedOut ? 'Telegram did not respond within 30 seconds. Try again shortly.' : 'PhoneForge could not connect to Telegram. Check the service network and retry.',
      timedOut ? 'telegram_timeout' : 'telegram_unreachable',
    );
    logTelegramFailure(failure);
    throw failure;
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    const failure = new TelegramDeliveryError(`Telegram returned an unreadable response (HTTP ${response.status}).`, 'telegram_invalid_response', { httpStatus: response.status });
    logTelegramFailure(failure);
    throw failure;
  }

  if (!response.ok || payload?.ok !== true) {
    const failure = classifyTelegramRejection(response, payload);
    logTelegramFailure(failure);
    throw failure;
  }

  const messageId = payload.result?.message_id;
  const documentId = payload.result?.document?.file_id;
  if (!messageId || !documentId) {
    const failure = new TelegramDeliveryError('Telegram accepted the request but did not confirm a document attachment. Delivery is not marked successful.', 'telegram_invalid_success_response', { httpStatus: response.status });
    logTelegramFailure(failure);
    throw failure;
  }

  return { messageId, documentId, delivered: true };
}

module.exports = { TelegramDeliveryError, classifyTelegramRejection, configuredTelegram, sendDocument };
