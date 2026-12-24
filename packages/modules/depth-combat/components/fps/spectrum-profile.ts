import type { RunSummary } from '../../engine/fps-run';
import { loadSavedCorridorStyle, type CorridorStylePresetId } from '../hud/corridor-postfx';

export const STYLE_OPTIONS: readonly CorridorStylePresetId[] = ['realistic', 'comic_ink'];

export function loadSpectrumStyle() {
  const { preset, ps1Tier } = loadSavedCorridorStyle();
  return { preset: STYLE_OPTIONS.includes(preset) ? preset : STYLE_OPTIONS[0], ps1Tier };
}

export interface SavedRunRecord {
  bestGrade: RunSummary['grade'];
  wins: number;
  runs: number;
}

const RECORD_KEY = 'ruinalike_fps_run_record_v1';
const GRADE_RANK: Record<SavedRunRecord['bestGrade'], number> = { C: 1, B: 2, A: 3, S: 4 };

export function loadRecord(): SavedRunRecord {
  try {
    const raw = localStorage.getItem(RECORD_KEY);
    if (!raw) return { bestGrade: 'C', wins: 0, runs: 0 };
    const parsed = JSON.parse(raw) as Partial<SavedRunRecord>;
    return {
      bestGrade: parsed.bestGrade && Object.hasOwn(GRADE_RANK, parsed.bestGrade) ? parsed.bestGrade : 'C',
      wins: Number(parsed.wins) || 0,
      runs: Number(parsed.runs) || 0,
    };
  } catch {
    return { bestGrade: 'C', wins: 0, runs: 0 };
  }
}

export function saveRunResult(grade: SavedRunRecord['bestGrade'], won: boolean): SavedRunRecord {
  const cur = loadRecord();
  const next: SavedRunRecord = {
    bestGrade: GRADE_RANK[grade] > GRADE_RANK[cur.bestGrade] ? grade : cur.bestGrade,
    wins: cur.wins + (won ? 1 : 0),
    runs: cur.runs + 1,
  };
  try {
    localStorage.setItem(RECORD_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  return next;
}
