import { isMap, isPair, isScalar, isSeq, LineCounter, parseDocument, type Node, type ParsedNode } from 'yaml';

export interface SourceLocation {
  line: number;
  column: number;
}

export interface ParsedYamlDoc {
  data: unknown;
  errors: Array<{ message: string; line?: number; column?: number }>;
  locate: (pathSegments: ReadonlyArray<string | number>) => SourceLocation | null;
}

function getNodeOffset(node: unknown): number | null {
  if (!node || typeof node !== 'object') return null;
  const range = (node as { range?: [number, number, number] }).range;
  if (Array.isArray(range) && typeof range[0] === 'number') {
    return range[0];
  }
  return null;
}

function getKeyText(keyNode: unknown): string | null {
  if (isScalar(keyNode)) {
    return String(keyNode.value ?? '');
  }
  if (keyNode && typeof keyNode === 'object' && 'value' in keyNode) {
    return String((keyNode as { value: unknown }).value ?? '');
  }
  return null;
}

export function parseYamlWithLocations(raw: string): ParsedYamlDoc {
  const lineCounter = new LineCounter();
  const doc = parseDocument(raw, { lineCounter });
  const errors = doc.errors.map((err) => {
    const startOffset = Array.isArray(err.pos) ? err.pos[0] : undefined;
    const pos = typeof startOffset === 'number' ? lineCounter.linePos(startOffset) : null;
    return {
      message: err.message,
      line: pos?.line,
      column: pos?.col,
    };
  });

  const data = doc.errors.length === 0 ? (doc.toJS() ?? {}) : null;

  function locate(pathSegments: ReadonlyArray<string | number>): SourceLocation | null {
    let cur: Node | ParsedNode | null = doc.contents;
    let bestOffset: number | null = getNodeOffset(cur);

    for (let i = 0; i < pathSegments.length; i++) {
      const seg = pathSegments[i];
      if (isMap(cur)) {
        const keyStr = String(seg);
        let foundPair: ReturnType<typeof cur.items.find> | undefined;
        for (const item of cur.items) {
          if (isPair(item) && getKeyText(item.key) === keyStr) {
            foundPair = item;
            break;
          }
        }
        if (!foundPair) {
          break;
        }
        const isLast = i === pathSegments.length - 1;
        const valOff = getNodeOffset(foundPair.value);
        const keyOff = getNodeOffset(foundPair.key);
        if (isLast) {
          bestOffset = valOff ?? keyOff ?? bestOffset;
          break;
        }
        bestOffset = valOff ?? keyOff ?? bestOffset;
        cur = (foundPair.value as Node | ParsedNode | null) ?? null;
      } else if (isSeq(cur)) {
        const idx = typeof seg === 'number' ? seg : Number.parseInt(String(seg), 10);
        if (!Number.isInteger(idx) || idx < 0 || idx >= cur.items.length) {
          break;
        }
        const item = cur.items[idx] as Node | ParsedNode | null;
        bestOffset = getNodeOffset(item) ?? bestOffset;
        cur = item;
      } else {
        break;
      }
    }

    if (bestOffset === null) return null;
    const pos = lineCounter.linePos(bestOffset);
    return { line: pos.line, column: pos.col };
  }

  return { data, errors, locate };
}
