// Offline manifest shared by the Node checks and the Canvas loader.
export type Rect = { u: number; v: number; w: number; h: number; x: number; y: number; page: number };
export type Anchor =
  | 'right'
  | 'left'
  | 'head'
  | 'other'
  | 'hand'
  | 'arm'
  | 'body'
  | 'legs'
  | 'knee'
  | 'thigh'
  | 'thighL'
  | 'hip'
  | 'hipL'
  | 'palm'
  | 'edge'
  | 'gap';
export type Cel = {
  base: Rect & { offset: number };
  white?: Rect;
  tear?: Rect;
  right?: Rect;
  left?: Rect;
  anchors: Partial<Record<Anchor, [number, number]>>;
};
export type Atlas = {
  sha256: string;
  ppm: number;
  maskBytes: number;
  pages: { color: string; w: number; h: number }[];
  clips: Record<number, { name: string; duration: number; samples: Cel[] }>;
};
