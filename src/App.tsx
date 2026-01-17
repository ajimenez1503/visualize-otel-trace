import { useEffect, useMemo, useRef, useState } from 'react';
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
              "kind": 3,
              "startTimeUnixNano": "1700000000000000000",
              "endTimeUnixNano": "1700000000500000000",
              "status": { "code": 1 }
            },
            {
              "traceId": "a1",
              "spanId": "s2",
              "parentSpanId": "s1",
              "name": "charge card",
              "kind": 3,
              "startTimeUnixNano": "1700000000050000000",
              "endTimeUnixNano": "1700000000450000000",
              "status": { "code": 1 }
            }
          ]
        }
      ]
    },
    {
      "resource": {
        "attributes": [{ "key": "service.name", "value": { "stringValue": "payments" } }]
      },
      "scopeSpans": [
        {
          "spans": [
            {
              "traceId": "a1",
              "spanId": "s3",
              "parentSpanId": "s2",
              "name": "POST /charge",
              "kind": 2,
              "startTimeUnixNano": "1700000000100000000",
              "endTimeUnixNano": "1700000000400000000",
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
  console.log("trace", trace);
  const nodeMap = new Map<string, { spanCount: number; durationSum: number }>();
  const spanById = new Map(trace.spans.map((s) => [s.spanId, s]));
  const edgeMap = new Map<
    string,
    { from: string; to: string; count: number; errorCount: number; durationSum: number }
  >();
  const childrenByParent = new Map<string, ParsedSpan[]>();

  const ensureNode = (name: string, span: ParsedSpan) => {
    const node = nodeMap.get(name) || { spanCount: 0, durationSum: 0 };
    node.spanCount += 1;
    node.durationSum += span.durationMs;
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
      // Use the server span to count errors on this edge
      recordEdge(edgeMap, source, service, span);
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
  const statusCode = span.statusCode ? String(span.statusCode).toUpperCase() : null;
  if (statusCode === 'ERROR' || statusCode === '2') {
    edge.errorCount += 1;
  }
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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState({ scale: 1, tx: 0, ty: 0 });
  const [panning, setPanning] = useState(false);
  const lastPos = useRef<{ x: number; y: number; id: number } | null>(null);
  const panAccum = useRef({ dx: 0, dy: 0 });
  const panRaf = useRef<number | null>(null);
  const scaleRef = useRef(1);
  const keyPanDir = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const keyPanRaf = useRef<number | null>(null);
  const keyPanLastTs = useRef<number | null>(null);

  const { positions, width, height } = layoutServiceMap(data);

  scaleRef.current = viewport.scale;

  useEffect(() => {
    containerRef.current?.focus();
  }, [data.edges.length]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.95 : 1.05;
      const newScale = Math.min(4, Math.max(0.5, viewport.scale * factor));
      const rect = svg.getBoundingClientRect();
      const viewX = ((e.clientX - rect.left) / rect.width) * width;
      const viewY = ((e.clientY - rect.top) / rect.height) * height;
      const graphX = (viewX - viewport.tx) / viewport.scale;
      const graphY = (viewY - viewport.ty) / viewport.scale;
      const tx = viewX - graphX * newScale;
      const ty = viewY - graphY * newScale;
      setViewport({ scale: newScale, tx, ty });
    };
    svg.addEventListener('wheel', handleWheel, { passive: false });
    return () => svg.removeEventListener('wheel', handleWheel);
  }, [viewport, width, height]);

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    containerRef.current?.focus();
    // allow primary or touch
    if (e.button !== 0 && e.pointerType !== 'touch') return;
    e.preventDefault();
    setPanning(true);
    lastPos.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };

  const endPan = (e?: React.PointerEvent<SVGSVGElement>) => {
    if (e && lastPos.current && e.pointerId !== lastPos.current.id) return;
    setPanning(false);
    lastPos.current = null;
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!panning || !lastPos.current || e.pointerId !== lastPos.current.id) return;
    const dx = (e.clientX - lastPos.current.x) / scaleRef.current;
    const dy = (e.clientY - lastPos.current.y) / scaleRef.current;
    lastPos.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    panAccum.current.dx += dx;
    panAccum.current.dy += dy;
    if (panRaf.current === null) {
      panRaf.current = requestAnimationFrame(() => {
        setViewport((v) => ({
          ...v,
          tx: v.tx + panAccum.current.dx,
          ty: v.ty + panAccum.current.dy,
        }));
        panAccum.current = { dx: 0, dy: 0 };
        panRaf.current = null;
      });
    }
  };

  const zoomBy = (factor: number) => {
    const newScale = Math.min(4, Math.max(0.5, viewport.scale * factor));
    setViewport((v) => ({ ...v, scale: newScale }));
  };

  const resetView = () => {
    setViewport({ scale: 1, tx: 0, ty: 0 });
  };

  const panBy = (dx: number, dy: number) => {
    setViewport((v) => ({ ...v, tx: v.tx + dx / v.scale, ty: v.ty + dy / v.scale }));
  };

  const stopKeyPan = () => {
    keyPanDir.current = { dx: 0, dy: 0 };
    keyPanLastTs.current = null;
    if (keyPanRaf.current !== null) {
      cancelAnimationFrame(keyPanRaf.current);
      keyPanRaf.current = null;
    }
  };

  const keyPanTick = (ts: number) => {
    if (keyPanLastTs.current === null) keyPanLastTs.current = ts;
    const dt = ts - keyPanLastTs.current;
    keyPanLastTs.current = ts;
    const speedPerSec = 1500; // pixels per second before scale adjustment
    const dx = keyPanDir.current.dx * speedPerSec * (dt / 1000);
    const dy = keyPanDir.current.dy * speedPerSec * (dt / 1000);
    if (dx !== 0 || dy !== 0) {
      panBy(dx, dy);
    }
    keyPanRaf.current = requestAnimationFrame(keyPanTick);
  };

  const startKeyPan = (dx: number, dy: number) => {
    keyPanDir.current = { dx, dy };
    if (keyPanRaf.current === null) {
      keyPanRaf.current = requestAnimationFrame(keyPanTick);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -1;
    else if (e.key === 'ArrowRight') dx = 1;
    else if (e.key === 'ArrowUp') dy = -1;
    else if (e.key === 'ArrowDown') dy = 1;
    else return;
    e.preventDefault();
    startKeyPan(dx, dy);
  };

  const onKeyUp = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight' ||
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown'
    ) {
      stopKeyPan();
    }
  };

  return (
    <div
      className="service-map card"
      tabIndex={0}
      ref={containerRef}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={stopKeyPan}
    >
      <div className="map-controls">
        <div className="map-zoom">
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
        <div className="map-pan">
          <button
            onClick={() => panBy(0, -80)}
            onMouseDown={(e) => {
              e.preventDefault();
              containerRef.current?.focus();
              startKeyPan(0, -1);
            }}
            onMouseUp={stopKeyPan}
            onMouseLeave={stopKeyPan}
            onTouchStart={(e) => {
              e.preventDefault();
              containerRef.current?.focus();
              startKeyPan(0, -1);
            }}
            onTouchEnd={stopKeyPan}
            onTouchCancel={stopKeyPan}
            aria-label="Pan up"
          >
            ↑
          </button>
          <div className="map-pan-row">
            <button
              onClick={() => panBy(-80, 0)}
              onMouseDown={(e) => {
                e.preventDefault();
                containerRef.current?.focus();
                startKeyPan(-1, 0);
              }}
              onMouseUp={stopKeyPan}
              onMouseLeave={stopKeyPan}
              onTouchStart={(e) => {
                e.preventDefault();
                containerRef.current?.focus();
                startKeyPan(-1, 0);
              }}
              onTouchEnd={stopKeyPan}
              onTouchCancel={stopKeyPan}
              aria-label="Pan left"
            >
              ←
            </button>
            <button
              onClick={() => panBy(80, 0)}
              onMouseDown={(e) => {
                e.preventDefault();
                containerRef.current?.focus();
                startKeyPan(1, 0);
              }}
              onMouseUp={stopKeyPan}
              onMouseLeave={stopKeyPan}
              onTouchStart={(e) => {
                e.preventDefault();
                containerRef.current?.focus();
                startKeyPan(1, 0);
              }}
              onTouchEnd={stopKeyPan}
              onTouchCancel={stopKeyPan}
              aria-label="Pan right"
            >
              →
            </button>
          </div>
          <button
            onClick={() => panBy(0, 80)}
            onMouseDown={(e) => {
              e.preventDefault();
              containerRef.current?.focus();
              startKeyPan(0, 1);
            }}
            onMouseUp={stopKeyPan}
            onMouseLeave={stopKeyPan}
            onTouchStart={(e) => {
              e.preventDefault();
              containerRef.current?.focus();
              startKeyPan(0, 1);
            }}
            onTouchEnd={stopKeyPan}
            onTouchCancel={stopKeyPan}
            aria-label="Pan down"
          >
            ↓
          </button>
        </div>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className={`service-svg ${panning ? 'panning' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPan}
        onPointerLeave={endPan}
      >
        <defs>
          <marker
            id="arrow"
            viewBox="0 0 12 12"
            refX="10"
            refY="6"
            markerUnits="strokeWidth"
            markerWidth="10"
            markerHeight="10"
            orient="auto"
          >
            <path d="M 0 0 L 12 6 L 0 12 L 3 6 z" fill="#334155" />
          </marker>
          <marker
            id="arrow-error"
            viewBox="0 0 12 12"
            refX="10"
            refY="6"
            markerUnits="strokeWidth"
            markerWidth="10"
            markerHeight="10"
            orient="auto"
          >
            <path d="M 0 0 L 12 6 L 0 12 L 3 6 z" fill="#ef4444" />
          </marker>
        </defs>
        <g transform={`translate(${viewport.tx} ${viewport.ty}) scale(${viewport.scale})`}>
          {data.edges.map((e) => {
            const from = positions.get(e.from);
            const to = positions.get(e.to);
            if (!from || !to) return null;
            const dx = to.x - from.x;
            const dy = to.y - from.y;
            const len = Math.hypot(dx, dy) || 1;
            const nodeRadius = 18; // circle radius is 16; keep arrows off the node
            const offsetX = (dx / len) * nodeRadius;
            const offsetY = (dy / len) * nodeRadius;
            const startX = from.x + offsetX;
            const startY = from.y + offsetY;
            const endX = to.x - offsetX;
            const endY = to.y - offsetY;
            const midX = (startX + endX) / 2;
            const path = `M ${startX} ${startY} C ${midX} ${startY}, ${midX} ${endY}, ${endX} ${endY}`;
            const hasErrors = e.errorCount > 0;
            return (
              <g key={`${e.from}->${e.to}`} className={`edge ${hasErrors ? 'edge-error' : ''}`}>
                <path
                  d={path}
                  markerEnd={hasErrors ? 'url(#arrow-error)' : 'url(#arrow)'}
                  stroke={hasErrors ? '#ef4444' : '#334155'}
                  strokeWidth={hasErrors ? 3 : 2}
                />
                <text
                  x={midX}
                  y={(startY + endY) / 2 - 8}
                  className="edge-label"
                  fill={hasErrors ? '#ef4444' : '#334155'}
                  fontWeight={hasErrors ? 600 : 500}
                >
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

  // ensure every node has a level even if disconnected
  data.nodes.forEach((n) => {
    if (!level.has(n.name)) level.set(n.name, 0);
  });

  const columnsMap: Map<number, string[]> = new Map();
  level.forEach((lvl, name) => {
    const col = columnsMap.get(lvl) ?? [];
    col.push(name);
    columnsMap.set(lvl, col);
  });

  const columnLevels = Array.from(columnsMap.keys()).sort((a, b) => a - b);
  let columns = columnLevels.map((lvl) => [...(columnsMap.get(lvl) ?? [])]);

  const maxLabelWidth = Math.max(
    0,
    ...data.nodes.map((n) => n.name.length * 7 + 40), // rough text width + node circle
  );
  const padding = 90;
  const xGap = Math.max(160, maxLabelWidth + 60); // tighter spacing while leaving room for labels
  const yGap = 90;

  const orderColumn = (col: string[], neighborPos: Map<string, number>) => {
    return [...col].sort((a, b) => {
      const ba = neighborPos.has(a) ? neighborPos.get(a)! : Number.POSITIVE_INFINITY;
      const bb = neighborPos.has(b) ? neighborPos.get(b)! : Number.POSITIVE_INFINITY;
      if (ba === bb) return a.localeCompare(b);
      return ba - bb;
    });
  };

  for (let iter = 0; iter < 3; iter += 1) {
    // left to right
    for (let i = 1; i < columns.length; i += 1) {
      const prevPos = new Map<string, number>();
      columns[i - 1].forEach((n, idx) => prevPos.set(n, idx));
      columns[i] = orderColumn(columns[i], prevPos);
    }
    // right to left
    for (let i = columns.length - 2; i >= 0; i -= 1) {
      const nextPos = new Map<string, number>();
      columns[i + 1].forEach((n, idx) => nextPos.set(n, idx));
      columns[i] = orderColumn(columns[i], nextPos);
    }
  }

  const positions = new Map<string, { x: number; y: number }>();
  columns.forEach((names, colIdx) => {
    names.forEach((name, idx) => {
      const x = padding + colIdx * xGap;
      const y = padding + idx * yGap;
      positions.set(name, { x, y });
    });
  });

  const width = padding * 2 + (columns.length ? (columns.length - 1) * xGap : 0);
  const maxRows = Math.max(...columns.map((c) => c.length));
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

