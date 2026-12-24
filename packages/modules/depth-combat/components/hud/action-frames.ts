// First five indices are the existing atlas. Additional poses are rendered once per
// sheet and shared by the colour pass, hit masks, anatomy anchors and outlines.
export const BEND = 5;
export const REACH = 13;
export const LIFT = 21;
export const FOLLOW = 29;
export const LAST_POSE = 36;
type Sheet = 'default' | 'brute' | 'latcher';
type Ink = CanvasRenderingContext2D;

export function actionGeometry(sheet: Sheet, pose: number) {
  const follow = pose >= FOLLOW;
  const fold = pose >= BEND && pose < REACH;
  const grab = pose >= REACH && pose < LIFT;
  const t = ((pose - BEND) % 8) / 7;
  const low = sheet === 'latcher';
  const heavy = sheet === 'brute';
  const frame = follow ? 0 : fold ? 2 : grab && !low ? 0 : 1;
  const pivot = low ? 185 : 176;
  const angle = follow
    ? 0.24 * t
    : fold
      ? 0.12 + t * (low ? 0.66 : 0.83)
      : grab
        ? 0
        : (heavy ? 1 : -1) * (1 - t) * 0.23;
  const dy = follow ? 8 * t : grab ? 17 * (1 - t) : fold ? 5 + 9 * t : 0;
  const dx = follow
    ? -8 * t
    : fold
      ? -t * (low ? 22 : heavy ? 9 : 16)
      : grab && !low && !heavy
        ? -9
        : 0;
  const [hx, hy] = (
    low
      ? [
          [80, 174],
          [80, 114],
          [58, 66],
        ]
      : heavy
        ? [
            [78, 92],
            [94, 91],
            [58, 92],
          ]
        : [
            [98, 97],
            [86, 91],
            [66, 90],
          ]
  )[frame];
  const head = [
    80 + dx + (hx - 80) * Math.cos(angle) - (hy - pivot) * Math.sin(angle),
    pivot + dy + (hx - 80) * Math.sin(angle) + (hy - pivot) * Math.cos(angle),
  ];
  return { frame, pivot, dx, dy, angle, head, t, grab, fold, follow };
}

// Separate the reaching arm at the shoulder and elbow. The claw and sleeve
// are from the same enemy set, in the same 160 by 300 anatomy space.
function reach(c: Ink, source: HTMLImageElement, side: number, t: number, low: boolean) {
  c.save();
  c.translate(80 + side * (low ? 27 : 24), low ? 128 : 124);
  c.scale(-side, 1);
  c.rotate(-1.17 * (1 - t) ** 2 + 0.36 * t ** 4);
  if (!low) c.filter = 'sepia(.75) brightness(.96)';
  c.scale(0.97, 1.04);
  c.translate(-52, -128);
  const part = (clip: string) => {
    c.save();
    c.clip(new Path2D(clip));
    c.drawImage(
      source,
      source.naturalWidth / 5,
      0,
      source.naturalWidth / 5,
      source.naturalHeight,
      0,
      0,
      160,
      300,
    );
    c.restore();
  };
  part('M12 122L31 117Q55 103 58 125Q56 138 20 144Z');
  c.translate(22, 131);
  c.rotate(-0.38 * Math.sin(t * Math.PI) + 0.48 * t ** 4);
  c.translate(-22, -131);
  part('M0 68H43L30 124L26 137H0Z');
  c.restore();
}

export function paintAction(
  sheet: Sheet,
  pose: number,
  image: HTMLImageElement,
  claws?: HTMLImageElement,
) {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 600;
  const c = canvas.getContext('2d')!;
  c.scale(2, 2);
  const { frame, pivot, dx, dy, angle, t, grab, fold, follow } = actionGeometry(sheet, pose);
  const fw = image.naturalWidth / 5;
  const low = sheet === 'latcher';
  const heavy = sheet === 'brute';
  const draw = (path: string, index = frame) => {
    c.save();
    c.clip(new Path2D(path));
    c.drawImage(image, index * fw, 0, fw, image.naturalHeight, 0, 0, 160, 300);
    c.restore();
  };
  // Keep planted legs separate from the held weapon and arms.
  if (follow && low) draw('M0 178H160V300H0Z');
  else if (follow && !low && !heavy) draw('M0 145H160V300H0Z', 1);
  else if (grab) draw('M0 141H160V300H0Z', 1);
  else if (fold && !low) draw('M0 142H160V300H0Z', 1);
  else draw('M0 ' + (pivot - 12) + 'H160V300H0Z');
  c.save();
  c.translate(80 + dx, pivot + dy);
  c.rotate(angle);
  c.translate(-80, -pivot);
  if (follow && !low && !heavy) {
    // Extend the throwing arm from the shoulder, leaving the released axe in world space.
    draw('M59 59H140V210H103V179H52L59 144Q41 121 59 106Z');
    c.translate(66, 121);
    c.rotate(-1.15 * t);
    c.translate(-66, -121);
    draw('M20 105L57 105L69 120L47 163L50 194L44 202L34 199L33 182L22 168Z');
  } else if (follow && low) {
    draw('M0 0H160V219L115 198L87 200L55 218H0Z');
  } else if (grab && claws) {
    draw(
      low
        ? 'M53 85H106L116 136L110 177H46L41 136Z'
        : heavy
          ? 'M44 50H105L108 115L97 144H55L49 113Z'
          : 'M54 50H122L105 132L100 184H55L59 127Z',
    );
    for (const side of [-1, 1]) reach(c, claws, side, t, low);
  } else {
    draw('M0 0H160V' + (pivot + 7) + 'H0Z');
    if (fold && low && claws) {
      c.save();
      c.translate(99, 110);
      c.rotate(-0.14);
      c.scale(1.13, 1.32);
      c.translate(-52, -128);
      c.clip(new Path2D('M0 68H43L30 117L55 111L57 137L15 146Z'));
      c.drawImage(
        claws,
        claws.naturalWidth / 5,
        0,
        claws.naturalWidth / 5,
        claws.naturalHeight,
        0,
        0,
        160,
        300,
      );
      c.restore();
    }
  }
  c.restore();
  return canvas;
}
