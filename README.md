# OTel Trace Flame Graph (local, paste-only)

A lightweight browser app to paste OpenTelemetry OTLP/JSON traces, validate them, and view a flame-style timeline. All parsing happens client-side; nothing is sent to a server.

## Prerequisites
- Node.js 18+ and npm

## Install
```bash
npm install
```

## Run the dev server
```bash
npm run dev
```
Then open the printed URL (typically http://localhost:5173).

## Usage
1. Paste an OTLP/JSON payload (supports `resourceSpans` or plain `spans` arrays) into the text area.
2. Click **Load trace** to validate and render.
3. Switch traces via the select dropdown if multiple traces are present.

Notes:
- Clipboard paste button may be blocked by browser permissions; grant access if prompted.
- Data stays in-memory only; refresh clears it.

## Project scripts
- `npm run dev` – start Vite dev server
- `npm run build` – type-check and build for production
- `npm run preview` – serve the production build locally

