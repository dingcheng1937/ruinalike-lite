<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';

import type { AttacheCaseBoard, CaseInstance } from '../engine/case-board';
import { shapeGeometry } from '../engine/shape';

const props = defineProps<{
  board: AttacheCaseBoard;
  combat?: Record<string, { active:boolean; fraction:number; text:string; badge?:string; warning:boolean; flash:boolean }>;
  belt?: boolean;
  revision: number;
  picking: {
    mode: 'board' | 'tray' | 'craft';
    uid: string;
    itemId: string;
    rotation: number;
    originX?: number;
    originY?: number;
    originRot?: number;
  } | null;
  selectedUid: string | null;
}>();

const emit = defineEmits<{
  pickBoardItem: [inst: CaseInstance];
  selectItem: [uid: string | null];
  placeAt: [x: number, y: number];
  rotateRequest: [];
  cancelPick: [];
  hoverItem: [inst: CaseInstance | null];
}>();

const canvasEl = ref<HTMLCanvasElement | null>(null);
const hoverCell = ref<{ x: number; y: number } | null>(null);
const imageCache = new Map<string, { img: HTMLImageElement; loaded: boolean; failed: boolean }>();

const PAD = 14;
const CELL = 56;

const TYPE_COLORS: Record<string, string> = {
  weapon: 'rgba(180, 90, 35, 0.55)',
  ammo: 'rgba(165, 130, 38, 0.52)',
  medical: 'rgba(42, 138, 88, 0.55)',
  attachment: 'rgba(45, 135, 175, 0.58)',
  key: 'rgba(155, 115, 42, 0.55)',
  component: 'rgba(120, 82, 165, 0.52)',
};

function getItemImage(itemId: string): HTMLImageElement | null {
  const def = props.board.getDef(itemId);
  if (!def?.icon) return null;
  const src = /^(https?:|data:|blob:|\/)/.test(def.icon) ? def.icon : import.meta.env.BASE_URL + def.icon;
  if (!src) return null;
  let rec = imageCache.get(itemId);
  if (!rec) {
    const img = new Image();
    rec = { img, loaded: false, failed: false };
    img.onload = () => {
      rec!.loaded = true;
      draw();
    };
    img.onerror = () => {
      rec!.failed = true;
    };
    img.src = src;
    imageCache.set(itemId, rec);
  }
  return rec.loaded && !rec.failed ? rec.img : null;
}

function cellFromPointer(e: MouseEvent): { x: number; y: number } | null {
  const canvas = canvasEl.value;
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const logicalW = PAD * 2 + props.board.cols * CELL;
  const logicalH = PAD * 2 + props.board.rows * CELL;
  const lx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * logicalW;
  const ly = ((e.clientY - rect.top) / Math.max(1, rect.height)) * logicalH;
  const gx = Math.floor((lx - PAD) / CELL);
  const gy = Math.floor((ly - PAD) / CELL);
  if (gx < 0 || gy < 0 || gx >= props.board.cols || gy >= props.board.rows) return null;
  return { x: gx, y: gy };
}

let drag: { x: number; y: number; dx: number; dy: number } | null = null;

function dropCell(cell: { x: number; y: number }) {
  const pick = props.picking;
  if (!pick || pick.mode !== 'board' || !drag) return cell;
  const {width, height} = props.board.getPreviewSize(pick.itemId, pick.rotation);
  return {
    x: Math.max(0, Math.min(props.board.cols - width, cell.x - Math.min(width - 1, drag.dx))),
    y: Math.max(0, Math.min(props.board.rows - height, cell.y - Math.min(height - 1, drag.dy))),
  };
}

function release(e: MouseEvent) {
  if (!drag || e.button !== 0) return;
  const moved = Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5;
  const cell = cellFromPointer(e);
  const pos = cell && dropCell(cell);
  drag = null;
  if (!moved || props.picking?.mode !== 'board') return;
  if (!pos || !props.board.canPlaceDefAt(props.picking.itemId, pos.x, pos.y, props.picking.rotation, props.picking.uid).ok) {
    emit('cancelPick');
  } else emit('placeAt', pos.x, pos.y);
}
function abortDrag() {
  if (drag) emit('cancelPick');
  drag = null;
}

function onMouseMove(e: MouseEvent) {
  const cell = cellFromPointer(e);
  hoverCell.value = cell;
  if (!cell) {
    emit('hoverItem', null);
  } else {
    const owner = props.board.occupancy.ownerOf(cell.x, cell.y);
    const inst = owner ? props.board.placed.find((p) => p.uid === owner) ?? null : null;
    emit('hoverItem', inst);
  }
  draw();
}

function onMouseLeave() {
  hoverCell.value = null;
  emit('hoverItem', null);
  draw();
}

function onMouseDown(e: MouseEvent) {
  if (props.combat) {
    const hit = cellFromPointer(e);
    if (hit && e.button === 0) emit('selectItem',props.board.occupancy.ownerOf(hit.x,hit.y) ?? null);
    return;
  }
  if (e.button === 2) {
    e.preventDefault();
    emit('rotateRequest');
    return;
  }
  if (e.button !== 0) return;
  const cell = cellFromPointer(e);
  if (!cell) return;

  if (props.picking) {
    emit('placeAt', cell.x, cell.y);
    return;
  }

  const owner = props.board.occupancy.ownerOf(cell.x, cell.y);
  if (!owner) {
    emit('selectItem', null);
    return;
  }
  const inst = props.board.placed.find((p) => p.uid === owner);
  if (!inst) return;
  emit('selectItem', inst.uid);
  drag = { x: e.clientX, y: e.clientY, dx: cell.x - inst.x, dy: cell.y - inst.y };
  hoverCell.value = cell;
  emit('pickBoardItem', inst);
}

type Ctx2D = CanvasRenderingContext2D;

function fitTextLines(
  ctx: Ctx2D,
  text: string,
  maxWidth: number,
  maxLines: number,
  font: string,
): string[] {
  ctx.font = font;
  if (ctx.measureText(text).width <= maxWidth) return [text];
  const lines: string[] = [];
  let current = '';
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const candidate = current + ch;
    if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
      if (lines.length === maxLines) break;
    } else {
      current = candidate;
    }
  }
  if (lines.length < maxLines && current.length > 0) {
    lines.push(current);
  }
  const consumed = lines.join('').length;
  if (consumed < chars.length && lines.length > 0) {
    let last = lines[lines.length - 1];
    while (last.length > 0 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[lines.length - 1] = `${last}…`;
  }
  return lines.slice(0, maxLines);
}

function drawItemLabel(
  ctx: Ctx2D,
  name: string,
  bx: number,
  by: number,
  bw: number,
  bh: number,
): number {
  const maxWidth = Math.max(30, bw - 8);
  let font = '600 10px "Segoe UI", "Microsoft YaHei", sans-serif';
  let lines = fitTextLines(ctx, name, maxWidth, 1, font);
  if (lines.length > 1 || lines[0].endsWith('…')) {
    lines = fitTextLines(ctx, name, maxWidth, 2, font);
    if (lines.some((line) => line.endsWith('…'))) {
      font = '600 9px "Segoe UI", "Microsoft YaHei", sans-serif';
      lines = fitTextLines(ctx, name, maxWidth, 2, font);
    }
  }
  const lineH = 12;
  const totalH = lines.length * lineH;
  const padX = 5;
  const pillW = Math.min(bw - 2, Math.max(...lines.map((line) => ctx.measureText(line).width)) + padX * 2);
  const pillX = bx + (bw - pillW) / 2;
  const pillY = by + bh - totalH - 5;
  ctx.save();
  ctx.fillStyle = 'rgba(6, 10, 16, 0.72)';
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, totalH + 2, 4);
  ctx.fill();
  ctx.fillStyle = '#f1f5f9';
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], bx + bw / 2, pillY + 1 + i * lineH);
  }
  ctx.restore();
  return totalH + 4;
}

function draw() {
  const canvas = canvasEl.value;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const cols = props.board.cols;
  const rows = props.board.rows;
  const logicalW = PAD * 2 + cols * CELL;
  const logicalH = PAD * 2 + rows * CELL;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(logicalW * dpr) || canvas.height !== Math.round(logicalH * dpr)) {
    canvas.width = Math.round(logicalW * dpr);
    canvas.height = Math.round(logicalH * dpr);
    canvas.style.width = `${logicalW}px`;
    canvas.style.height = `${logicalH}px`;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Outer case frame
  ctx.fillStyle = '#0c1017';
  ctx.fillRect(0, 0, logicalW, logicalH);
  ctx.strokeStyle = 'rgba(244, 203, 114, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(2, 2, logicalW - 4, logicalH - 4);

  // Grid cells
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const unlocked = props.board.unlockedCells.has(`${x},${y}`);
      const px = PAD + x * CELL;
      const py = PAD + y * CELL;
      ctx.fillStyle = unlocked ? '#141c29' : '#090c11';
      ctx.fillRect(px + 1, py + 1, CELL - 2, CELL - 2);
      ctx.strokeStyle = unlocked ? 'rgba(148, 173, 214, 0.22)' : 'rgba(71, 85, 105, 0.16)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 1, py + 1, CELL - 2, CELL - 2);
      if (!unlocked) {
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.22)';
        ctx.beginPath();
        ctx.moveTo(px + 8, py + 8);
        ctx.lineTo(px + CELL - 8, py + CELL - 8);
        ctx.stroke();
      }
    }
  }

  // Placed items
  for (const inst of props.board.placed) {
    if (props.picking?.uid === inst.uid) continue;
    const def = props.board.getDef(inst.id);
    if (!def) continue;
    const geom = shapeGeometry(def.shapePattern, inst.rotation, inst.x, inst.y);
    const fill = def.color ?? TYPE_COLORS[def.type] ?? 'rgba(71, 85, 105, 0.55)';
    const isSelected = props.selectedUid === inst.uid;

    for (const c of geom.cells) {
      const px = PAD + c.x * CELL;
      const py = PAD + c.y * CELL;
      ctx.fillStyle = fill;
      ctx.fillRect(px + 2, py + 2, CELL - 4, CELL - 4);
      ctx.strokeStyle = isSelected ? '#f4cb72' : 'rgba(226, 232, 240, 0.45)';
      ctx.lineWidth = isSelected ? 2 : 1;
      ctx.strokeRect(px + 2, py + 2, CELL - 4, CELL - 4);
    }

    // Buff points indicator (☆/◇/○)
    for (const bp of geom.buffPoints) {
      if (bp.x < 0 || bp.y < 0 || bp.x >= cols || bp.y >= rows) continue;
      const cx = PAD + (bp.x + 0.5) * CELL;
      const cy = PAD + (bp.y + 0.5) * CELL;
      ctx.fillStyle = 'rgba(111, 227, 242, 0.22)';
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#6fe3f2';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('★', cx, cy);
    }

      // Bounding box label / icon
      if (geom.cells.length > 0) {
        const minX = Math.min(...geom.cells.map((c) => c.x));
        const minY = Math.min(...geom.cells.map((c) => c.y));
        const maxX = Math.max(...geom.cells.map((c) => c.x));
        const maxY = Math.max(...geom.cells.map((c) => c.y));
        const bx = PAD + minX * CELL;
        const by = PAD + minY * CELL;
        const bw = (maxX - minX + 1) * CELL;
        const bh = (maxY - minY + 1) * CELL;

        ctx.font = '600 10px "Segoe UI", "Microsoft YaHei", sans-serif';
        const probeLines = fitTextLines(ctx, def.name, Math.max(30, bw - 8), 2, ctx.font);
        const labelReserve = probeLines.length > 1 ? 26 : 15;

        const img = getItemImage(inst.id);
        if (img) {
          ctx.save();
          ctx.globalAlpha = 0.95;
          const padImg = 6;
          const size = Math.max(14, Math.min(bw - padImg * 2, bh - padImg - labelReserve));
          ctx.drawImage(img, bx + (bw - size) / 2, by + (bh - labelReserve - size) / 2 + 2, size, size);
          ctx.restore();
        } else {
          ctx.fillStyle = '#f8fafc';
          ctx.font = 'bold 15px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(
            def.glyph ?? def.name.slice(0, 2),
            bx + bw / 2,
            by + (bh - labelReserve) / 2,
          );
        }

        drawItemLabel(ctx, def.name, bx, by, bw, bh);
      }
  }

  // Adjacency synergy lines
  for (const link of props.belt ? props.board.beltLinks() : props.board.getAdjacencyLinks()) {
    const src = props.board.placed.find((p) => p.uid === link.sourceUid);
    const dst = props.board.placed.find((p) => p.uid === link.targetUid);
    if (!src || !dst) continue;
    const srcDef = props.board.getDef(src.id);
    const dstDef = props.board.getDef(dst.id);
    if (!srcDef || !dstDef) continue;
    const sg = shapeGeometry(srcDef.shapePattern, src.rotation, src.x, src.y);
    const dg = shapeGeometry(dstDef.shapePattern, dst.rotation, dst.x, dst.y);
    if (!sg.cells.length || !dg.cells.length) continue;
    const sx = PAD + (sg.cells.reduce((a, c) => a + c.x, 0) / sg.cells.length + 0.5) * CELL;
    const sy = PAD + (sg.cells.reduce((a, c) => a + c.y, 0) / sg.cells.length + 0.5) * CELL;
    const dx = PAD + (dg.cells.reduce((a, c) => a + c.x, 0) / dg.cells.length + 0.5) * CELL;
    const dy = PAD + (dg.cells.reduce((a, c) => a + c.y, 0) / dg.cells.length + 0.5) * CELL;

    ctx.save();
    ctx.strokeStyle = 'rgba(111, 227, 242, 0.85)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(dx, dy);
    ctx.stroke();
    ctx.restore();
  }

  if (props.belt) {
    ctx.save();
    const split = PAD + props.board.beltRows * CELL;
    ctx.fillStyle = 'rgba(0,6,10,.6)';
    ctx.fillRect(PAD,split,cols*CELL,rows*CELL-props.board.beltRows*CELL);
    ctx.strokeStyle = '#d6b770';
    ctx.lineWidth = 3;
    ctx.strokeRect(PAD,PAD,cols*CELL,split-PAD);
    for (const inst of props.board.placed) {
      const state = props.combat?.[inst.uid];
      const def = props.board.getDef(inst);
      if (!def) continue;
      const {cells} = shapeGeometry(def.shapePattern,inst.rotation,inst.x,inst.y);
      const inBelt = props.board.inBelt(inst);
      for (const c of cells) {
        const x=PAD+c.x*CELL, y=PAD+c.y*CELL;
        if (!inBelt || (props.combat && !state?.active)) {
          ctx.fillStyle='rgba(6,10,16,.52)';
          ctx.fillRect(x,y,CELL,CELL);
        } else if (state) {
          if(state.flash){ctx.fillStyle='#ffe69b99';ctx.fillRect(x,y,CELL,CELL)}
          ctx.fillStyle=state.flash?'#f9efba88':'#47d2ae52';
          ctx.fillRect(x,y+CELL*(1-state.fraction),CELL,CELL*state.fraction);
        }
        if (state?.warning || props.selectedUid===inst.uid) {
          ctx.strokeStyle=state?.warning?'#fa795c':'#ffdb8c';
          ctx.strokeRect(x+2,y+2,CELL-4,CELL-4);
        }
      }
      const text = inBelt ? state?.text : '锁定';
      if (text && cells.length) {
        const x=PAD+cells[0].x*CELL, y=PAD+cells[0].y*CELL;
        ctx.fillStyle='#071116ed';ctx.fillRect(x+2,y+2,CELL-4,20);
        ctx.fillStyle=state?.warning?'#ff997c':'#d8f7e9';
        ctx.font='bold 14px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillText(text,x+CELL/2,y+12,CELL-6);
        if(state?.badge){
          const bottom=Math.max(...cells.map(c=>c.y));
          const row=cells.filter(c=>c.y===bottom);
          const left=PAD+Math.min(...row.map(c=>c.x))*CELL;
          const w=row.length*CELL;
          const base=PAD+(bottom+1)*CELL;
          ctx.fillStyle='#071116ed';ctx.fillRect(left+3,base-24,w-6,21);
          ctx.fillStyle='#ffe09e';ctx.fillText(state.badge,left+w/2,base-14,w-8);
        }
      }
    }
    ctx.restore();
  }

  // Picking ghost preview
  if (props.picking && hoverCell.value) {
    const def = props.board.getDef(props.picking.itemId);
    if (def) {
      const pos = dropCell(hoverCell.value);
      const geom = shapeGeometry(
        def.shapePattern,
        props.picking.rotation,
        pos.x,
        pos.y,
      );
      const valid = props.board.canFitGeometry(geom, props.picking.uid).ok;
      for (const c of geom.cells) {
        if (c.x < 0 || c.y < 0 || c.x >= cols || c.y >= rows) continue;
        const px = PAD + c.x * CELL;
        const py = PAD + c.y * CELL;
        ctx.fillStyle = valid ? 'rgba(74, 222, 128, 0.34)' : 'rgba(248, 113, 113, 0.36)';
        ctx.fillRect(px + 2, py + 2, CELL - 4, CELL - 4);
        ctx.strokeStyle = valid ? '#4ade80' : '#f87171';
        ctx.lineWidth = 2;
        ctx.strokeRect(px + 2, py + 2, CELL - 4, CELL - 4);
      }
      for (const bp of geom.buffPoints) {
        if (bp.x < 0 || bp.y < 0 || bp.x >= cols || bp.y >= rows) continue;
        const cx = PAD + (bp.x + 0.5) * CELL;
        const cy = PAD + (bp.y + 0.5) * CELL;
        ctx.fillStyle = '#6fe3f2';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('★', cx, cy);
      }
    }
  }
}

watch(
  () => [props.revision, props.picking, props.selectedUid],
  () => {
    draw();
  },
  { deep: true },
);

onMounted(() => {
  window.addEventListener('mouseup', release);
  window.addEventListener('blur', abortDrag);
  draw();
});

onUnmounted(() => {
  window.removeEventListener('mouseup', release);
  window.removeEventListener('blur', abortDrag);
  imageCache.clear();
});
</script>

<template>
  <canvas
    ref="canvasEl"
    class="grid-case-canvas"
    data-testid="grid-case-canvas"
    @mousemove="onMouseMove"
    @mouseleave="onMouseLeave"
    @mousedown="onMouseDown"
    @contextmenu.prevent
  />
</template>
