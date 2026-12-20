import { Story } from 'inkjs';
import type { HeadlessModuleContext, HeadlessModuleHooks } from './module-hooks.ts';
import type { ChoiceOption, FlagPrimitive, GameBundle, PuzzleRequest } from './types.ts';

export interface CloseupPayload {
  src: string;
  caption?: string;
}

export interface InkCallbacks {
  hasFlag: (path: string) => boolean;
  getFlagNumber?: (path: string) => number;
  setFlag: (path: string, value: FlagPrimitive) => void;
  addFlag: (path: string, delta: number) => void;
  hasItem: (id: string, count: number) => boolean;
  addItem: (id: string, count: number) => void;
  removeItem: (id: string, count: number) => void;
  startQuest: (questId: string) => void;
  startObjective: (questId: string, objId: string) => void;
  completeObjective: (questId: string, objId: string) => void;
  completeQuest: (questId: string) => void;
  hasFile?: (id: string) => boolean;
  unlockFile?: (id: string) => void;
  onLine: (speakerId: string, text: string, mood?: string) => void;
  onFlash: (tone: 'white' | 'red' | 'blue' | 'amber') => void;
  onEnding?: (title: string, detail: string) => void;
  onTitleCard: (eyebrow: string, title: string, subtitle: string) => void;
  onCloseup?: (closeup: CloseupPayload | null) => void;
  onShake?: (intensity: 'light' | 'heavy') => void;
  onBeat?: (label?: string) => Promise<void>;
  onChoices: (choices: ChoiceOption[]) => void;
  onReturnToMap: (targetId?: string) => void;
  onOpenSave?: () => void;
  openPuzzle: (req: Omit<PuzzleRequest, 'resolve'>) => Promise<boolean>;
  getPuzzlePreset?: (id: string) => Omit<PuzzleRequest, 'resolve'> | undefined;
  getBundle?: () => GameBundle;
  getInventory?: () => Record<string, number>;
  openInteraction?: <TResult = unknown>(channel: string, payload: unknown) => Promise<TResult>;
  getModuleState?: (moduleId: string) => unknown;
  setModuleState?: (moduleId: string, state: unknown) => void;
  onSystemLog?: (text: string) => void;
}

export interface InkHostOptions {
  modules?: HeadlessModuleHooks[];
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

export function createInkHost(
  storyJson: Record<string, unknown> | string,
  cb: InkCallbacks,
  options?: InkHostOptions,
): InkHost {
  const payload = typeof storyJson === 'string' ? storyJson : JSON.stringify(storyJson);
  const story = new Story(payload);
  story.allowExternalFunctionFallbacks = false;

  const moduleContext: HeadlessModuleContext = {
    hasFlag: (path) => cb.hasFlag(path),
    getFlagNumber: (path) => cb.getFlagNumber?.(path) ?? 0,
    setFlag: (path, val) => cb.setFlag(path, val),
    addFlag: (path, delta) => cb.addFlag(path, delta),
    hasItem: (id, count = 1) => cb.hasItem(id, count),
    addItem: (id, count = 1) => cb.addItem(id, count),
    removeItem: (id, count = 1) => cb.removeItem(id, count),
    openPuzzle: (req) => cb.openPuzzle(req),
    getPuzzlePreset: (id) => cb.getPuzzlePreset?.(id),
    flash: (tone) => cb.onFlash(tone),
    shake: (intensity) => cb.onShake?.(intensity),
    jumpToKnot: (knotName) => {
      story.ChoosePathString(knotName, true);
    },
    getBundle: cb.getBundle,
    hasFile: cb.hasFile,
    getInventory: cb.getInventory,
    openInteraction: cb.openInteraction,
    getModuleState: cb.getModuleState,
    setModuleState: cb.setModuleState,
    appendSystemLog: cb.onSystemLog,
  };

  const tagHandlers = new Map<
    string,
    (value: string, ctx: HeadlessModuleContext) => Promise<void> | void
  >();

  // Pure readers can run during Ink lookahead; all mutators MUST set lookaheadSafe = false
  story.BindExternalFunction('has_flag', (path: string) => cb.hasFlag(String(path)), true);
  story.BindExternalFunction(
    'has_item',
    (id: string, count: number) => cb.hasItem(String(id), Number(count ?? 1)),
    true,
  );
  story.BindExternalFunction(
    'has_file',
    (id: string) => cb.hasFile?.(String(id)) ?? false,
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
      const itemId = String(id);
      const qty = Number(count ?? 1);
      cb.addItem(itemId, qty);
      for (const mod of options?.modules ?? []) {
        mod.onItemAdded?.(itemId, qty, moduleContext);
      }
    },
    false,
  );
  story.BindExternalFunction(
    'remove_item',
    (id: string, count: number) => {
      const itemId = String(id);
      const qty = Number(count ?? 1);
      cb.removeItem(itemId, qty);
      for (const mod of options?.modules ?? []) {
        mod.onItemRemoved?.(itemId, qty, moduleContext);
      }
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
  story.BindExternalFunction(
    'unlock_file',
    (id: string) => {
      cb.unlockFile?.(String(id));
    },
    false,
  );

  // Register standard module hooks (inkTags + externalFunctions with explicit lookaheadSafe)
  for (const mod of options?.modules ?? []) {
    if (mod.inkTags) {
      for (const [tagKey, handler] of Object.entries(mod.inkTags)) {
        tagHandlers.set(tagKey, handler);
      }
    }
    if (mod.externalFunctions) {
      for (const [fnName, fnDef] of Object.entries(mod.externalFunctions)) {
        story.BindExternalFunction(
          fnName,
          (...args: unknown[]) => fnDef.handler(moduleContext, ...args),
          Boolean(fnDef.lookaheadSafe),
        );
      }
    }
  }

  async function drain(): Promise<void> {
    let pendingReturnToMap: string | undefined;
    let shouldReturnToMap = false;
    let shouldOpenSave = false;

    while (story.canContinue) {
      const rawLine = story.Continue() ?? '';
      const tags = story.currentTags ?? [];

      let hasBeat = false;
      let beatLabel: string | undefined;
      for (const t of tags) {
        const { key, value } = parseTag(t);
        if (key === 'beat') {
          hasBeat = true;
          beatLabel = value || undefined;
          break;
        }
      }
      if (hasBeat && cb.onBeat) {
        await cb.onBeat(beatLabel);
      }

      let speaker = 'narrator';
      let mood: string | undefined;
      const pendingModuleTags: Array<{
        handler: (value: string, ctx: HeadlessModuleContext) => Promise<void> | void;
        value: string;
      }> = [];

      for (const t of tags) {
        const { key, value } = parseTag(t);
        if (key === 'beat') {
          continue;
        } else if (key === 'speaker' && value) {
          speaker = value;
        } else if (key === 'mood' && value) {
          mood = value;
        } else if (key === 'flash') {
          const tone = value === 'red' || value === 'blue' || value === 'amber' ? value : 'white';
          cb.onFlash(tone);
        } else if (key === 'shake') {
          const intensity = value === 'heavy' ? 'heavy' : 'light';
          cb.onShake?.(intensity);
        } else if (key === 'ending') {
          const [title, detail = ''] = value.split(';;').map(s => s.trim());
          cb.onEnding?.(title, detail);
        } else if (key === 'titleCard') {
          const [title = '', eyebrow = '', subtitle = ''] = value.split(';;').map((s) => s.trim());
          cb.onTitleCard(eyebrow, title, subtitle);
        } else if (key === 'closeup') {
          const trimmedVal = value.trim();
          if (!trimmedVal || trimmedVal === 'clear') {
            cb.onCloseup?.(null);
          } else {
            const [rawSrc = '', rawCaption = ''] = trimmedVal.split(';;').map((s) => s.trim());
            if (rawSrc) {
              cb.onCloseup?.({
                src: rawSrc,
                ...(rawCaption ? { caption: rawCaption } : {}),
              });
            }
          }
        } else if (key === 'returnToMap') {
          shouldReturnToMap = true;
          pendingReturnToMap = value || undefined;
        } else if (key === 'openSave') {
          shouldOpenSave = true;
        } else {
          const modHandler = tagHandlers.get(key);
          if (modHandler) {
            pendingModuleTags.push({ handler: modHandler, value });
          }
        }
      }

      const trimmed = rawLine.trim();
      if (trimmed && trimmed !== '[PUZZLE]' && trimmed !== '[CMD]' && trimmed !== '[COMBAT]') {
        cb.onLine(speaker, trimmed, mood);
      }

      for (const item of pendingModuleTags) {
        await item.handler(item.value, moduleContext);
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
    } else if (shouldOpenSave) {
      cb.onOpenSave?.();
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
