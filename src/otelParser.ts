import {
  AttributeMap,
  AttributeValue,
  ParseResult,
  ParsedSpan,
  ParsedTrace,
  SpanNode,
} from './types';

type RawSpanWithContext = {
  span: any;
  resourceAttrs: AttributeMap;
};

const STATUS_CODE_LOOKUP: Record<number, string> = {
  0: 'UNSET',
  1: 'OK',
  2: 'ERROR',
};

const SPAN_KIND_LOOKUP: Record<number, string> = {
  0: 'UNSPECIFIED',
  1: 'INTERNAL',
  2: 'SERVER',
  3: 'CLIENT',
  4: 'PRODUCER',
  5: 'CONSUMER',
};

export function parseOtelJson(rawText: string): ParseResult {
  const errors: string[] = [];

  let parsed: any;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    errors.push(`JSON parse error: ${(err as Error).message}`);
    return { traces: [], errors };
  }

  const rawSpans = collectRawSpans(parsed, errors);
  const normalized = normalizeSpans(rawSpans, errors);
  const traces = buildTraces(normalized, errors);

  return { traces, errors };
}

function collectRawSpans(input: any, errors: string[]): RawSpanWithContext[] {
  const collected: RawSpanWithContext[] = [];

  if (Array.isArray(input)) {
    input.forEach((span) => collected.push({ span, resourceAttrs: {} }));
    return collected;
  }

  if (input && typeof input === 'object') {
    if (Array.isArray(input.resourceSpans)) {
      input.resourceSpans.forEach((resourceSpan: any, resourceIdx: number) => {
        const resourceAttrs = decodeAttributes(resourceSpan?.resource?.attributes);
        const scopeSpans = Array.isArray(resourceSpan?.scopeSpans)
          ? resourceSpan.scopeSpans
          : [];

        scopeSpans.forEach((scopeSpan: any, scopeIdx: number) => {
          const spans = Array.isArray(scopeSpan?.spans) ? scopeSpan.spans : [];
          spans.forEach((span: any, spanIdx: number) => {
            collected.push({ span, resourceAttrs });
          });
          if (!spans.length) {
            errors.push(
              `scopeSpans[${resourceIdx}][${scopeIdx}] did not contain any spans`,
            );
          }
        });
      });
      return collected;
    }

    if (Array.isArray(input.spans)) {
      input.spans.forEach((span: any) => collected.push({ span, resourceAttrs: {} }));
      return collected;
    }
  }

  errors.push('Unsupported JSON shape. Expected resourceSpans, spans, or an array.');
  return collected;
}

function normalizeSpans(raw: RawSpanWithContext[], errors: string[]): ParsedSpan[] {
  const result: ParsedSpan[] = [];

  raw.forEach(({ span, resourceAttrs }, idx) => {
    const traceId = span?.traceId || span?.trace_id;
    const spanId = span?.spanId || span?.span_id;

    if (!traceId || !spanId) {
      errors.push(`Span at index ${idx} is missing traceId or spanId`);
      return;
    }

    const startTimeMs = coerceTimestampMs(
      span.startTimeUnixNano ??
        span.start_time_unix_nano ??
        span.startTime ??
        span.startTimeMs,
    );
    const endTimeMs = coerceTimestampMs(
      span.endTimeUnixNano ??
        span.end_time_unix_nano ??
        span.endTime ??
        span.endTimeMs,
    );

    const durationFromSpanNs = toBigInt(span.durationNano ?? span.duration ?? null);
    let computedEnd = endTimeMs;
    if (startTimeMs !== null && computedEnd === null && durationFromSpanNs !== null) {
      computedEnd = startTimeMs + Number(durationFromSpanNs) / 1_000_000;
    }

    if (startTimeMs === null || computedEnd === null) {
      errors.push(
        `Span ${spanId} in trace ${traceId} is missing start or end time; skipping.`,
      );
      return;
    }

    const durationMs = Math.max(0, computedEnd - startTimeMs);

    const spanAttrs = decodeAttributes(span.attributes);
    const resourceAttrsNormalized: AttributeMap = { ...resourceAttrs };
    if (!resourceAttrsNormalized['service.name'] && spanAttrs['service.name']) {
      resourceAttrsNormalized['service.name'] = spanAttrs['service.name'];
      delete spanAttrs['service.name'];
    }
    const serviceName =
      (resourceAttrsNormalized['service.name'] as string | undefined) ||
      (span.resource?.service?.name as string | undefined);

    const statusCodeRaw = span?.status?.code;
    const statusCode =
      typeof statusCodeRaw === 'number'
        ? STATUS_CODE_LOOKUP[statusCodeRaw] || String(statusCodeRaw)
        : undefined;

    result.push({
      traceId,
      spanId,
      parentSpanId: span?.parentSpanId || span?.parent_span_id || undefined,
      name: span?.name || '(unknown)',
      serviceName,
      kind: normalizeKind(span?.kind ?? span?.spanKind ?? span?.['span.kind']),
      resourceAttributes: resourceAttrsNormalized,
      startTimeMs,
      endTimeMs: computedEnd,
      durationMs,
      statusCode,
      statusMessage: span?.status?.message,
      attributes: spanAttrs,
    });
  });

  return result;
}

function buildTraces(spans: ParsedSpan[], errors: string[]): ParsedTrace[] {
  const byTrace = new Map<string, ParsedSpan[]>();
  spans.forEach((span) => {
    const bucket = byTrace.get(span.traceId);
    if (bucket) {
      bucket.push(span);
    } else {
      byTrace.set(span.traceId, [span]);
    }
  });

  const traces: ParsedTrace[] = [];
  byTrace.forEach((traceSpans, traceId) => {
    if (!traceSpans.length) {
      return;
    }

    const startTimeMs = Math.min(...traceSpans.map((s) => s.startTimeMs));
    const endTimeMs = Math.max(...traceSpans.map((s) => s.endTimeMs));
    if (!Number.isFinite(startTimeMs) || !Number.isFinite(endTimeMs)) {
      errors.push(`Trace ${traceId} has invalid timestamps; skipping.`);
      return;
    }

    const durationMs = Math.max(0, endTimeMs - startTimeMs);
    const roots = buildTree(traceSpans);
    traces.push({
      traceId,
      spans: traceSpans.sort((a, b) => a.startTimeMs - b.startTimeMs),
      roots,
      startTimeMs,
      endTimeMs,
      durationMs,
    });
  });

  return traces.sort((a, b) => b.durationMs - a.durationMs);
}

function buildTree(spans: ParsedSpan[]): SpanNode[] {
  const nodes = new Map<string, SpanNode>();
  spans.forEach((span) => {
    nodes.set(span.spanId, { ...span, children: [] });
  });

  const roots: SpanNode[] = [];
  nodes.forEach((node) => {
    if (node.parentSpanId && nodes.has(node.parentSpanId)) {
      nodes.get(node.parentSpanId)!.children.push(node);
    } else {
      roots.push(node);
    }
  });

  const sortByStart = (a: SpanNode, b: SpanNode) =>
    a.startTimeMs === b.startTimeMs
      ? a.durationMs - b.durationMs
      : a.startTimeMs - b.startTimeMs;

  nodes.forEach((node) => node.children.sort(sortByStart));
  roots.sort(sortByStart);

  return roots;
}

function decodeAttributes(attrs: any): AttributeMap {
  const result: AttributeMap = {};
  if (!Array.isArray(attrs)) {
    return result;
  }

  attrs.forEach((attr: any) => {
    const key = attr?.key;
    const value = attr?.value ?? attr?.v;
    if (!key) {
      return;
    }
    const decoded = decodeValue(value);
    if (decoded !== undefined) {
      result[key] = decoded;
    }
  });

  return result;
}

function normalizeKind(value: unknown): string | undefined {
  if (typeof value === 'number' && value in SPAN_KIND_LOOKUP) {
    return SPAN_KIND_LOOKUP[value];
  }
  if (typeof value === 'string' && value.trim().length) {
    return value.trim();
  }
  return undefined;
}

function decodeValue(value: any): AttributeValue | undefined {
  if (value === null) return null;
  if (value === undefined) return undefined;

  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (typeof value !== 'object') {
    return undefined;
  }

  if ('stringValue' in value) return value.stringValue as string;
  if ('boolValue' in value) return Boolean(value.boolValue);
  if ('intValue' in value) return Number(value.intValue);
  if ('doubleValue' in value) return Number(value.doubleValue);

  if ('arrayValue' in value && Array.isArray(value.arrayValue?.values)) {
    return value.arrayValue.values
      .map((item: any) => decodeValue(item))
      .filter((v: AttributeValue | undefined) => v !== undefined) as AttributeValue[];
  }

  if ('kvlistValue' in value && Array.isArray(value.kvlistValue?.values)) {
    const nested: Record<string, AttributeValue> = {};
    value.kvlistValue.values.forEach((item: any) => {
      if (item?.key) {
        const decoded = decodeValue(item.value);
        if (decoded !== undefined) {
          nested[item.key] = decoded;
        }
      }
    });
    return nested;
  }

  return undefined;
}

function toBigInt(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    try {
      return BigInt(Math.trunc(value));
    } catch {
      return null;
    }
  }
  if (typeof value === 'string' && value.trim().length) {
    try {
      return BigInt(value.trim());
    } catch {
      return null;
    }
  }
  return null;
}

function coerceTimestampMs(value: unknown): number | null {
  const numericBig = toBigInt(value);
  if (numericBig !== null) {
    // Heuristic: assume nanoseconds when value is larger than typical epoch ms.
    if (numericBig > 10_000_000_000_000n) {
      return Number(numericBig / 1_000_000n);
    }
    return Number(numericBig);
  }

  if (typeof value === 'string') {
    const dateMs = Date.parse(value);
    if (!Number.isNaN(dateMs)) {
      return dateMs;
    }
  }

  return null;
}

