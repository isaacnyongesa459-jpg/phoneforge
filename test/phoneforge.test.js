const assert = require('node:assert/strict');
const test = require('node:test');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createSequence, ValidationError } = require('../src/numberGenerator');
const { buildFile, validateFormat } = require('../src/fileFormats');
const { classifyTelegramRejection, sendDocument, TelegramDeliveryError } = require('../src/telegram');

const tempFile = path.join(__dirname, 'telegram-fixture.txt');

test('generates the requested count including the starting number', () => {
  const result = createSequence('72636360', 10_000);
  assert.equal(result.count, 10_000);
  assert.equal(result.numbers.length, 10_000);
  assert.equal(result.start, '72636360');
  assert.equal(result.end, '72646359');
  assert.equal(new Set(result.numbers).size, 10_000);
});

test('preserves country-code and separator formatting while incrementing the final group', () => {
  const result = createSequence('+254 72636360', 3);
  assert.deepEqual(result.numbers, ['+254 72636360', '+254 72636361', '+254 72636362']);
});

test('preserves leading zeroes and formatted prefixes', () => {
  const result = createSequence('072-636-360', 3);
  assert.deepEqual(result.numbers, ['072-636-360', '072-636-361', '072-636-362']);
});

test('rejects malformed input and invalid quantities', () => {
  assert.throws(() => createSequence('7263ABC0', 2), ValidationError);
  assert.throws(() => createSequence('72636360', 0), ValidationError);
  assert.throws(() => createSequence('72636360', 100_001), ValidationError);
});

test('rejects a batch that would overflow the preserved numeric group', () => {
  assert.throws(() => createSequence('999', 2), /change the starting number format/);
});

test('builds exact TXT and CSV files while preserving leading zeroes and separators', async () => {
  const numbers = ['072-636-360', '072-636-361', '072-636-362'];
  const txt = await buildFile(numbers, 'txt');
  const csv = await buildFile(numbers, 'csv');

  assert.equal(txt.buffer.toString('utf8'), numbers.join('\n'));
  assert.equal(txt.extension, 'txt');
  assert.equal(csv.buffer.toString('utf8'), `phone_number\r\n${numbers.map((value) => `"${value}"`).join('\r\n')}`);
  assert.equal(csv.extension, 'csv');
});

test('builds an Excel workbook with phone numbers stored as text', async () => {
  const numbers = ['072-636-360', '+254 072636361'];
  const file = await buildFile(numbers, 'xlsx');
  const ExcelJS = require('exceljs');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(file.buffer);
  const sheet = workbook.getWorksheet('Phone Numbers');

  assert.equal(file.extension, 'xlsx');
  assert.equal(file.mimeType, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.deepEqual(sheet.getColumn(1).values.slice(1), ['phone_number', ...numbers]);
  assert.equal(sheet.getCell('A2').numFmt, '@');
});

test('defaults to TXT and rejects unsupported file formats', () => {
  assert.equal(validateFormat(undefined), 'txt');
  assert.throws(() => validateFormat('pdf'), (error) => error instanceof ValidationError && error.field === 'format');
});

test('classifies unstarted and blocked Telegram conversations separately', () => {
  const unstarted = classifyTelegramRejection({ status: 403 }, { error_code: 403, description: "Forbidden: bot can't initiate conversation with a user" });
  const blocked = classifyTelegramRejection({ status: 403 }, { error_code: 403, description: 'Forbidden: bot was blocked by the user' });
  assert.equal(unstarted.code, 'telegram_bot_not_started');
  assert.equal(blocked.code, 'telegram_bot_blocked');
  assert.doesNotMatch(unstarted.message, /Forbidden:/i);
  assert.doesNotMatch(blocked.message, /Forbidden:/i);
});

test('sends a TXT document with a Telegram-compatible multipart request', async (t) => {
  await fs.writeFile(tempFile, '72636360\n72636361', 'utf8');
  t.after(() => fs.rm(tempFile, { force: true }));

  const requests = [];
  const server = http.createServer((request, response) => {
    requests.push({ method: request.method, url: request.url, contentType: request.headers['content-type'] });
    request.resume();
    request.on('end', () => {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ ok: true, result: { message_id: 42, document: { file_id: 'telegram-file-42' } } }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  t.after(() => server.close());

  const result = await sendDocument({
    filePath: tempFile,
    filename: 'phone_numbers_test.txt',
    caption: 'PhoneForge test batch',
    token: ' 123:TEST ',
    chatId: ' 987654 ',
    apiBaseUrl: `http://127.0.0.1:${address.port}`,
  });

  assert.deepEqual(result, { messageId: 42, documentId: 'telegram-file-42', delivered: true });
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].url, '/bot123:TEST/sendDocument');
  assert.match(requests[0].contentType, /^multipart\/form-data;/);
});

test('reports invalid tokens and unknown chat IDs without exposing credentials or raw Telegram text', async (t) => {
  await fs.writeFile(tempFile, 'one', 'utf8');
  t.after(() => fs.rm(tempFile, { force: true }));
  const originalWarn = console.warn;
  const logs = [];
  console.warn = (...args) => logs.push(args.join(' '));
  t.after(() => { console.warn = originalWarn; });

  const cases = [
    { status: 401, payload: { ok: false, error_code: 401, description: 'Unauthorized' }, token: 'fake-invalid-token', chatId: '12345', code: 'telegram_invalid_token' },
    { status: 400, payload: { ok: false, error_code: 400, description: 'Bad Request: chat not found' }, token: 'fake-valid-token', chatId: 'fake-private-chat', code: 'telegram_chat_not_found' },
  ];

  for (const entry of cases) {
    const server = http.createServer((request, response) => {
      request.resume();
      request.on('end', () => {
        response.statusCode = entry.status;
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify(entry.payload));
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    try {
      await assert.rejects(
        sendDocument({ filePath: tempFile, filename: 'test.txt', caption: 'test', token: entry.token, chatId: entry.chatId, apiBaseUrl: `http://127.0.0.1:${address.port}` }),
        (error) => error instanceof TelegramDeliveryError && error.code === entry.code && !error.message.includes(entry.token) && !error.message.includes(entry.chatId) && !error.message.includes(entry.payload.description),
      );
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }

  assert.ok(logs.some((line) => line.includes('telegram_invalid_token')));
  assert.ok(logs.some((line) => line.includes('telegram_chat_not_found')));
  assert.ok(logs.every((line) => !line.includes('fake-invalid-token') && !line.includes('fake-valid-token') && !line.includes('fake-private-chat')));
});

test('returns a safe error when Telegram rejects the upload', async (t) => {
  await fs.writeFile(tempFile, 'one', 'utf8');
  t.after(() => fs.rm(tempFile, { force: true }));
  const server = http.createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      response.statusCode = 400;
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ ok: false, description: 'sensitive provider detail' }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  t.after(() => server.close());

  await assert.rejects(
    sendDocument({ filePath: tempFile, filename: 'x.txt', caption: 'x', token: 'secret-token', chatId: 'private-chat', apiBaseUrl: `http://127.0.0.1:${address.port}` }),
    (error) => error instanceof TelegramDeliveryError && error.code === 'telegram_rejected' && !error.message.includes('secret-token') && !error.message.includes('sensitive provider detail'),
  );
});

test('returns each selected file format for download even when Telegram delivery fails', async (t) => {
  const previous = Object.fromEntries(['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'TELEGRAM_API_BASE_URL', 'APP_ACCESS_KEY'].map((key) => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const telegramUploads = [];
  const telegramServer = http.createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      telegramUploads.push(Buffer.concat(chunks).toString('latin1'));
      response.statusCode = 400;
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ ok: false, description: 'test rejection' }));
    });
  });
  await new Promise((resolve) => telegramServer.listen(0, '127.0.0.1', resolve));
  t.after(() => telegramServer.close());

  const telegramAddress = telegramServer.address();
  process.env.TELEGRAM_BOT_TOKEN = '123:TEST';
  process.env.TELEGRAM_CHAT_ID = '987654';
  process.env.TELEGRAM_API_BASE_URL = `http://127.0.0.1:${telegramAddress.port}`;
  delete process.env.APP_ACCESS_KEY;

  const { app } = require('../src/app');
  const appServer = http.createServer(app);
  await new Promise((resolve) => appServer.listen(0, '127.0.0.1', resolve));
  t.after(() => appServer.close());

  const appAddress = appServer.address();
  const formats = {
    txt: { mimeType: 'text/plain; charset=utf-8', expected: '72636360\n72636361\n72636362' },
    csv: { mimeType: 'text/csv; charset=utf-8', expected: 'phone_number\r\n"72636360"\r\n"72636361"\r\n"72636362"' },
    xlsx: { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  };

  for (const [format, expected] of Object.entries(formats)) {
    const response = await fetch(`http://127.0.0.1:${appAddress.port}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ startNumber: '72636360', count: 3, format }),
    });
    const payload = await response.json();
    const fileBuffer = Buffer.from(payload.download.data, 'base64');

    assert.equal(response.status, 502);
    assert.equal(payload.ok, false);
    assert.equal(payload.statuses.generation, 'complete');
    assert.equal(payload.statuses.delivery, 'failed');
    assert.equal(payload.error.code, 'telegram_rejected');
    assert.equal(payload.error.httpStatus, 400);
    assert.equal(payload.error.telegramErrorCode, 400);
    assert.equal(payload.batch.deliveryError, 'telegram_rejected');
    assert.equal(payload.batch.format, format);
    assert.equal(payload.download.filename, payload.batch.filename);
    assert.ok(payload.download.filename.endsWith(`.${format}`));
    assert.equal(payload.download.mimeType, expected.mimeType);
    if (format === 'xlsx') {
      const ExcelJS = require('exceljs');
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(fileBuffer);
      assert.deepEqual(workbook.getWorksheet('Phone Numbers').getColumn(1).values.slice(1), ['phone_number', '72636360', '72636361', '72636362']);
    } else {
      assert.equal(fileBuffer.toString('utf8'), expected.expected);
    }
    assert.ok(telegramUploads.at(-1).includes(`Content-Type: ${expected.mimeType}`));
  }
});
