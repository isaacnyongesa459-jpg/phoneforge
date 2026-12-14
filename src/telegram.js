const fs = require('node:fs/promises');

class TelegramDeliveryError extends Error {
  constructor(message, code = 'telegram_delivery_failed') {
    super(message);
    this.name = 'TelegramDeliveryError';
    this.code = code;
  }
}

function configuredTelegram() {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
}

async function sendDocument({ filePath, filename, caption, mimeType = 'text/plain', token = process.env.TELEGRAM_BOT_TOKEN, chatId = process.env.TELEGRAM_CHAT_ID, apiBaseUrl = process.env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org', fetchImpl = fetch }) {
  if (!token || !chatId) {
    throw new TelegramDeliveryError('Telegram delivery is not configured yet. Add the bot token and private chat ID in the deployment environment.', 'telegram_not_configured');
  }

  let file;
  try {
    file = await fs.readFile(filePath);
  } catch {
    throw new TelegramDeliveryError('The generated file could not be read for delivery.', 'file_read_failed');
  }

  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('caption', caption);
  form.append('document', new Blob([file], { type: mimeType }), filename);

  let response;
  try {
    response = await fetchImpl(`${apiBaseUrl.replace(/\/$/, '')}/bot${token}/sendDocument`, {
      method: 'POST',
      body: form,
    });
  } catch {
    throw new TelegramDeliveryError('Telegram could not be reached. Check the deployment network and try again.', 'telegram_unreachable');
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok || !payload || payload.ok !== true) {
    throw new TelegramDeliveryError('Telegram rejected the file upload. Verify the bot token, private chat ID, and that the bot has been started in the private chat.', 'telegram_rejected');
  }

  return {
    messageId: payload.result?.message_id ?? null,
    delivered: true,
  };
}

module.exports = { TelegramDeliveryError, configuredTelegram, sendDocument };
