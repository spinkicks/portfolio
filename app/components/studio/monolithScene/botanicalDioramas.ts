import * as THREE from "three";
import { buildChamber3EagleScout } from "./dioramas/eagleScout";
import { buildChamber2LaurelMonument } from "./dioramas/laurelCrown";
import { buildChamber1Lighthouse } from "./dioramas/lighthouse";
import {
  createSharedResources,
  createTriCardGeometry,
  type DioramasHandle,
} from "./dioramas/shared";
import { buildChamber0UTAustin } from "./dioramas/utTower";

export type { DioramasHandle };

// ============================================================================
// Public Entry Point
// ============================================================================

/**
 * Populates the 4 alcoveRoots with museum-grade high-detail procedural botanical & architectural dioramas:
 * - 0: UT Austin Tower (real semicircular arches, recessed windows/mullions, dentil cornices, 48-seg gilded clock) & Live-Oak Terrarium
 * - 1: Sunlit Coastal Limestone & Brushed-Brass Lighthouse with Fresnel Beacon, Live-Oak Hillock & Pocket Compass
 * - 2: Sculpted 24k Gold Laurel Crown Monument (94 3D veined leaves, bow & berries) atop a 16-Flute Carrara Marble Pedestal
 * - 3: Real 1:1 3D BSA Logo Emblem atop a Jagged Alpine Granite Crag & 18-Tree Conifer Pine Forest
 */
export function populateBotanicalDioramas(alcoveRoots: THREE.Group[]): DioramasHandle {
  const res = createSharedResources();
  const disposables: THREE.BufferGeometry[] = [];
  const extraDisposers: (() => void)[] = [];

  const triCardGeo = createTriCardGeometry();
  disposables.push(triCardGeo);

  const c0 = alcoveRoots[0]
    ? buildChamber0UTAustin(alcoveRoots[0], res, triCardGeo, disposables)
    : null;
  const c1 = alcoveRoots[1]
    ? buildChamber1Lighthouse(alcoveRoots[1], res, triCardGeo, disposables)
    : null;
  const c2 = alcoveRoots[2]
    ? buildChamber2LaurelMonument(alcoveRoots[2], res, triCardGeo, disposables)
    : null;
  const c3 = alcoveRoots[3]
    ? buildChamber3EagleScout(alcoveRoots[3], res, triCardGeo, disposables, extraDisposers)
    : null;

  const update = (tSec: number, _dt: number) => {
    void _dt;

    if (c0) {
      c0.oakSwayGroup.rotation.z = Math.sin(tSec * 1.1) * 0.007;
      c0.oakSwayGroup.rotation.x = Math.cos(tSec * 0.8) * 0.0038;
    }

    if (c1) {
      c1.coastalSwayGroup.rotation.z = Math.sin(tSec * 1.05 + 0.8) * 0.0068;
      c1.coastalSwayGroup.rotation.x = Math.cos(tSec * 0.78 + 0.4) * 0.0035;
      c1.beaconRotor.rotation.y = tSec * 0.82;
      const beaconPulse = 0.5 + 0.5 * Math.sin(tSec * 2.1);
      res.beaconCore.emissiveIntensity = 1.65 + beaconPulse * 0.55;
      res.beaconHalo.opacity = 0.19 + beaconPulse * 0.11;
    }

    if (c2) {
      c2.laurelSwayGroup.rotation.z = Math.sin(tSec * 0.98 + 1.4) * 0.0065;
      c2.laurelSwayGroup.rotation.x = Math.cos(tSec * 0.76 + 0.9) * 0.0034;
      // Subtle majestic museum sun-glint breathing across the 24k gold laurel leaves
      c2.wreathGroup.rotation.y = Math.sin(tSec * 0.55) * 0.018;
      res.chiseledGold.emissiveIntensity = 0.065 + 0.045 * (0.5 + 0.5 * Math.sin(tSec * 1.4));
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
    for (const mat of res.materials) {
      mat.dispose();
    }
    for (const tex of res.textures) {
      tex.dispose();
    }
  };

  return { update, dispose };
}
