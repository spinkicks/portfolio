import * as THREE from "three";
import { buildChamber3EagleScout } from "./dioramas/eagleScout";
import { buildChamber2LaurelMonument } from "./dioramas/laurelCrown";
import { buildChamber1Lighthouse } from "./dioramas/lighthouse";
import {
  createCoreResources,
  createTriCardGeometry,
  extendSharedResources,
  type CoreSharedResources,
  type DioramasHandle,
  type SharedResources,
} from "./dioramas/shared";
import { buildChamber0UTAustin } from "./dioramas/utTower";

export type { DioramasHandle };

export type StagedDioramasHandle = DioramasHandle & {
  /** Lazily constructs chamber 1, 2, or 3 on demand (idempotent) and returns its root group */
  buildChamber: (index: 1 | 2 | 3) => THREE.Group | null;
};

// ============================================================================
// Public Entry Point
// ============================================================================

/**
 * Staged two-phase diorama builder:
 * - Phase 1 (immediate): constructs Chamber 0 (UT Austin Tower) with lightweight core resources
 *   so the 3D crystal box renders its first frame in < 350ms on cold boot / early scroll.
 * - Phase 2 (background frames): lazily constructs Chambers 1, 2, 3 via buildChamber(1 | 2 | 3).
 */
export function populateBotanicalDioramasStaged(
  alcoveRoots: THREE.Group[],
): StagedDioramasHandle {
  const coreRes: CoreSharedResources = createCoreResources();
  let extRes: SharedResources | null = null;
  const disposables: THREE.BufferGeometry[] = [];
  const extraDisposers: (() => void)[] = [];

  const triCardGeo = createTriCardGeometry();
  disposables.push(triCardGeo);

  const c0 = alcoveRoots[0]
    ? buildChamber0UTAustin(alcoveRoots[0], coreRes, triCardGeo, disposables)
    : null;

  let c1: ReturnType<typeof buildChamber1Lighthouse> | null = null;
  let c2: ReturnType<typeof buildChamber2LaurelMonument> | null = null;
  let c3: ReturnType<typeof buildChamber3EagleScout> | null = null;

  const ensureExtendedResources = (): SharedResources => {
    if (!extRes) {
      extRes = extendSharedResources(coreRes);
    }
    return extRes;
  };

  const buildChamber = (index: 1 | 2 | 3): THREE.Group | null => {
    const root = alcoveRoots[index];
    if (!root) return null;
    const res = ensureExtendedResources();
    if (index === 1) {
      if (!c1) c1 = buildChamber1Lighthouse(root, res, triCardGeo, disposables);
      return root;
    }
    if (index === 2) {
      if (!c2) c2 = buildChamber2LaurelMonument(root, res, triCardGeo, disposables);
      return root;
    }
    if (!c3) {
      c3 = buildChamber3EagleScout(root, res, triCardGeo, disposables, extraDisposers);
    }
    return root;
  };

  const update = (tSec: number, _dt: number) => {
    void _dt;

    if (c0) {
      c0.oakSwayGroup.rotation.z = Math.sin(tSec * 1.1) * 0.007;
      c0.oakSwayGroup.rotation.x = Math.cos(tSec * 0.8) * 0.0038;
    }

    if (c1 && extRes) {
      c1.coastalSwayGroup.rotation.z = Math.sin(tSec * 1.05 + 0.8) * 0.0068;
      c1.coastalSwayGroup.rotation.x = Math.cos(tSec * 0.78 + 0.4) * 0.0035;
      c1.beaconRotor.rotation.y = tSec * 0.82;
      const beaconPulse = 0.5 + 0.5 * Math.sin(tSec * 2.1);
      extRes.beaconCore.emissiveIntensity = 1.65 + beaconPulse * 0.55;
      extRes.beaconHalo.opacity = 0.19 + beaconPulse * 0.11;
    }

    if (c2 && extRes) {
      c2.laurelSwayGroup.rotation.z = Math.sin(tSec * 0.98 + 1.4) * 0.0065;
      c2.laurelSwayGroup.rotation.x = Math.cos(tSec * 0.76 + 0.9) * 0.0034;
      // Subtle majestic museum sun-glint breathing across the 24k gold laurel leaves
      c2.wreathGroup.rotation.y = Math.sin(tSec * 0.55) * 0.018;
      extRes.chiseledGold.emissiveIntensity = 0.065 + 0.045 * (0.5 + 0.5 * Math.sin(tSec * 1.4));
    }

    if (c3) {
      c3.pineSwayGroup.rotation.z = Math.sin(tSec * 1.3 + 2.2) * 0.006;
      // Subtle dignified museum gleam motion on the 3D BSA emblem
      c3.emblemGroup.position.y = c3.emblemBaseY + Math.sin(tSec * 1.1) * 0.005;
      c3.emblemGroup.rotation.y = Math.sin(tSec * 0.65) * 0.07;
    }
  };

  const dispose = () => {
    for (const fn of extraDisposers) {
      fn();
    }
    for (const geo of disposables) {
      geo.dispose();
    }
    const activeRes = extRes ?? coreRes;
    for (const mat of activeRes.materials) {
      mat.dispose();
    }
    for (const tex of activeRes.textures) {
      tex.dispose();
    }
  };

  return { buildChamber, update, dispose };
}

/**
 * Eager compatibility helper that constructs all 4 alcoveRoots upfront.
 */
export function populateBotanicalDioramas(alcoveRoots: THREE.Group[]): DioramasHandle {
  const staged = populateBotanicalDioramasStaged(alcoveRoots);
  staged.buildChamber(1);
  staged.buildChamber(2);
  staged.buildChamber(3);
  return staged;
}
