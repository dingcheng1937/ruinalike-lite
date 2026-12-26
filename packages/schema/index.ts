import type { z } from 'zod';

export * from './combat.ts';
export * from './corridor-fps.ts';
export * from './grid-case.ts';

export function formatZodIssues(prefix: string, error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const fieldPath = issue.path.length > 0 ? `.${issue.path.join('.')}` : '';
    return `${prefix}${fieldPath}: ${issue.message}`;
  });
}
