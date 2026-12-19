import { z } from 'zod';
import { DepthHitboxRectSchema } from './combat.ts';

export const CombatFramePoseSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);

export const CombatAlphaMaskSchema = z.object({
  width: z.number().int().positive().max(64),
  height: z.number().int().positive().max(64),
  bits: z.string().regex(/^[01]+$/),
});

export const CombatFrameCollisionSchema = z.object({
  id: z.string().min(1),
  archetypeId: z.string().min(1),
  pose: CombatFramePoseSchema,
  frameIndex: z.number().int().nonnegative(),
  width: z.number().positive(),
  height: z.number().positive(),
  footAnchor: z.object({ x: z.number(), y: z.number() }),
  parts: z.object({
    HEAD: DepthHitboxRectSchema,
    TORSO: DepthHitboxRectSchema,
    WEAPON_ARM: DepthHitboxRectSchema,
    LEGS: DepthHitboxRectSchema,
  }),
  alphaMask: CombatAlphaMaskSchema,
});

export const CombatWallSegmentSchema = z.object({
  id: z.string().min(1),
  x1: z.number(),
  y1: z.number(),
  x2: z.number(),
  y2: z.number(),
  depth: z.number().nonnegative(),
});

export const CombatCollisionCatalogSchema = z.object({
  schemaVersion: z.literal(1),
  frames: z.array(CombatFrameCollisionSchema).min(1),
  walls: z.array(CombatWallSegmentSchema).default([]),
});

export type CombatFramePose = z.infer<typeof CombatFramePoseSchema>;
export type CombatAlphaMask = z.infer<typeof CombatAlphaMaskSchema>;
export type CombatFrameCollision = z.infer<typeof CombatFrameCollisionSchema>;
export type CombatWallSegment = z.infer<typeof CombatWallSegmentSchema>;
export type CombatCollisionCatalog = z.infer<typeof CombatCollisionCatalogSchema>;
