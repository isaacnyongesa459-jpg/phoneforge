# PhoneForge requirements

## Number generation

- Accept a starting phone number and a requested quantity.
- Default quantity is 10,000 entries.
- Generate ascending consecutive values and include the starting number in the count.
- Preserve the input's visible formatting, including `+`, spaces, parentheses, hyphens, leading zeroes, and fixed prefix groups. For multi-group formatted values, increment the final numeric group so a country or area prefix remains unchanged.
- Reject empty, malformed, non-integer, non-positive, oversized, and overflow-producing requests.
- Produce exactly the requested number of unique lines.

## Delivery

- Create a temporary `.txt` file with one generated value per line.
- Filename includes the UTC generation date and unique batch identifier.
- Send the file to the configured private Telegram chat via the Bot API `sendDocument` endpoint.
- Telegram caption includes starting value, ending value, count, and generation date.
- Remove temporary files after both successful and failed delivery attempts.
- Never expose `TELEGRAM_BOT_TOKEN` or `TELEGRAM_CHAT_ID` in logs or frontend responses.

## Interface

- Mobile-responsive, professional single-page interface.
- Starting number and quantity inputs, with quantity defaulting to 10,000.
- Generate and Send action with progress feedback.
- Distinct generation and Telegram delivery status.
- Clear validation and delivery error messages.
- Metadata-only in-memory batch history; never retain generated lists.
- Optional access-key field for deployments that set `APP_ACCESS_KEY`.

## Security and operations

- Express server validates every generation request.
- Optional `APP_ACCESS_KEY` protects generation and history endpoints when configured.
- In-memory IP rate limit protects the generation endpoint from abuse.
- Secrets come from environment variables and are never hardcoded.
- Request body is size-limited and security headers are applied without blocking the embedded preview iframe.
- Render-compatible `PORT`, health endpoint, start command, and environment variable documentation.

## Testing

- Unit tests cover formatting, first/last values, exact counts, leading zeroes, prefix preservation, invalid input, and overflow.
- Delivery tests cover the Telegram request shape and safe handling of API failures using a local mock HTTP server.
- HTTP smoke checks cover health, static UI, route manifest, and protected generation behavior.
- Actual Telegram arrival remains contingent on the owner configuring valid Render secrets and running a real delivery test.
