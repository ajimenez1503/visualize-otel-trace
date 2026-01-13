import { useMemo, useRef, useState } from 'react';
import { parseOtelJson } from './otelParser';
import { ParsedSpan, ParsedTrace, ServiceEdge, ServiceNode, SpanNode } from './types';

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
  const [viewMode, setViewMode] = useState<'flame' | 'serviceMap'>('flame');

  const selectedTrace = traces.find((t) => t.traceId === selectedTraceId) ?? traces[0];
  const selectedSpan: ParsedSpan | undefined = useMemo(() => {
    if (!selectedTrace || !selectedSpanId) return undefined;
    return selectedTrace.spans.find((s) => s.spanId === selectedSpanId);
  }, [selectedTrace, selectedSpanId]);
  const serviceMap = useMemo(
    () => (selectedTrace ? buildServiceMap(selectedTrace) : { nodes: [], edges: [] }),
    [selectedTrace],
  );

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
          <div
            className={`trace-layout ${viewMode === 'serviceMap' ? 'service-map-full' : ''}`}
          >
            <div className="trace-main">
              <div className="view-toggle">
                <button
                  className={`chip ${viewMode === 'flame' ? 'chip-active' : ''}`}
                  onClick={() => setViewMode('flame')}
                >
                  Flame graph
                </button>
                <button
                  className={`chip ${viewMode === 'serviceMap' ? 'chip-active' : ''}`}
                  onClick={() => setViewMode('serviceMap')}
                >
                  Service map
                </button>
              </div>
              {viewMode === 'flame' ? (
                <FlameGraph
                  trace={selectedTrace}
                  onSelectSpan={(spanId) => setSelectedSpanId(spanId)}
                  selectedSpanId={selectedSpanId}
                />
              ) : (
                <ServiceMap data={serviceMap} />
              )}
            </div>
            {viewMode === 'flame' && (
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
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function buildServiceMap(trace: ParsedTrace): { nodes: ServiceNode[]; edges: ServiceEdge[] } {
  const nodeMap = new Map<string, { spanCount: number; errorCount: number; durationSum: number }>();
  const spanById = new Map(trace.spans.map((s) => [s.spanId, s]));
  const edgeMap = new Map<
    string,
    { from: string; to: string; count: number; errorCount: number; durationSum: number }
  >();
  const childrenByParent = new Map<string, ParsedSpan[]>();

  const ensureNode = (name: string, span: ParsedSpan) => {
    const node = nodeMap.get(name) || { spanCount: 0, errorCount: 0, durationSum: 0 };
    node.spanCount += 1;
    node.durationSum += span.durationMs;
    if (span.statusCode === 'ERROR') node.errorCount += 1;
    nodeMap.set(name, node);
  };

  trace.spans.forEach((span) => {
    if (span.parentSpanId) {
      const arr = childrenByParent.get(span.parentSpanId) ?? [];
      arr.push(span);
      childrenByParent.set(span.parentSpanId, arr);
    }
  });

  trace.spans.forEach((span) => {
    const service = span.serviceName ?? 'unknown';
    ensureNode(service, span);

    const parent = span.parentSpanId ? spanById.get(span.parentSpanId) : undefined;

    // SERVER/CONSUMER: edge from parent CLIENT/PRODUCER -> this service
    if (
      (span.kind === 'SERVER' || span.kind === 'CONSUMER') &&
      parent &&
      isClientOrProducer(parent) &&
      (parent.serviceName ?? 'unknown') !== service
    ) {
      const source = parent.serviceName ?? 'unknown';
      recordEdge(edgeMap, source, service, parent);
      ensureNode(source, parent);
      return;
    }

    // CLIENT/PRODUCER with no server/consumer child: infer peer
    if (isClientOrProducer(span)) {
      const children = childrenByParent.get(span.spanId) ?? [];
      const hasServerChild = children.some(
        (c) => c.kind === 'SERVER' || c.kind === 'CONSUMER',
      );
      if (!hasServerChild) {
        const inferred = derivePeer(span);
        if (inferred && inferred !== service) {
          recordEdge(edgeMap, service, inferred, span);
          ensureNode(inferred, span);
        }
      }
    }
  });

  const nodes: ServiceNode[] = Array.from(nodeMap.entries()).map(([name, v]) => ({
    name,
    spanCount: v.spanCount,
    errorCount: v.errorCount,
    avgDurationMs: v.spanCount ? v.durationSum / v.spanCount : 0,
  }));

  const edges: ServiceEdge[] = Array.from(edgeMap.values())
    .map((e) => ({
      from: e.from,
      to: e.to,
      count: e.count,
      errorCount: e.errorCount,
      avgDurationMs: e.count ? e.durationSum / e.count : 0,
    }))
    .sort((a, b) => b.count - a.count);

    // log the nodes and edges
    console.log('nodes', nodes);
    console.log('edges', edges);
  return { nodes: nodes.sort((a, b) => b.spanCount - a.spanCount), edges };
}

function recordEdge(
  edgeMap: Map<string, { from: string; to: string; count: number; errorCount: number; durationSum: number }>,
  from: string,
  to: string,
  span: ParsedSpan,
) {
  const key = `${from}-->${to}`;
  const edge = edgeMap.get(key) || {
    from,
    to,
    count: 0,
    errorCount: 0,
    durationSum: 0,
  };
  edge.count += 1;
  edge.durationSum += span.durationMs;
  if (span.statusCode === 'ERROR') edge.errorCount += 1;
  edgeMap.set(key, edge);
}

function ServiceMap({ data }: { data: { nodes: ServiceNode[]; edges: ServiceEdge[] } }) {
  if (!data.edges.length) {
    return (
      <div className="service-map card">
        <p className="hint">No cross-service calls detected.</p>
      </div>
    );
  }

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [viewport, setViewport] = useState({ scale: 1, tx: 0, ty: 0 });
  const [panning, setPanning] = useState(false);
  const lastPos = useRef<{ x: number; y: number; id: number } | null>(null);

  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const { offsetX, offsetY, deltaY } = e.nativeEvent;
    const factor = deltaY > 0 ? 0.95 : 1.05;
    const newScale = Math.min(4, Math.max(0.5, viewport.scale * factor));
    const svg = svgRef.current;
    if (!svg) {
      setViewport((v) => ({ ...v, scale: newScale }));
      return;
    }
    const { left, top } = svg.getBoundingClientRect();
    const cx = offsetX;
    const cy = offsetY;
    const tx = cx - ((cx - viewport.tx) * newScale) / viewport.scale;
    const ty = cy - ((cy - viewport.ty) * newScale) / viewport.scale;
    setViewport({ scale: newScale, tx, ty });
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    setPanning(true);
    lastPos.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const endPan = (e?: React.PointerEvent<SVGSVGElement>) => {
    if (e && lastPos.current && e.pointerId !== lastPos.current.id) return;
    setPanning(false);
    if (e) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    lastPos.current = null;
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!panning || !lastPos.current || e.pointerId !== lastPos.current.id) return;
    const dx = (e.clientX - lastPos.current.x) / viewport.scale;
    const dy = (e.clientY - lastPos.current.y) / viewport.scale;
    lastPos.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    setViewport((v) => ({ ...v, tx: v.tx + dx, ty: v.ty + dy }));
  };

  const zoomBy = (factor: number) => {
    const newScale = Math.min(4, Math.max(0.5, viewport.scale * factor));
    setViewport((v) => ({ ...v, scale: newScale }));
  };

  const resetView = () => {
    setViewport({ scale: 1, tx: 0, ty: 0 });
  };

  const { positions, width, height } = layoutServiceMap(data);
  return (
    <div className="service-map card">
      <div className="map-controls">
        <button onClick={() => zoomBy(1.1)} aria-label="Zoom in">
          +
        </button>
        <button onClick={() => zoomBy(0.9)} aria-label="Zoom out">
          –
        </button>
        <button onClick={resetView} aria-label="Reset view">
          reset
        </button>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className={`service-svg ${panning ? 'panning' : ''}`}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPan}
        onPointerLeave={endPan}
      >
        <defs>
          <marker
            id="arrow"
            viewBox="0 0 10 10"
            refX="10"
            refY="5"
            markerUnits="strokeWidth"
            markerWidth="8"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#334155" />
          </marker>
        </defs>
        <g transform={`translate(${viewport.tx} ${viewport.ty}) scale(${viewport.scale})`}>
          {data.edges.map((e) => {
            const from = positions.get(e.from);
            const to = positions.get(e.to);
            if (!from || !to) return null;
            const midX = (from.x + to.x) / 2;
            const path = `M ${from.x} ${from.y} C ${midX} ${from.y}, ${midX} ${to.y}, ${to.x} ${to.y}`;
            return (
              <g key={`${e.from}->${e.to}`} className="edge">
                <path d={path} markerEnd="url(#arrow)" />
                <text x={midX} y={(from.y + to.y) / 2 - 8} className="edge-label">
                  {e.count} req · {formatMs(e.avgDurationMs)} · err {e.errorCount}
                </text>
              </g>
            );
          })}
          {data.nodes.map((n) => {
            const pos = positions.get(n.name);
            if (!pos) return null;
            return (
              <g key={n.name} className="node">
                <circle cx={pos.x} cy={pos.y} r={16} />
                <text x={pos.x} y={pos.y + 32} className="node-name">
                  {n.name}
                </text>
                <text x={pos.x} y={pos.y + 48} className="node-meta">
                  spans {n.spanCount}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

function layoutServiceMap(data: { nodes: ServiceNode[]; edges: ServiceEdge[] }) {
  const indegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  data.nodes.forEach((n) => indegree.set(n.name, 0));
  data.edges.forEach((e) => {
    adj.set(e.from, [...(adj.get(e.from) ?? []), e.to]);
    indegree.set(e.to, (indegree.get(e.to) ?? 0) + 1);
    if (!indegree.has(e.from)) indegree.set(e.from, 0);
  });

  const queue: string[] = [];
  indegree.forEach((deg, name) => {
    if (deg === 0) queue.push(name);
  });
  if (!queue.length) queue.push(...data.nodes.map((n) => n.name)); // fallback if cycle

  const level = new Map<string, number>();
  while (queue.length) {
    const cur = queue.shift()!;
    const curLvl = level.get(cur) ?? 0;
    const neighbors = adj.get(cur) ?? [];
    neighbors.forEach((nxt) => {
      const nextLvl = level.get(nxt);
      if (nextLvl === undefined || nextLvl < curLvl + 1) {
        level.set(nxt, curLvl + 1);
      }
      indegree.set(nxt, (indegree.get(nxt) ?? 1) - 1);
      if ((indegree.get(nxt) ?? 0) === 0) queue.push(nxt);
    });
    if (!level.has(cur)) level.set(cur, curLvl);
  }

  const columns: Map<number, string[]> = new Map();
  level.forEach((lvl, name) => {
    const col = columns.get(lvl) ?? [];
    col.push(name);
    columns.set(lvl, col);
  });

  const padding = 120;
  const maxLabelWidth = Math.max(
    0,
    ...data.nodes.map((n) => n.name.length * 7 + 40), // rough text width + node circle
  );
  const xGap = Math.max(220, maxLabelWidth + 120);
  const yGap = 110;

  const positions = new Map<string, { x: number; y: number }>();
  Array.from(columns.entries()).forEach(([lvl, names]) => {
    names.sort();
    names.forEach((name, idx) => {
      const x = padding + lvl * xGap;
      const y = padding + idx * yGap;
      positions.set(name, { x, y });
    });
  });

  const width = padding * 2 + (columns.size ? (columns.size - 1) * xGap : 0);
  const maxRows = Math.max(...Array.from(columns.values()).map((c) => c.length));
  const height = padding * 2 + (maxRows > 0 ? (maxRows - 1) * yGap : 0);

  return { positions, width: Math.max(width, 600), height: Math.max(height, 400) };
}

function derivePeer(span: ParsedSpan): string | null {
  const attrs = span.attributes;
  const candidates = [
    attrs['peer.service'],
    attrs['net.peer.name'],
    attrs['net.peer.ip'],
    attrs['http.host'],
    attrs['server.address'],
    attrs['db.name'],
    attrs['db.system'] ? `${attrs['db.system']}` : undefined,
    attrs['messaging.destination'],
    attrs['messaging.destination.name'],
  ];
  const first = candidates.find((v) => typeof v === 'string' && v.trim().length);
  if (first && typeof first === 'string') return first.trim();
  return null;
}

function isClientOrProducer(span: ParsedSpan) {
  return span.kind === 'CLIENT' || span.kind === 'PRODUCER';
}

