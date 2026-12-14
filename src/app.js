const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const express = require('express');
const { createSequence, DEFAULT_COUNT, MAX_COUNT, ValidationError, validateCount, validateStartNumber } = require('./numberGenerator');
const { buildFile, validateFormat } = require('./fileFormats');
const { configuredTelegram, sendDocument, TelegramDeliveryError } = require('./telegram');

const app = express();
const history = [];
const rateBuckets = new Map();
const publicDirectory = path.join(__dirname, '..', 'public');
const tempDirectory = path.join(__dirname, '..', 'tmp');
const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000);
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX || 5);

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors *");
  next();
});

app.use(express.json({ limit: '20kb' }));

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(left || '');
  const rightBuffer = Buffer.from(right || '');
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function requireAccessKey(req, res, next) {
  const expected = process.env.APP_ACCESS_KEY?.trim();
  if (!expected || safeEqual(req.get('x-app-access-key'), expected)) {
    return next();
  }
  return res.status(401).json({ ok: false, error: { code: 'unauthorized', message: 'This endpoint requires the configured access key.' } });
}

function rateLimit(req, res, next) {
  const now = Date.now();
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const current = rateBuckets.get(ip) || [];
  const recent = current.filter((timestamp) => timestamp > now - RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    const retryAfter = Math.max(1, Math.ceil((recent[0] + RATE_LIMIT_WINDOW_MS - now) / 1000));
    res.setHeader('Retry-After', retryAfter);
    return res.status(429).json({ ok: false, error: { code: 'rate_limited', message: 'Too many generation requests. Try again shortly.' } });
  }
  recent.push(now);
  rateBuckets.set(ip, recent);
  return next();
}

function makeBatchId() {
  const compactTimestamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  return `batch-${compactTimestamp}-${crypto.randomBytes(3).toString('hex')}`;
}

function utcDate() {
  return new Date().toISOString().slice(0, 10);
}

function captionFor(batch) {
  return [
    'PhoneForge batch delivered',
    `Starting number: ${batch.start}`,
    `Ending number: ${batch.end}`,
    `Total entries: ${batch.count.toLocaleString()}`,
    `Generated: ${batch.date}`,
  ].join('\n');
}

function safeBatchMetadata(batch) {
  return {
    batchId: batch.batchId,
    filename: batch.filename,
    format: batch.format,
    start: batch.start,
    end: batch.end,
    count: batch.count,
    date: batch.date,
    durationMs: batch.durationMs,
    delivery: batch.delivery,
    deliveryError: batch.deliveryError,
  };
}

function addHistory(batch) {
  history.unshift(safeBatchMetadata(batch));
  if (history.length > 12) history.length = 12;
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'phoneforge', environment: process.env.NODE_ENV || 'development' });
});

app.get('/api/history', requireAccessKey, (req, res) => {
  res.json({ ok: true, history, telegramConfigured: configuredTelegram() });
});

app.post('/api/generate', requireAccessKey, rateLimit, async (req, res) => {
  const startedAt = Date.now();
  let sequence;
  let format;
  try {
    const startNumber = validateStartNumber(req.body?.startNumber);
    const count = validateCount(req.body?.count ?? DEFAULT_COUNT);
    format = validateFormat(req.body?.format);
    sequence = createSequence(startNumber, count);
  } catch (error) {
    if (error instanceof ValidationError) {
      return res.status(400).json({ ok: false, error: { code: 'invalid_input', field: error.field, message: error.message } });
    }
    return res.status(400).json({ ok: false, error: { code: 'invalid_input', message: 'Check the starting number and quantity, then try again.' } });
  }

  const batchId = makeBatchId();
  const filename = `phone_numbers_${utcDate()}_${batchId}.${format}`;
  const tempPath = path.join(tempDirectory, `${batchId}.${format}`);
  const batch = {
    batchId,
    filename,
    format,
    start: sequence.start,
    end: sequence.end,
    count: sequence.count,
    date: utcDate(),
    delivery: 'pending',
    durationMs: 0,
  };

  let fileBuffer;
  let mimeType;
  try {
    const generatedFile = await buildFile(sequence.numbers, format);
    fileBuffer = generatedFile.buffer;
    mimeType = generatedFile.mimeType;
    await fs.mkdir(tempDirectory, { recursive: true });
    await fs.writeFile(tempPath, fileBuffer, { mode: 0o600 });
    await sendDocument({ filePath: tempPath, filename, caption: captionFor(batch), mimeType });
    batch.delivery = 'sent';
    batch.durationMs = Date.now() - startedAt;
    addHistory(batch);
    return res.json({
      ok: true,
      batch: safeBatchMetadata(batch),
      download: { filename, mimeType, data: fileBuffer.toString('base64') },
      statuses: { generation: 'complete', delivery: 'sent' },
      message: `The ${format.toUpperCase()} file was delivered to your private Telegram chat.`,
    });
  } catch (error) {
    batch.delivery = error instanceof TelegramDeliveryError && error.code === 'telegram_not_configured' ? 'not_configured' : 'failed';
    batch.deliveryError = error instanceof TelegramDeliveryError ? error.code : 'generation_failed';
    batch.durationMs = Date.now() - startedAt;
    addHistory(batch);
    const status = batch.delivery === 'not_configured' ? 503 : 502;
    const code = error instanceof TelegramDeliveryError ? error.code : 'generation_failed';
    const message = error instanceof TelegramDeliveryError ? error.message : 'The file could not be generated or delivered. Try again.';
    return res.status(status).json({
      ok: false,
      error: {
        code,
        message,
        ...(error instanceof TelegramDeliveryError && error.httpStatus ? { httpStatus: error.httpStatus } : {}),
        ...(error instanceof TelegramDeliveryError && error.telegramErrorCode ? { telegramErrorCode: error.telegramErrorCode } : {}),
      },
      batch: safeBatchMetadata(batch),
      download: fileBuffer ? { filename, mimeType, data: fileBuffer.toString('base64') } : null,
      statuses: { generation: 'complete', delivery: 'failed' },
    });
  } finally {
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
  }
});

app.use(express.static(publicDirectory, { index: 'index.html', maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0 }));

app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ ok: false, error: { code: 'not_found', message: 'Endpoint not found.' } });
  }
  return res.sendFile(path.join(publicDirectory, 'index.html'));
});

module.exports = { app, history, rateBuckets, captionFor, safeBatchMetadata, MAX_COUNT };
