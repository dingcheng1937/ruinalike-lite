import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { Plugin } from 'vite';
import yaml from 'js-yaml';
import {
  formatZodIssues,
  GameManifestSchema,
  RegionDefSchema,
} from '../../../packages/schema/index.ts';
import { validateSingleGame } from '../../validator/core.ts';
import { analyzePuzzleGraph, renderGraphMermaid } from '../../puzzle-graph/analyze-graph.ts';
import { writeRegionYamlFile } from './yaml-writer.ts';

const MIME_TYPES: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.css': 'text/css; charset=utf-8',
};

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function listAssets(publicDir: string, relBase = ''): string[] {
  const dir = path.join(publicDir, relBase);
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      results.push(...listAssets(publicDir, rel));
    } else {
      results.push(rel);
    }
  }
  return results.sort();
}

function isSafeGameId(id: string): boolean {
  return /^[a-zA-Z0-9_-]+$/.test(id);
}

export function workbenchApiPlugin(repoRoot: string): Plugin {
  const gamesRoot = path.join(repoRoot, 'games');
  const modulesRoot = path.join(repoRoot, 'packages', 'modules');

  return {
    name: 'ruinalike-workbench-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const pathname = url.pathname;
        if (!pathname.startsWith('/api/')) {
          next();
          return;
        }

        try {
          // GET /api/games
          if (req.method === 'GET' && pathname === '/api/games') {
            const dirs = fs
              .readdirSync(gamesRoot, { withFileTypes: true })
              .filter((d) => d.isDirectory());
            const games = dirs.map((d) => {
              const manifestPath = path.join(gamesRoot, d.name, 'game.yaml');
              let title = d.name;
              let subtitle = '';
              if (fs.existsSync(manifestPath)) {
                const parsed = GameManifestSchema.safeParse(
                  yaml.load(fs.readFileSync(manifestPath, 'utf8')),
                );
                if (parsed.success) {
                  title = parsed.data.title;
                  subtitle = parsed.data.subtitle ?? '';
                }
              }
              return { id: d.name, title, subtitle };
            });
            sendJson(res, 200, { games });
            return;
          }

          // Match /api/games/:gameId/...
          const match = pathname.match(/^\/api\/games\/([^/]+)(?:\/(.*))?$/);
          if (!match) {
            sendJson(res, 404, { error: 'API route not found' });
            return;
          }

          const gameId = decodeURIComponent(match[1]);
          const rest = match[2] ?? '';
          if (!isSafeGameId(gameId)) {
            sendJson(res, 400, { error: 'Invalid gameId' });
            return;
          }

          const gameDir = path.join(gamesRoot, gameId);
          if (!fs.existsSync(gameDir)) {
            sendJson(res, 404, { error: `Game not found: ${gameId}` });
            return;
          }

          // GET /api/games/:gameId/events (SSE real-time file watch & validation)
          if (req.method === 'GET' && rest === 'events') {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
            res.setHeader('Connection', 'keep-alive');

            const sendEvent = (payload: unknown) => {
              if (!res.writableEnded) {
                res.write(`data: ${JSON.stringify(payload)}\n\n`);
              }
            };

            let debounceTimer: ReturnType<typeof setTimeout> | undefined;
            let lastChangedFile = '';
            const watcher = fs.watch(gameDir, { recursive: true }, (_eventType, filename) => {
              lastChangedFile = filename ? String(filename).replaceAll('\\', '/') : '';
              if (debounceTimer) clearTimeout(debounceTimer);
              debounceTimer = setTimeout(() => {
                try {
                  const validation = validateSingleGame(gamesRoot, modulesRoot, gameId);
                  const assets = listAssets(path.join(gameDir, 'public'));
                  sendEvent({
                    type: 'validation',
                    changedFile: lastChangedFile,
                    validation,
                    knots: validation.knots,
                    assets,
                  });
                } catch (err) {
                  sendEvent({
                    type: 'error',
                    message: err instanceof Error ? err.message : String(err),
                  });
                }
              }, 200);
            });

            const heartbeat = setInterval(() => {
              if (!res.writableEnded) res.write(': keepalive\n\n');
            }, 20000);

            req.on('close', () => {
              if (debounceTimer) clearTimeout(debounceTimer);
              clearInterval(heartbeat);
              watcher.close();
            });
            return;
          }

          // POST /api/games/:gameId/validate (in-memory draft validation)
          if (req.method === 'POST' && rest === 'validate') {
            const body = await readJsonBody(req);
            const validation = validateSingleGame(gamesRoot, modulesRoot, gameId, {
              regionOverride: body,
            });
            sendJson(res, 200, {
              validation,
              knots: validation.knots,
            });
            return;
          }

          // GET /api/games/:gameId/graph
          if (req.method === 'GET' && rest === 'graph') {
            const graph = analyzePuzzleGraph(gamesRoot, gameId);
            const mermaid = renderGraphMermaid(graph);
            sendJson(res, 200, { graph, mermaid });
            return;
          }

          // GET /api/games/:gameId/assets/*
          if (req.method === 'GET' && rest.startsWith('assets/')) {
            const relAsset = decodeURIComponent(rest.slice('assets/'.length));
            const publicDir = path.resolve(gameDir, 'public');
            const targetFile = path.resolve(publicDir, relAsset);
            if (!targetFile.startsWith(publicDir + path.sep) || !fs.existsSync(targetFile)) {
              res.statusCode = 404;
              res.end('Asset not found');
              return;
            }
            const ext = path.extname(targetFile).toLowerCase();
            res.setHeader('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream');
            res.end(fs.readFileSync(targetFile));
            return;
          }

          // GET /api/games/:gameId
          if (req.method === 'GET' && rest === '') {
            const manifest = yaml.load(fs.readFileSync(path.join(gameDir, 'game.yaml'), 'utf8'));
            const region = yaml.load(fs.readFileSync(path.join(gameDir, 'region.yaml'), 'utf8'));
            const validation = validateSingleGame(gamesRoot, modulesRoot, gameId);
            const assets = listAssets(path.join(gameDir, 'public'));
            sendJson(res, 200, {
              gameId,
              manifest,
              region,
              knots: validation.knots,
              validation,
              assets,
            });
            return;
          }

          // PUT /api/games/:gameId/region
          if (req.method === 'PUT' && rest === 'region') {
            const body = await readJsonBody(req);
            const parsed = RegionDefSchema.safeParse(body);
            if (!parsed.success) {
              sendJson(res, 400, {
                ok: false,
                errors: formatZodIssues('region.yaml', parsed.error),
              });
              return;
            }
            const regionPath = path.join(gameDir, 'region.yaml');
            writeRegionYamlFile(regionPath, parsed.data);
            const validation = validateSingleGame(gamesRoot, modulesRoot, gameId);
            sendJson(res, 200, {
              ok: true,
              validation,
              knots: validation.knots,
            });
            return;
          }

          sendJson(res, 405, { error: 'Method not allowed' });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          sendJson(res, 500, { error: message });
        }
      });
    },
  };
}
