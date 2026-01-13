import { useMemo, useState } from 'react';
import { parseOtelJson } from './otelParser';
import { ParsedSpan, ParsedTrace, SpanNode } from './types';

const PALETTE = ['#c084fc', '#f97316', '#22d3ee', '#60a5fa', '#34d399', '#f472b6'];

type FlattenedNode = {
  node: SpanNode;
  depth: number;
};

function FlameGraph({
  trace,
  onSelectSpan,
  selectedSpanId,
}: {
  trace: ParsedTrace;
  onSelectSpan: (spanId: string) => void;
  selectedSpanId: string | null;
}) {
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
          const isSelected = node.spanId === selectedSpanId;

          return (
            <div
              className={`flame-row ${isSelected ? 'selected' : ''}`}
              key={node.spanId}
              onClick={() => onSelectSpan(node.spanId)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectSpan(node.spanId);
                }
              }}
            >
              <div
                className="flame-label"
                style={{ paddingLeft: 12 + depth * 12 }}
                title={node.name}
              >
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
                    outline: isSelected ? '2px solid #0f172a' : 'none',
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
  const [selectedSpanId, setSelectedSpanId] = useState<string | null>(null);

  const selectedTrace = traces.find((t) => t.traceId === selectedTraceId) ?? traces[0];
  const selectedSpan: ParsedSpan | undefined = useMemo(() => {
    if (!selectedTrace || !selectedSpanId) return undefined;
    return selectedTrace.spans.find((s) => s.spanId === selectedSpanId);
  }, [selectedTrace, selectedSpanId]);

  const handleParse = () => {
    const { traces: parsed, errors: parseErrors } = parseOtelJson(input);
    setErrors(parseErrors);
    setTraces(parsed);
    setSelectedTraceId(parsed[0]?.traceId ?? null);
    setSelectedSpanId(parsed[0]?.spans[0]?.spanId ?? null);
  };

  return (
    <div className="app">
      <h1>OTel Trace Visualizer</h1>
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
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedTraceId(nextId);
                const nextTrace = traces.find((t) => t.traceId === nextId);
                setSelectedSpanId(nextTrace?.spans[0]?.spanId ?? null);
              }}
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
          <div className="trace-layout">
            <div className="trace-main">
              <FlameGraph
                trace={selectedTrace}
                onSelectSpan={(spanId) => setSelectedSpanId(spanId)}
                selectedSpanId={selectedSpanId}
              />
            </div>
            <aside className="trace-side">
              {selectedSpan ? (
                <>
                  <h3 style={{ marginTop: 0 }}>Span details</h3>
                  <div className="detail-stack">
                    <div className="detail-row">
                      <span className="detail-label">Name</span>
                      <span className="detail-value">{selectedSpan.name}</span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Duration</span>
                      <span className="detail-value">{formatMs(selectedSpan.durationMs)}</span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Kind</span>
                      <span className="detail-value">{selectedSpan.kind ?? 'UNSPECIFIED'}</span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Service</span>
                      <span className="detail-value">
                        {selectedSpan.serviceName ?? 'unknown'}
                      </span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Status</span>
                      <span className="detail-value">{selectedSpan.statusCode ?? 'UNSET'}</span>
                    </div>
                  </div>
                  <div className="details-grid">
                    <div>
                      <h4>Resource attributes</h4>
                      <pre className="code-block">
{JSON.stringify(selectedSpan.resourceAttributes, null, 2)}
</pre>
                    </div>
                    <div>
                      <h4>Span attributes</h4>
                      <pre className="code-block">
{JSON.stringify(selectedSpan.attributes, null, 2)}
</pre>
                    </div>
                  </div>
                </>
              ) : (
                <p className="hint">Click a span to see its details.</p>
              )}
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}

