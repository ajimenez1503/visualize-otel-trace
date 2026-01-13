export type AttributeValue =
  | string
  | number
  | boolean
  | null
  | AttributeValue[]
  | Record<string, AttributeValue>;

export type AttributeMap = Record<string, AttributeValue>;

export interface ParsedSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  serviceName?: string;
  kind?: string;
  resourceAttributes: AttributeMap;
  startTimeMs: number;
  endTimeMs: number;
  durationMs: number;
  statusCode?: string;
  statusMessage?: string;
  attributes: AttributeMap;
}

export interface ServiceNode {
  name: string;
  spanCount: number;
  errorCount: number;
  avgDurationMs: number;
}

export interface ServiceEdge {
  from: string;
  to: string;
  count: number;
  errorCount: number;
  avgDurationMs: number;
}

export interface SpanNode extends ParsedSpan {
  children: SpanNode[];
}

export interface ParsedTrace {
  traceId: string;
  spans: ParsedSpan[];
  roots: SpanNode[];
  startTimeMs: number;
  endTimeMs: number;
  durationMs: number;
}

export interface ParseResult {
  traces: ParsedTrace[];
  errors: string[];
}

