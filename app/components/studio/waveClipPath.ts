/**
 * Builds the wave's `clip-path: polygon(...)` string with one allocation per call
 * (the result), instead of two strings per vertex plus a join.
 *
 * Produces the same text as (a value that rounds to zero from below reads "0.00", not "-0.00")
 *
 *   `polygon(${xs.map((u, i) => `${(u * 100).toFixed(2)}% ${clamp(y[i] * 100, -2, 102).toFixed(2)}%`)
 *     .concat(["100% 102%", "0% 102%"]).join(",")})`
 *
 * Pure: no DOM, safe in Node.
 */

const CHAR_COMMA = 44;
const CHAR_DOT = 46;
const CHAR_MINUS = 45;
const CHAR_PERCENT = 37;
const CHAR_ZERO = 48;

function codesOf(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) out.push(text.charCodeAt(i));
  return out;
}

export type WaveClipBuilder = {
  /** `normY` is the crest row per vertex in viewport heights (0 = top); length = segments + 1. */
  build: (normY: ArrayLike<number>) => string;
};

export function createWaveClipBuilder(segments: number): WaveClipBuilder {
  const PREFIX = codesOf("polygon(");
  const TAIL = codesOf(",100% 102%,0% 102%)");

  // "<x.xx>% " for each vertex, laid out back to back.
  const prefixCodes: number[][] = [];
  let maxLen = PREFIX.length + TAIL.length;
  for (let i = 0; i <= segments; i++) {
    const codes = codesOf(`${((i / segments) * 100).toFixed(2)}% `);
    prefixCodes.push(codes);
    // prefix + "-2.00%" or "102.00%" (7 chars) + comma
    maxLen += codes.length + 10;
  }
  const buf = new Uint16Array(maxLen);

  return {
    build(normY) {
      let n = 0;
      for (let k = 0; k < PREFIX.length; k++) buf[n++] = PREFIX[k];
      for (let i = 0; i <= segments; i++) {
        if (i > 0) buf[n++] = CHAR_COMMA;
        const pre = prefixCodes[i];
        for (let k = 0; k < pre.length; k++) buf[n++] = pre[k];

        let pct = normY[i] * 100;
        pct = pct < -2 ? -2 : pct > 102 ? 102 : pct;
        const scaled = pct * 100;
        const frac01 = scaled - Math.floor(scaled);
        if (frac01 > 0.4999 && frac01 < 0.5001) {
          // Within float error of a rounding tie: let toFixed decide so the text is exact.
          const text = pct.toFixed(2);
          for (let k = 0; k < text.length; k++) buf[n++] = text.charCodeAt(k);
          buf[n++] = CHAR_PERCENT;
          continue;
        }
        let hundredths = Math.round(scaled);
        if (hundredths < 0) {
          buf[n++] = CHAR_MINUS;
          hundredths = -hundredths;
        }
        const whole = (hundredths / 100) | 0;
        const frac = hundredths - whole * 100;
        if (whole >= 100) buf[n++] = CHAR_ZERO + ((whole / 100) | 0);
        if (whole >= 10) buf[n++] = CHAR_ZERO + (((whole / 10) | 0) % 10);
        buf[n++] = CHAR_ZERO + (whole % 10);
        buf[n++] = CHAR_DOT;
        buf[n++] = CHAR_ZERO + ((frac / 10) | 0);
        buf[n++] = CHAR_ZERO + (frac % 10);
        buf[n++] = CHAR_PERCENT;
      }
      for (let k = 0; k < TAIL.length; k++) buf[n++] = TAIL[k];
      return String.fromCharCode.apply(
        null,
        buf.subarray(0, n) as unknown as number[]
      );
    },
  };
}

