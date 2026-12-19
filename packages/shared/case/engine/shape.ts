export interface ShapeCell {
  x: number;
  y: number;
}

export type BuffGlyphType = 'star' | 'diamondBuff' | 'circleBuff';

export interface ShapeBuffPoint {
  x: number;
  y: number;
  buffType: BuffGlyphType;
}

export interface ParsedShape {
  cells: ShapeCell[];
  buffPoints: ShapeBuffPoint[];
  width: number;
  height: number;
}

export interface AbsShape {
  cells: ShapeCell[];
  buffPoints: ShapeBuffPoint[];
}

const GLYPHS: Record<string, 'cell' | BuffGlyphType> = {
  '▣': 'cell',
  '☆': 'star',
  '◇': 'diamondBuff',
  '○': 'circleBuff',
};

export function parseShape(pattern: string): ParsedShape {
  const rawLines = String(pattern || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''));

  let start = 0;
  let end = rawLines.length - 1;
  while (start <= end && rawLines[start].trim() === '') start++;
  while (end >= start && rawLines[end].trim() === '') end--;
  const lines = start <= end ? rawLines.slice(start, end + 1) : [];

  const cells: ShapeCell[] = [];
  const buffPoints: ShapeBuffPoint[] = [];

  lines.forEach((line, y) => {
    const chars = Array.from(line);
    chars.forEach((ch, x) => {
      const kind = GLYPHS[ch];
      if (kind === 'cell') cells.push({ x, y });
      else if (kind) buffPoints.push({ x, y, buffType: kind });
    });
  });

  if (cells.length === 0) {
    return { cells: [], buffPoints: [], width: 0, height: 0 };
  }

  // Normalize relative to occupied cells while keeping relative leading indent intact.
  const minX = Math.min(...cells.map((c) => c.x));
  const minY = Math.min(...cells.map((c) => c.y));
  const maxX = Math.max(...cells.map((c) => c.x));
  const maxY = Math.max(...cells.map((c) => c.y));

  return {
    cells: cells.map((c) => ({ x: c.x - minX, y: c.y - minY })),
    buffPoints: buffPoints.map((b) => ({
      x: b.x - minX,
      y: b.y - minY,
      buffType: b.buffType,
    })),
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

export function rotateCell(cell: ShapeCell, rotation: number): ShapeCell {
  let x = cell.x;
  let y = cell.y;
  const steps = ((rotation % 4) + 4) % 4;
  for (let i = 0; i < steps; i++) {
    const nx = -y;
    y = x;
    x = nx;
  }
  return { x, y };
}

export function rotateShape(geom: ParsedShape, rotation: number): ParsedShape {
  if (!geom || geom.cells.length === 0) {
    return { cells: [], buffPoints: [], width: 0, height: 0 };
  }
  const steps = ((rotation % 4) + 4) % 4;
  const rotCells = geom.cells.map((c) => rotateCell(c, steps));
  const minX = Math.min(...rotCells.map((c) => c.x));
  const minY = Math.min(...rotCells.map((c) => c.y));
  const maxX = Math.max(...rotCells.map((c) => c.x));
  const maxY = Math.max(...rotCells.map((c) => c.y));

  return {
    cells: rotCells.map((c) => ({ x: c.x - minX, y: c.y - minY })),
    buffPoints: geom.buffPoints.map((b) => {
      const p = rotateCell(b, steps);
      return { x: p.x - minX, y: p.y - minY, buffType: b.buffType };
    }),
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

export function absShape(geom: ParsedShape, gx: number, gy: number): AbsShape {
  return {
    cells: geom.cells.map((c) => ({ x: c.x + gx, y: c.y + gy })),
    buffPoints: geom.buffPoints.map((b) => ({
      x: b.x + gx,
      y: b.y + gy,
      buffType: b.buffType,
    })),
  };
}

export function shapeGeometry(pattern: string, rotation = 0, gx = 0, gy = 0): AbsShape {
  return absShape(rotateShape(parseShape(pattern), rotation), gx, gy);
}
