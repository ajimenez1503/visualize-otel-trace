import { useMemo, useState } from 'react';
import { parseOtelJson } from './otelParser';
import { ParsedTrace, SpanNode } from './types';

const PALETTE = ['#c084fc', '#f97316', '#22d3ee', '#60a5fa', '#34d399', '#f472b6'];

type FlattenedNode = {
  node: SpanNode;
  depth: number;
};

function FlameGraph({ trace }: { trace: ParsedTrace }) {
  const rows = useMemo(() => flatten(trace.roots), [trace.roots]);
  const timelineLabel = `${formatMs(trace.durationMs)} total`;

  return (
    <div className="flame-container card">
      <div className="flame-header">
        <div>Span</div>
        <div>{timelineLabel}</div>
      </div>
      <div className="flame-grid">
        {rows.map(({ node, depth }) => {
          const leftPct =
            ((node.startTimeMs - trace.startTimeMs) / Math.max(trace.durationMs, 1)) *
            100;
          const widthPct = (node.durationMs / Math.max(trace.durationMs, 1)) * 100;
          const color = PALETTE[depth % PALETTE.length];

          return (
            <div className="flame-row" key={node.spanId}>
              <div className="flame-label" style={{ paddingLeft: 12 + depth * 12 }}>
                <span className="dot" style={{ background: color }} />
                <div>
                  <div>{node.name}</div>
                  <div className="hint">
                    {node.serviceName || 'unknown service'} · {formatMs(node.durationMs)}
                  </div>
                </div>
              </div>
              <div className="flame-timeline">
                <div
                  className="flame-bar"
                  style={{
                    left: `${leftPct}%`,
                    width: `${widthPct}%`,
                    background: color,
                  }}
                  title={`${node.name} (${formatMs(node.durationMs)})`}
                >
                  <small>{formatMs(node.durationMs)}</small>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function flatten(nodes: SpanNode[], depth = 0, acc: FlattenedNode[] = []): FlattenedNode[] {
  nodes.forEach((node) => {
    acc.push({ node, depth });
    flatten(node.children, depth + 1, acc);
  });
  return acc;
}

function formatMs(ms: number): string {
  if (ms < 1) return `${ms.toFixed(3)} ms`;
  if (ms < 1000) return `${ms.toFixed(2)} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(2)} s`;
  const minutes = Math.floor(s / 60);
  const seconds = s % 60;
  return `${minutes}m ${seconds.toFixed(1)}s`;
}

const samplePlaceholder = `{
  "resourceSpans": [
    {
      "resource": {
        "attributes": [{ "key": "service.name", "value": { "stringValue": "checkout" } }]
      },
      "scopeSpans": [
        {
          "spans": [
            {
              "traceId": "a1",
              "spanId": "s1",
              "name": "POST /checkout",
              "startTimeUnixNano": "1700000000000000000",
              "endTimeUnixNano": "1700000000500000000",
              "status": { "code": 1 }
            },
            {
              "traceId": "a1",
              "spanId": "s2",
              "parentSpanId": "s1",
              "name": "charge card",
              "startTimeUnixNano": "1700000000050000000",
              "endTimeUnixNano": "1700000000450000000",
              "status": { "code": 1 }
            }
          ]
        }
      ]
    }
  ]
}`;

export default function App() {
  const [input, setInput] = useState(samplePlaceholder);
  const [errors, setErrors] = useState<string[]>([]);
  const [traces, setTraces] = useState<ParsedTrace[]>([]);
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);

  const selectedTrace = traces.find((t) => t.traceId === selectedTraceId) ?? traces[0];

  const handleParse = () => {
    const { traces: parsed, errors: parseErrors } = parseOtelJson(input);
    setErrors(parseErrors);
    setTraces(parsed);
    setSelectedTraceId(parsed[0]?.traceId ?? null);
  };

  return (
    <div className="app">
      <h1>OTel Trace Flame Graph</h1>
      <p className="hint">
        Paste an OTLP/JSON payload (resourceSpans / spans) to validate and view it locally.
        No data leaves your browser.
      </p>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="input-row">
          <button onClick={handleParse}>Load trace</button>
          <button
            className="secondary"
            onClick={() => {
              navigator.clipboard
                .readText()
                .then((text) => setInput(text))
                .catch(() => setErrors(['Clipboard read was blocked by the browser.']));
            }}
          >
            Paste from clipboard
          </button>
        </div>
        <textarea
          spellCheck={false}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Paste OTel JSON payload here"
        />
        {errors.length > 0 && (
          <div className="errors">
            <strong>Validation</strong>
            <ul>
              {errors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {traces.length > 0 && selectedTrace && (
        <div style={{ marginTop: 20 }} className="card">
          <div className="selector">
            <label htmlFor="traceSelect">Trace</label>
            <select
              id="traceSelect"
              value={selectedTrace.traceId}
              onChange={(e) => setSelectedTraceId(e.target.value)}
            >
              {traces.map((t) => (
                <option key={t.traceId} value={t.traceId}>
                  {t.traceId} ({t.spans.length} spans, {formatMs(t.durationMs)})
                </option>
              ))}
            </select>
          </div>
          <div className="trace-meta">
            <span className="pill">
              {selectedTrace.spans.length} spans
            </span>
            <span className="pill">Duration {formatMs(selectedTrace.durationMs)}</span>
            <span className="pill">
              Start {new Date(selectedTrace.startTimeMs).toLocaleString()}
            </span>
          </div>
          <FlameGraph trace={selectedTrace} />
        </div>
      )}
    </div>
  );
}

