import type { z } from 'zod';

export * from './combat.ts';
export * from './combat-lab.ts';
export * from './combat-frame.ts';
export * from './conditions.ts';
export * from './files.ts';
export * from './game.ts';
export * from './grid-case.ts';
export * from './save.ts';
export * from './walkthrough.ts';

export function formatZodIssues(prefix: string, error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const fieldPath = issue.path.length > 0 ? `.${issue.path.join('.')}` : '';
    return `${prefix}${fieldPath}: ${issue.message}`;
  });
}
