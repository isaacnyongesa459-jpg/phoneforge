# PhoneForge

PhoneForge is a Node.js and Express utility for generating exact sequential phone-number batches as TXT, CSV, or Excel workbooks and delivering the selected file directly to a private Telegram chat. Generated files are available for browser download, including when Telegram delivery fails. It does not store number lists or require a database.

## Run locally

Use Node.js 20 or newer. Install dependencies and run the checks:

```bash
corepack enable
pnpm install
pnpm test
pnpm start
```

Open `http://localhost:3000`. Enter a starting number and exact quantity, then choose TXT (one number per line), CSV (a `phone_number` column), or Excel (`.xlsx`). Excel cells are stored as text so leading zeroes, prefixes, and separators are preserved. The interface defaults to 10,000 entries and accepts digits with optional `+`, spaces, parentheses, hyphens, and leading zeroes. For a formatted value with multiple numeric groups, the final group increments while the prefix groups remain fixed.

## Telegram setup

1. Open Telegram and search for `@BotFather`.
2. Send `/newbot`, choose a display name, and choose a username ending in `bot`.
3. BotFather returns a bot token. Store it only as the Render environment variable `TELEGRAM_BOT_TOKEN`.
4. Open the new bot's private chat and send it `/start` (the bot cannot deliver to a private chat until the chat has been started).
5. To obtain the private chat ID, use a temporary browser request to `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates` after sending `/start`, then read `message.chat.id`. Do not commit or share the token. Delete or rotate the token if it is ever exposed.
6. Store that numeric ID as the Render environment variable `TELEGRAM_CHAT_ID`.
7. Optionally set `APP_ACCESS_KEY` in Render to protect generation and history endpoints. If set, enter the same value under PhoneForge's **Advanced access** section; it is sent in an `x-app-access-key` header and is not displayed after entry.

The application uses `sendDocument` and captions each upload with the start, end, total count, and UTC date. It requires Telegram to return a message ID and document file ID before marking delivery successful. Failures are categorized (for example, invalid token, chat not found, bot not started/blocked, permission denied, timeout, or upload rejection); Render logs include only safe numeric status and category, never the token, chat ID, request URL, raw Telegram description, or file contents. Temporary generated files are removed after every attempt, and the requesting browser receives the selected file for download even when Telegram fails.

## Render deployment

Create a new Render Web Service from the private repository and use:

- Build command: `corepack enable && pnpm install --frozen-lockfile`
- Start command: `pnpm start`
- Health check path: `/api/health`
- Environment variables: `NODE_ENV=production`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, and optional `APP_ACCESS_KEY`

`render.yaml` contains the same service declaration. Never put real credentials in `.env`, source files, the frontend bundle, logs, or GitHub. The app listens on Render's `PORT` and binds to `0.0.0.0`.

## Verification

The automated suite covers the 10,000-entry example, exact counts, TXT/CSV/XLSX output, Excel text-cell formatting, leading zeroes, invalid input, overflow, multipart upload shape, and simulated invalid-token/chat and Telegram rejection responses. A real delivery test is not claimed until a file is observed in the configured private Telegram chat. Run one small batch such as `72636360` with `3` entries first, then repeat with `10,000` entries.
