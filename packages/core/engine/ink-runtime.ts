import { Story } from 'inkjs';
import type { ChoiceOption, FlagPrimitive, PuzzleRequest } from './types.ts';

export interface InkCallbacks {
  hasFlag: (path: string) => boolean;
  setFlag: (path: string, value: FlagPrimitive) => void;
  addFlag: (path: string, delta: number) => void;
  hasItem: (id: string, count: number) => boolean;
  addItem: (id: string, count: number) => void;
  removeItem: (id: string, count: number) => void;
  startQuest: (questId: string) => void;
  startObjective: (questId: string, objId: string) => void;
  completeObjective: (questId: string, objId: string) => void;
  completeQuest: (questId: string) => void;
  onLine: (speakerId: string, text: string) => void;
  onFlash: (tone: 'white' | 'red' | 'blue' | 'amber') => void;
  onTitleCard: (eyebrow: string, title: string, subtitle: string) => void;
  onChoices: (choices: ChoiceOption[]) => void;
  onReturnToMap: (targetId?: string) => void;
  openPuzzle: (req: Omit<PuzzleRequest, 'resolve'>) => Promise<boolean>;
}

export interface InkHost {
  runKnot: (knotName: string) => Promise<void>;
  choose: (index: number) => Promise<void>;
  exportStateJson: () => string;
  importStateJson: (json: string) => void;
  hasKnot: (knotName: string) => boolean;
}

function parseTag(rawTag: string): { key: string; value: string } {
  const colonIdx = rawTag.indexOf(':');
  if (colonIdx === -1) return { key: rawTag.trim(), value: '' };
  return {
    key: rawTag.slice(0, colonIdx).trim(),
    value: rawTag.slice(colonIdx + 1).trim(),
  };
}

function parsePuzzleTag(raw: string): Omit<PuzzleRequest, 'resolve'> | null {
  const parts = raw.split(';;').map((s) => s.trim());
  if (parts.length < 7) return null;
  const mode = parts[0] as 'symbols' | 'code' | 'safe';
  if (mode !== 'symbols' && mode !== 'code' && mode !== 'safe') return null;

  const [ , rawAnswer, optionsCsv, title, hint, okKnot, failKnot ] = parts;
  const answer = mode === 'code' ? rawAnswer : rawAnswer.replaceAll('/', '|');

  return {
    mode,
    answer,
    options: optionsCsv.split(',').map((s) => s.trim()).filter(Boolean),
    title,
    hint: hint || undefined,
    okKnot,
    failKnot,
  };
}

export function createInkHost(storyJson: Record<string, unknown> | string, cb: InkCallbacks): InkHost {
  const payload = typeof storyJson === 'string' ? storyJson : JSON.stringify(storyJson);
  const story = new Story(payload);
  story.allowExternalFunctionFallbacks = false;

  // Pure readers can run during Ink lookahead; all mutators MUST set lookaheadSafe = false
  story.BindExternalFunction('has_flag', (path: string) => cb.hasFlag(String(path)), true);
  story.BindExternalFunction(
    'has_item',
    (id: string, count: number) => cb.hasItem(String(id), Number(count ?? 1)),
    true,
  );

  story.BindExternalFunction(
    'set_flag',
    (path: string, val: FlagPrimitive) => {
      cb.setFlag(String(path), val);
    },
    false,
  );
  story.BindExternalFunction(
    'add_flag',
    (path: string, delta: number) => {
      cb.addFlag(String(path), Number(delta ?? 0));
    },
    false,
  );
  story.BindExternalFunction(
    'add_item',
    (id: string, count: number) => {
      cb.addItem(String(id), Number(count ?? 1));
    },
    false,
  );
  story.BindExternalFunction(
    'remove_item',
    (id: string, count: number) => {
      cb.removeItem(String(id), Number(count ?? 1));
    },
    false,
  );
  story.BindExternalFunction(
    'start_quest',
    (questId: string) => {
      cb.startQuest(String(questId));
    },
    false,
  );
  story.BindExternalFunction(
    'start_objective',
    (questId: string, objId: string) => {
      cb.startObjective(String(questId), String(objId));
    },
    false,
  );
  story.BindExternalFunction(
    'complete_objective',
    (questId: string, objId: string) => {
      cb.completeObjective(String(questId), String(objId));
    },
    false,
  );
  story.BindExternalFunction(
    'complete_quest',
    (questId: string) => {
      cb.completeQuest(String(questId));
    },
    false,
  );

  async function drain(): Promise<void> {
    let pendingReturnToMap: string | undefined;
    let shouldReturnToMap = false;

    while (story.canContinue) {
      const rawLine = story.Continue() ?? '';
      const tags = story.currentTags ?? [];
      let speaker = 'narrator';
      let puzzleReq: Omit<PuzzleRequest, 'resolve'> | null = null;

      for (const t of tags) {
        const { key, value } = parseTag(t);
        if (key === 'speaker' && value) {
          speaker = value;
        } else if (key === 'flash') {
          const tone = value === 'red' || value === 'blue' || value === 'amber' ? value : 'white';
          cb.onFlash(tone);
        } else if (key === 'titleCard') {
          const [title = '', eyebrow = '', subtitle = ''] = value.split(';;').map((s) => s.trim());
          cb.onTitleCard(eyebrow, title, subtitle);
        } else if (key === 'returnToMap') {
          shouldReturnToMap = true;
          pendingReturnToMap = value || undefined;
        } else if (key === 'puzzle') {
          puzzleReq = parsePuzzleTag(value);
        }
      }

      const trimmed = rawLine.trim();
      if (trimmed && trimmed !== '[PUZZLE]' && trimmed !== '[CMD]') {
        cb.onLine(speaker, trimmed);
      }

      if (puzzleReq) {
        const ok = await cb.openPuzzle(puzzleReq);
        story.ChoosePathString(ok ? puzzleReq.okKnot : puzzleReq.failKnot, true);
      }
    }

    if (story.currentChoices.length > 0) {
      cb.onChoices(
        story.currentChoices.map((c: { index: number; text: string }) => ({
          index: c.index,
          text: c.text,
        })),
      );
      return;
    }

    cb.onChoices([]);
    if (shouldReturnToMap) {
      cb.onReturnToMap(pendingReturnToMap);
    }
  }

  return {
    async runKnot(knotName: string) {
      cb.onChoices([]);
      story.ChoosePathString(knotName, true);
      await drain();
    },
    async choose(index: number) {
      cb.onChoices([]);
      story.ChooseChoiceIndex(index);
      await drain();
    },
    exportStateJson() {
      return story.state.ToJson();
    },
    importStateJson(json: string) {
      if (json) story.state.LoadJson(json);
    },
    hasKnot(knotName: string) {
      return Boolean(story.mainContentContainer.namedContent.get(knotName));
    },
  };
}
