/**
 * Pure TypeScript, zero-DOM ocular physics and behavior model for the Alpine
 * Cloud-Eye footer: critically-damped gaze pursuit, micro-saccades, idle
 * scanning, asymmetric blinks, autonomic pupil dilation, and intermittent
 * multi-pulse glitch bursts.
 */

const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

function stepCriticalSpring(
  pos: number,
  vel: number,
  target: number,
  omega: number,
  dt: number
): [number, number] {
  const x0 = pos - target;
  const expTerm = Math.exp(-omega * dt);
  const coeff = vel + omega * x0;
  return [
    target + (x0 + coeff * dt) * expTerm,
    (vel - coeff * omega * dt) * expTerm,
  ];
}

function createPrng(seed?: number): () => number {
  if (typeof seed !== "number" || !Number.isFinite(seed)) {
    return () => Math.random();
  }
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface GlitchPulse {
  start: number;
  peakTime: number;
  end: number;
  amp: number;
}

export interface EyeKinematicsState {
  time: number;
  gazeX: number;
  gazeY: number;
  blink: number;
  pupil: number;
  glitch: number;
  glitchSeed: number;
}

export class AlpineEyeKinematics {
  readonly maxYaw = 0.55;
  readonly maxPitch = 0.38;
  private readonly rand: () => number;

  private time = 0;
  private pointerX = 0;
  private pointerY = 0;
  private pointerActive = false;
  private idleElapsed = 2.5;
  private readonly idleDelay = 2.5;

  private gazeX = 0;
  private gazeY = 0;
  private velX = 0;
  private velY = 0;
  private targetX = 0;
  private targetY = 0;

  private microX = 0;
  private microY = 0;
  private microVelX = 0;
  private microVelY = 0;
  private microTargetX = 0;
  private microTargetY = 0;
  private microTimer: number;

  private isWandering = false;
  private wanderX = 0;
  private wanderY = 0;
  private wanderDwell: number;
  private wanderDoublePending = false;
  private wanderReturnX = 0;
  private wanderReturnY = 0;

  private blink = 0;
  private blinkPhase: "idle" | "closing" | "closed" | "opening" = "idle";
  private blinkElapsed = 0;
  private blinkStart = 0;
  private blinkCloseDur = 0.07;
  private blinkHoldDur = 0.032;
  private blinkOpenDur = 0.165;
  private blinkTimer: number;
  private doubleBlinkQueued = false;

  private pupil = 1.0;
  private pupilVel = 0;
  private readonly hippusA: number;
  private readonly hippusB: number;

  private glitch = 0;
  private glitchSeed: number;
  private glitchElapsed = 0;
  private glitchDuration = 0;
  private glitchPulses: GlitchPulse[] = [];
  private glitchSeedTimer = 0;
  private nextAutoGlitch: number;

  constructor(seed?: number) {
    this.rand = createPrng(seed);
    this.microTimer = this.range(0.4, 1.4);
    this.wanderDwell = this.range(0.6, 1.4);
    this.blinkTimer = this.range(2.8, 5.8);
    this.hippusA = this.range(0, Math.PI * 2);
    this.hippusB = this.range(0, Math.PI * 2);
    this.glitchSeed = this.range(1, 997);
    this.nextAutoGlitch = this.range(7.5, 14.5);
  }

  private range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.rand();
  }

  setPointer(nx: number, ny: number, active = true): void {
    if (Number.isFinite(nx)) this.pointerX = clamp(nx, -1, 1);
    if (Number.isFinite(ny)) this.pointerY = clamp(ny, -1, 1);
    if (active) {
      this.pointerActive = true;
      this.idleElapsed = 0;
      this.isWandering = false;
      this.wanderDoublePending = false;
    } else {
      this.pointerActive = false;
    }
  }

  triggerBlink(force = false): void {
    if (!force && this.blinkPhase !== "idle") return;
    this.startBlink(false);
    this.blinkTimer = this.range(3.2, 7.5);
  }

  triggerGlitch(strength = 1.0): void {
    const peak = clamp(Number.isFinite(strength) ? strength : 1.0, 0.1, 1.5);
    const totalDur = clamp(0.2 + peak * 0.22 + this.range(-0.02, 0.05), 0.18, 0.48);
    const pulses: GlitchPulse[] = [
      {
        start: 0,
        peakTime: 0.022,
        end: totalDur * this.range(0.32, 0.45),
        amp: peak,
      },
    ];
    const s2 = totalDur * this.range(0.42, 0.56);
    const e2 = Math.min(totalDur * this.range(0.74, 0.88), totalDur);
    if (e2 > s2 + 0.025) {
      pulses.push({
        start: s2,
        peakTime: s2 + (e2 - s2) * 0.22,
        end: e2,
        amp: peak * this.range(0.45, 0.78),
      });
    }
    if (peak > 0.55 && this.rand() < 0.65) {
      const s3 = Math.max(e2 + 0.01, totalDur * 0.82);
      if (totalDur > s3 + 0.02) {
        pulses.push({
          start: s3,
          peakTime: s3 + (totalDur - s3) * 0.25,
          end: totalDur,
          amp: peak * this.range(0.22, 0.46),
        });
      }
    }
    this.glitchElapsed = 0;
    this.glitchDuration = totalDur;
    this.glitchPulses = pulses;
    this.glitchSeedTimer = 0;
    this.glitchSeed = ((this.glitchSeed + this.range(37.1, 211.7)) % 997) + 1;
    this.nextAutoGlitch = this.range(8.0, 15.5);
  }

  private startBlink(second: boolean): void {
    this.blinkPhase = "closing";
    this.blinkElapsed = 0;
    this.blinkStart = this.blink;
    const scale = second ? 0.84 : 1.0;
    this.blinkCloseDur = this.range(0.064, 0.078) * scale;
    this.blinkHoldDur = this.range(0.028, 0.042) * scale;
    this.blinkOpenDur = this.range(0.15, 0.185) * scale;
    this.doubleBlinkQueued = !second && this.rand() < 0.12;
  }

  private pickWanderTarget(): void {
    if (this.wanderDoublePending) {
      this.wanderDoublePending = false;
      this.wanderX = clamp(this.wanderReturnX + this.range(-0.16, 0.16), -this.maxYaw * 0.9, this.maxYaw * 0.9);
      this.wanderY = clamp(this.wanderReturnY + this.range(-0.1, 0.1), -this.maxPitch * 0.82, this.maxPitch * 0.82);
      this.wanderDwell = this.range(0.24, 0.52);
      return;
    }
    let nextX: number;
    let nextY: number;
    if (this.rand() < 0.16) {
      nextX = this.range(-0.07, 0.07);
      nextY = this.range(-0.05, 0.06);
      this.wanderDwell = this.range(1.1, 2.2);
    } else {
      const angle = this.range(0, Math.PI * 2);
      const radius = this.range(0.38, 0.88);
      nextX = Math.cos(angle) * this.maxYaw * radius;
      nextY = Math.sin(angle) * this.maxPitch * radius * 0.88;
      if (Math.hypot(nextX - this.wanderX, nextY - this.wanderY) < 0.16) nextX = -nextX;
      this.wanderDwell = this.range(0.85, 2.5);
      if (this.rand() < 0.28) {
        this.wanderDoublePending = true;
        this.wanderReturnX = nextX;
        this.wanderReturnY = nextY;
        this.wanderDwell = this.range(0.45, 0.9);
      }
    }
    this.wanderX = clamp(nextX, -this.maxYaw * 0.92, this.maxYaw * 0.92);
    this.wanderY = clamp(nextY, -this.maxPitch * 0.85, this.maxPitch * 0.85);
  }

  step(dtSeconds: number): EyeKinematicsState {
    const dt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, 0.08);
    this.time += dt;
    if (dt > 0) {
      this.stepGaze(dt);
      this.stepBlink(dt);
      this.stepGlitch(dt);
      this.stepPupil(dt);
    }
    return {
      time: this.time,
      gazeX: clamp(this.gazeX + this.microX, -this.maxYaw * 1.04, this.maxYaw * 1.04),
      gazeY: clamp(this.gazeY + this.microY, -this.maxPitch * 1.04, this.maxPitch * 1.04),
      blink: this.blink,
      pupil: this.pupil,
      glitch: this.glitch,
      glitchSeed: this.glitchSeed,
    };
  }

  private stepGaze(dt: number): void {
    this.idleElapsed += dt;
    const shouldWander = !this.pointerActive || this.idleElapsed >= this.idleDelay;
    if (shouldWander) {
      if (!this.isWandering) {
        this.isWandering = true;
        this.wanderX = this.gazeX;
        this.wanderY = this.gazeY;
        this.wanderDwell = this.range(0.35, 0.85);
        this.wanderDoublePending = false;
      }
      this.wanderDwell -= dt;
      if (this.wanderDwell <= 0) this.pickWanderTarget();
      this.targetX = this.wanderX;
      this.targetY = this.wanderY;
    } else {
      this.isWandering = false;
      const norm = Math.tanh(1.15);
      this.targetX = clamp((Math.tanh(this.pointerX * 1.15) / norm) * this.maxYaw, -this.maxYaw, this.maxYaw);
      this.targetY = clamp((Math.tanh(this.pointerY * 1.15) / norm) * this.maxPitch, -this.maxPitch, this.maxPitch);
    }

    const dist = Math.hypot(this.targetX - this.gazeX, this.targetY - this.gazeY);
    const omega = (this.isWandering ? 10.5 : 13.5) + clamp(dist / 0.35, 0, 1) * 9.5;
    [this.gazeX, this.velX] = stepCriticalSpring(this.gazeX, this.velX, this.targetX, omega, dt);
    [this.gazeY, this.velY] = stepCriticalSpring(this.gazeY, this.velY, this.targetY, omega, dt);

    this.microTimer -= dt;
    if (this.microTimer <= 0) {
      this.microTimer = this.range(0.4, 1.8);
      if (this.blink < 0.6) {
        const mag = this.range(0.007, 0.024);
        const angle = this.rand() * Math.PI * 2;
        this.microTargetX = clamp(this.microTargetX * 0.25 + Math.cos(angle) * mag, -0.028, 0.028);
        this.microTargetY = clamp(this.microTargetY * 0.25 + Math.sin(angle) * mag * 0.72, -0.02, 0.02);
      }
    }
    [this.microX, this.microVelX] = stepCriticalSpring(this.microX, this.microVelX, this.microTargetX, 42, dt);
    [this.microY, this.microVelY] = stepCriticalSpring(this.microY, this.microVelY, this.microTargetY, 42, dt);
  }

  private stepBlink(dt: number): void {
    if (this.blinkPhase === "idle") {
      this.blink = 0;
      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0) {
        this.startBlink(false);
        this.blinkTimer = this.range(3.2, 7.5);
      }
      return;
    }
    this.blinkElapsed += dt;
    if (this.blinkPhase === "closing") {
      const t = clamp(this.blinkElapsed / this.blinkCloseDur, 0, 1);
      this.blink = this.blinkStart + (1 - this.blinkStart) * (t * t * (0.4 + 0.6 * t));
      if (t >= 1) {
        this.blink = 1;
        this.blinkPhase = "closed";
        this.blinkElapsed = 0;
      }
    } else if (this.blinkPhase === "closed") {
      this.blink = 1;
      if (this.blinkElapsed >= this.blinkHoldDur) {
        this.blinkPhase = "opening";
        this.blinkElapsed = 0;
      }
    } else {
      const t = clamp(this.blinkElapsed / this.blinkOpenDur, 0, 1);
      const inv = 1 - t;
      this.blink = inv * inv * inv;
      if (this.doubleBlinkQueued && t >= 0.86) {
        this.doubleBlinkQueued = false;
        this.startBlink(true);
        return;
      }
      if (t >= 1) {
        this.blink = 0;
        this.blinkPhase = "idle";
        this.blinkElapsed = 0;
      }
    }
  }

  private stepGlitch(dt: number): void {
    if (this.glitchDuration <= 0) {
      this.glitch = 0;
      this.nextAutoGlitch -= dt;
      if (this.nextAutoGlitch <= 0) this.triggerGlitch(this.range(0.32, 0.64));
      return;
    }
    this.glitchElapsed += dt;
    if (this.glitchElapsed >= this.glitchDuration) {
      this.glitchDuration = 0;
      this.glitchPulses = [];
      this.glitch = 0;
      return;
    }
    let val = 0;
    const t = this.glitchElapsed;
    for (let i = 0; i < this.glitchPulses.length; i++) {
      const p = this.glitchPulses[i];
      if (t < p.start || t > p.end) continue;
      const env =
        t <= p.peakTime
          ? Math.pow((t - p.start) / Math.max(p.peakTime - p.start, 0.001), 2)
          : Math.exp(-((t - p.peakTime) / Math.max(p.end - p.peakTime, 0.001)) * 3.8) *
            (1 - (t - p.peakTime) / Math.max(p.end - p.peakTime, 0.001));
      const c = p.amp * env;
      if (c > val) val = c;
    }
    this.glitch = clamp(val, 0, 1.5);
    this.glitchSeedTimer -= dt;
    if (this.glitchSeedTimer <= 0 && this.glitch > 0.02) {
      this.glitchSeedTimer = this.range(0.032, 0.068);
      this.glitchSeed = ((this.glitchSeed + this.range(37.1, 211.7)) % 997) + 1;
    }
  }

  private stepPupil(dt: number): void {
    const nx = this.isWandering ? this.gazeX / this.maxYaw : this.pointerX;
    const ny = this.isWandering ? this.gazeY / this.maxPitch : this.pointerY;
    const prox = clamp(1 - Math.hypot(nx, ny) / 0.65, 0, 1);
    const speed = Math.hypot(this.velX, this.velY);
    const hippus =
      0.015 * Math.sin(this.time * 1.13 + this.hippusA) +
      0.01 * Math.sin(this.time * 2.37 + this.hippusB);
    const target = clamp(
      1 - 0.22 * prox * prox + clamp(speed * 0.07, 0, 0.18) + clamp(this.glitch * 0.22, 0, 0.22) + hippus,
      0.72,
      1.28
    );
    [this.pupil, this.pupilVel] = stepCriticalSpring(this.pupil, this.pupilVel, target, 6.5, dt);
    this.pupil = clamp(this.pupil, 0.72, 1.28);
  }
}
