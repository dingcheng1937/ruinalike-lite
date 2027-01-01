import { SpriteAssetBank } from '../../../../packages/modules/depth-combat/components/hud/fps-sprite-collider';
import type { Part } from '../../../../packages/modules/depth-combat/engine/track';
import type { RevivalState } from '../../../../packages/modules/depth-combat/engine/enemy-revival';
import manifestUrl from './atlas/poses.json?url';
import maskUrl from './atlas/zones.bin?url';
import type { Atlas, Cel, Rect } from './format.ts';

type Ink = CanvasRenderingContext2D;

const urls = import.meta.glob<string>('./atlas/*.webp', { eager: true, query: '?url', import: 'default' });

async function fetchFile(url: string) {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw Error('无法加载拾荒者图集 ' + response.status);
  return response;
}

export async function loadAtlas() {
  const [data, mask] = await Promise.all([
    fetchFile(manifestUrl).then((r) => r.json() as Promise<Atlas>),
    fetchFile(maskUrl).then((r) =>
      new Response(r.body!.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer(),
    ),
  ]);
  if (mask.byteLength !== data.maskBytes) throw Error('拾荒者蒙版不完整');
  const sheets = await Promise.all(
    data.pages.map(async (page) => {
      const img = new Image();
      img.src = urls['./atlas/' + page.color];
      await img.decode();
      if (img.naturalWidth !== page.w || img.naturalHeight !== page.h) throw Error('拾荒者图集尺寸不符');
      return img;
    }),
  );
  return new PaperAtlas(data, sheets, new Uint8Array(mask));
}

const zones: readonly (Part | undefined)[] = [undefined, 'body', 'legs', 'head', 'hand', 'head', 'head'];

// S09 owns cover ordering, penetration and stabbing. This bank replaces just
// the per-pixel lookup with the GLB surface labels baked alongside each cel.
export class PaperAtlas extends SpriteAssetBank {
  constructor(
    readonly data: Atlas,
    private sheets: HTMLImageElement[],
    private labels: Uint8Array,
  ) {
    super();
  }

  frameAt(clip: number, t: number) {
    const { samples, duration } = this.data.clips[clip];
    const index = Math.round(t * (samples.length - 1));
    return { cel: samples[index], clip, index, frame: 1 + (index / (samples.length - 1)) * duration * 0.024 };
  }

  // Pose keys are the byte offsets into the packed surface planes. The
  // transform bounds are exactly the cropped base tile, including padding.
  private planes = new Map<number, Cel['base']>();
  register(cel: Cel) {
    this.planes.set(cel.base.offset, cel.base);
    return cel.base.offset;
  }

  label(pose: number, lx: number, ly: number) {
    const b = this.planes.get(pose);
    if (!b || lx < 0 || ly < 0 || lx >= 160 || ly >= 300) return 0;
    return this.labels[pose + Math.floor((ly * b.h) / 300) * b.w + Math.floor((lx * b.w) / 160)];
  }

  override hitTestSprite(...[wx, wy, , pose, parts, box]: Parameters<SpriteAssetBank['hitTestSprite']>) {
    const lx = ((wx - box.x) / box.width + 0.5) * 160;
    const ly = ((wy - box.y) / box.height + 1) * 300;
    const part = zones[this.label(pose, lx, ly)];
    if (!part) return null;
    return { lx, ly, part: part === 'hand' && !parts.includes(part) ? ('body' as const) : part };
  }

  paint(c: Ink, cel: Cel, face: Pick<RevivalState, 'eye' | 'torn'>) {
    const stamp = (r?: Rect) => {
      if (r) c.drawImage(this.sheets[r.page], r.u, r.v, r.w, r.h, r.x, r.y, r.w, r.h);
    };
    stamp(cel.base);
    if (face.torn) stamp(cel.tear);
    stamp(face.eye ? cel[face.eye] : cel.white);
  }

  dispose() {
    this.planes.clear();
    this.labels = new Uint8Array();
    this.sheets = [];
  }
}
