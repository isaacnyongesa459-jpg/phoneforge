# PhoneForge architecture and design

## Product architecture

PhoneForge is a small, stateless Node.js and Express application. The browser serves a single responsive interface from `public/`; the server owns validation, sequential number generation, temporary TXT creation, Telegram Bot API delivery, rate limiting, and in-memory batch metadata history. No database is introduced because the product does not need durable storage of phone-number lists or personal information.

The server generates the full batch in memory only long enough to write a temporary file, sends that file using Telegram `sendDocument`, and removes it in a `finally` block whether delivery succeeds or fails. Only safe metadata is retained in the process-local history: batch ID, masked range metadata as entered, count, date, delivery result, and duration. Generated lists are never logged or returned to the browser.

The deployment contract is compatible with Render: `PORT` is honored, the app listens on `0.0.0.0`, `/api/health` is unauthenticated and returns a 200 response, and secrets are read only from environment variables. `render.yaml` documents the service and secret names.

## Chosen design direction

Three directions were considered: **Control-room utility** (0.06), a dense dark operator console with lime status accents; **Paper ledger** (0.02), a warm editorial tool with ruled sections and stamped batch labels; and **Signal deck** (0.05), a dark navy dashboard with electric mint and amber signal markers. The chosen direction is Signal deck.

### Design Movement

Signal deck borrows from maritime navigation instruments and modern developer tooling: quiet dark surfaces, crisp instrument-like labels, and bright status signals that make the next safe action obvious.

### Core Principles

- Make the send action feel deliberate and safe, not flashy.
- Show the workflow as a sequence of observable states.
- Use contrast and spacing to create hierarchy instead of excessive cards.
- Keep metadata visible while keeping generated lists private.

### Color Philosophy

Deep ink-blue surfaces make the interface feel focused and private. Frosted blue-gray panels separate work areas without looking like a generic SaaS grid. A vivid mint line is the brand signal for ready and delivered states, while warm amber is reserved for attention and in-progress states. The palette is intentionally restrained so the main CTA remains the brightest object.

### Layout Paradigm

The main page uses a left-to-right mission path: a wide generation console first, a narrower live status rail second, and a full-width batch log below. The hero is offset rather than centered, with a diagonal signal motif that visually carries the eye toward the form. On small screens the path becomes a vertical sequence without losing the order of actions.

### Signature Elements

- A thin mint “signal line” that travels through workflow states.
- Monospaced batch metadata labels paired with editorial display headlines.
- Small rounded status pips that behave like instrument lights rather than decorative badges.

### Interaction Philosophy

Every interaction confirms scope before work begins and exposes the current state while work is running. The Generate and Send button changes label during processing, status rows update in order, and errors are written in plain language with a next step. History is intentionally metadata-only to reinforce that lists are delivered, not stored.

### Animation

Use short, calm transitions: panel hover lift under 160ms, progress movement over 700ms, and a subtle signal-pip pulse only while a step is active. Avoid looping background motion and avoid celebratory confetti; delivery is operational. Respect `prefers-reduced-motion` by removing shimmer and pulse effects.

### Typography System

Use `DM Sans`-style system sans fallbacks for readable UI copy and `ui-monospace` for number fields, batch IDs, and metadata. Headlines are large, tight, and sentence-cased. Labels are uppercase with generous letter spacing. Numeric content never uses a proportional display font.

### Brand Essence

**PhoneForge is a private batch dispatch console for people who need exact sequential number files without manual handling.** Personality: precise, composed, dependable.

### Brand Voice

Headlines are direct and quietly confident. CTAs describe the actual outcome instead of generic progress language.

- “Batch numbers. Delivered on autopilot.”
- “The first line is included. The last line is accounted for.”

### Wordmark and logo

The mark is a compact outlined square containing a rising three-line sequence, followed by the PhoneForge wordmark. It represents a range becoming a route. In the interface it is rendered as a CSS mark so the project stays dependency-free.

### Signature brand color

Signal mint `#73f1c5` is the ownable PhoneForge color: a technical green-blue that reads as “ready to transmit” against the ink-blue canvas.
