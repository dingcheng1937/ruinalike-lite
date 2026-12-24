import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface AuditedFileEntry {
  path: string;
  bytes: number;
  sha256: string;
}

export interface BundleAuditOptions {
  distDir: string;
  gamesRoot: string;
  gameDirName: string;
  enabledModules: string[];
  maxBundleBytes?: number;
  maxCombatArtBytes?: number;
}

export interface BundleAuditResult {
  ok: boolean;
  violations: string[];
  files: AuditedFileEntry[];
  totalBytes: number;
}

const DEV_FORBIDDEN_MARKERS = [
  '__ruinalikeLite',
  'dev-debug-drawer',
  'DEV DEBUGGER',
  'RUINALIKE WORKBENCH',
  'tools/workbench',
];

const MODULE_MARKERS: Record<string, string[]> = {
  'puzzle-lock': ['puzzle-lock-modal', 'MECHANICAL LOCK'],
  'item-combine': ['field-inventory-drawer', 'EVIDENCE CASE'],
  'status-resource': ['status-resource-hud', 'BIOMETRIC STATUS'],
  'grid-case': ['grid-case-modal', 'TACTICAL ATTACHE CASE'],
  'corridor-fps': ['fpsCombat', 'fps-intel', 'corridor-fps', 'corridorFps', 'enable_part_break'],
  'depth-combat': ['track-report', 'depth-combat-hud-slot', 'hud-shell'],
};

const DEFAULT_MAX_BUNDLE_BYTES = 5 * 1024 * 1024;
const DEFAULT_MAX_COMBAT_ART_BYTES = 3 * 1024 * 1024;

function listRelFiles(dir: string, relBase = ''): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listRelFiles(full, rel));
    } else {
      out.push(rel);
    }
  }
  return out.sort();
}

export function auditReleaseBundle(options: BundleAuditOptions): BundleAuditResult {
  const violations: string[] = [];
  const files: AuditedFileEntry[] = [];
  let totalBytes = 0;

  if (!fs.existsSync(options.distDir)) {
    return {
      ok: false,
      violations: [`构建输出目录不存在: ${options.distDir}`],
      files: [],
      totalBytes: 0,
    };
  }

  const distFiles = listRelFiles(options.distDir);
  const distFileSet = new Set(distFiles);

  if (!distFileSet.has('index.html')) {
    violations.push('缺少构建入口 index.html');
  } else {
    const html = fs.readFileSync(path.join(options.distDir, 'index.html'), 'utf8');
    const refRe = /(?:src|href)="([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = refRe.exec(html)) !== null) {
      const ref = m[1];
      if (/^(https?:|data:|#|\/\/)/.test(ref)) continue;
      const normalized = ref.replace(/^\.\//, '').replace(/^\//, '');
      if (!distFileSet.has(normalized)) {
        violations.push(`index.html 引用了不存在的产物文件: ${ref}`);
      }
    }
  }

  // Compute checksums + scan JS/CSS/HTML for forbidden dev & disabled-module markers
  const enabledSet = new Set(options.enabledModules);
  for (const rel of distFiles) {
    const full = path.join(options.distDir, rel);
    const buf = fs.readFileSync(full);
    totalBytes += buf.length;
    files.push({
      path: rel,
      bytes: buf.length,
      sha256: createHash('sha256').update(buf).digest('hex'),
    });

    if (/\.(js|css|html)$/i.test(rel)) {
      const text = buf.toString('utf8');
      for (const marker of DEV_FORBIDDEN_MARKERS) {
        if (text.includes(marker)) {
          violations.push(`产物 ${rel} 检测到开发工具残留标识: "${marker}"`);
        }
      }
      for (const [modId, markers] of Object.entries(MODULE_MARKERS)) {
        if (enabledSet.has(modId)) continue;
        for (const marker of markers) {
          if (text.includes(marker)) {
            violations.push(`产物 ${rel} 检测到未启用模块 "${modId}" 残留代码: "${marker}"`);
          }
        }
      }
    }
  }

  // Check cross-game public asset leakage
  const ownPublic = new Set(
    listRelFiles(path.join(options.gamesRoot, options.gameDirName, 'public')),
  );
  for (const entry of fs.readdirSync(options.gamesRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === options.gameDirName) continue;
    const otherPublic = listRelFiles(path.join(options.gamesRoot, entry.name, 'public'));
    for (const relAsset of otherPublic) {
      if (ownPublic.has(relAsset)) continue;
      if (distFileSet.has(relAsset)) {
        violations.push(
          `检测到跨游戏素材泄漏: 产物中包含属于 "${entry.name}" 的资源 "${relAsset}"`,
        );
      }
    }
  }

  const maxBundleBytes = options.maxBundleBytes ?? DEFAULT_MAX_BUNDLE_BYTES;
  if (totalBytes > maxBundleBytes) {
    violations.push(`发布包体积 ${totalBytes} 字节超过预算 ${maxBundleBytes} 字节`);
  }
  if (enabledSet.has('depth-combat')) {
    const combatArtBytes = files
      .filter((entry) => /assets\/.*\.(png|jpe?g|webp)$/i.test(entry.path))
      .reduce((sum, entry) => sum + entry.bytes, 0);
    const maxCombatArtBytes = options.maxCombatArtBytes ?? DEFAULT_MAX_COMBAT_ART_BYTES;
    if (combatArtBytes > maxCombatArtBytes) {
      violations.push(`战斗精灵资源 ${combatArtBytes} 字节超过预算 ${maxCombatArtBytes} 字节`);
    }
  }

  return {
    ok: violations.length === 0,
    violations,
    files,
    totalBytes,
  };
}
