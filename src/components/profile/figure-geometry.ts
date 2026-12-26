// The figure's shape (specs/profile REQ-18), pure: no canvas and no React, so the unit tests can read it.
// The body is a stack of horizontal ellipses in fractions of the person's height. The chest, waist, arm and thigh ones
// have the real circumference, so the figure is the data; the rest are fixed proportions around them.
import { LIMITS, MEASURES, parseNumber, type Draft, type Measure, type ProfileData } from "@/lib/profile";

export type Body = Record<Measure | "height_cm", number>;

export type Slice = {
  /** Height of the slice, 0 at the feet and 1 at the top of the head. */
  t: number;
  halfWidth: number;
  halfDepth: number;
  /** Sideways and forward offset from the middle of the body. */
  x: number;
  z: number;
  /** Set on the slices where a measurement is taken. */
  band?: Measure;
};

/** What to draw and what each label says: a value being typed counts as soon as it is possible. */
export function bodyOf(draft: Draft, saved: ProfileData): { drawn: Body; measured: Record<Measure, number | null> } {
  const typed = (key: Measure | "height_cm") => {
    const value = parseNumber(draft[key]);
    return value !== null && value >= LIMITS[key].min && value <= LIMITS[key].max ? value : null;
  };
  const measured = Object.fromEntries(MEASURES.map((key) => [key, typed(key) ?? saved.records[key][0]?.value ?? null])) as Record<Measure, number | null>;
  const drawn = Object.fromEntries(MEASURES.map((key) => [key, measured[key] ?? LIMITS[key].start])) as Record<Measure, number>;
  return { drawn: { height_cm: typed("height_cm") ?? saved.height_cm ?? LIMITS.height_cm.start, ...drawn }, measured };
}

/** Half width of an ellipse of this circumference whose depth is `ratio` times its width. */
const halfWidthOf = (around: number, ratio: number) => around / (2 * Math.PI * Math.sqrt((1 + ratio * ratio) / 2));

const BAND_AT: Record<Measure, number> = { chest_cm: 0.725, waist_cm: 0.615, arm_cm: 0.715, thigh_cm: 0.425 };
const GAP = 0.0105;

/** A row of a part: height, half width, half depth, forward offset and sideways offset. */
type Key = [t: number, halfWidth: number, halfDepth: number, z: number, x: number];

/** Monotone cubic between the rows, so there are no bulges between measurements. */
function between(keys: Key[], t: number) {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const [before, from, to, after] = [keys[i - 1], keys[i], keys[i + 1], keys[i + 2]];
  const span = to[0] - from[0];
  const u = Math.min(1, Math.max(0, (t - from[0]) / span));
  return [1, 2, 3, 4].map((j) => {
    const slope = (to[j] - from[j]) / span;
    const incoming = before ? (from[j] - before[j]) / (from[0] - before[0]) : slope;
    const outgoing = after ? (after[j] - to[j]) / (after[0] - to[0]) : slope;
    const start = incoming * slope <= 0 ? 0 : (2 * incoming * slope) / (incoming + slope);
    const end = slope * outgoing <= 0 ? 0 : (2 * slope * outgoing) / (slope + outgoing);
    const [u2, u3] = [u * u, u * u * u];
    return (2 * u3 - 3 * u2 + 1) * from[j] + (u3 - 2 * u2 + u) * span * start + (3 * u2 - 2 * u3) * to[j] + (u3 - u2) * span * end;
  });
}

export function slices(body: Body): Slice[] {
  const H = body.height_cm;
  const waist = halfWidthOf(body.waist_cm, 0.72) / H;
  const chest = halfWidthOf(body.chest_cm, 0.68) / H;
  const thigh = halfWidthOf(body.thigh_cm, 1.04) / H;
  const arm = halfWidthOf(body.arm_cm, 1.08) / H;
  const hip = halfWidthOf(body.waist_cm * 0.35 + body.thigh_cm * 1.15, 0.7) / H;
  const legX = Math.max(thigh * 1.02, 0.046);
  const armX = chest + arm * 0.75;

  const leg: Key[] = [
    [0, 0.024, 0.07, 0.034, 0.056], [0.018, 0.027, 0.066, 0.03, 0.056], [0.045, 0.021, 0.032, 0.006, 0.056], [0.07, 0.019, 0.022, 0, 0.055],
    [0.2, 0.031, 0.034, -0.006, 0.056], [0.285, 0.027, 0.029, 0, 0.055], [0.34, thigh * 0.8, thigh * 0.84, 0.002, legX * 0.98],
    [BAND_AT.thigh_cm, thigh, thigh * 1.04, 0, legX], [0.49, thigh * 1.05, thigh * 1.1, -0.004, legX]
  ];
  const trunk: Key[] = [
    [0.492, hip * 0.985, hip * 0.7, -0.005, 0], [0.535, hip, hip * 0.7, -0.005, 0], [0.575, (hip + waist) / 2.02, waist * 0.72, 0, 0],
    [BAND_AT.waist_cm, waist, waist * 0.72, 0.002, 0], [0.67, (waist + chest) / 2, (waist + chest) * 0.35, 0.003, 0], [BAND_AT.chest_cm, chest, chest * 0.68, 0.004, 0],
    [0.772, chest * 1.06, chest * 0.6, 0, 0], [0.8, chest * 1.04, chest * 0.46, -0.004, 0], [0.816, chest * 0.78, 0.047, -0.006, 0],
    [0.829, 0.052, 0.04, -0.006, 0], [0.842, 0.036, 0.036, -0.003, 0], [0.866, 0.034, 0.036, 0.003, 0], [0.876, 0.031, 0.043, 0.013, 0],
    [0.892, 0.036, 0.05, 0.012, 0], [0.925, 0.0425, 0.055, 0.006, 0], [0.955, 0.043, 0.055, 0.002, 0], [0.98, 0.034, 0.044, 0, 0], [0.993, 0.02, 0.026, 0, 0], [1, 0.008, 0.01, 0, 0]
  ];
  const limb: Key[] = [
    [0.385, 0.009, 0.014, 0.022, armX + 0.034], [0.41, 0.015, 0.027, 0.02, armX + 0.034], [0.445, 0.0165, 0.03, 0.015, armX + 0.034], [0.475, 0.0155, 0.02, 0.009, armX + 0.033],
    [0.5, 0.0165, 0.019, 0.006, armX + 0.031], [0.575, 0.0245, 0.026, 0, armX + 0.023], [0.62, 0.0235, 0.025, -0.005, armX + 0.017], [0.665, arm * 0.9, arm * 0.95, -0.006, armX + 0.01],
    [BAND_AT.arm_cm, arm, arm * 1.08, -0.005, armX + 0.004], [0.765, arm * 1.14, arm * 1.22, -0.003, armX - 0.008], [0.79, arm * 1.02, arm * 1.08, -0.003, armX - 0.018], [0.803, arm * 0.74, arm * 0.8, -0.003, armX - 0.03]
  ];

  const all: Slice[] = [];
  function add(keys: Key[], bands: Measure[], sides: number[]) {
    for (let t = keys[0][0]; t <= keys[keys.length - 1][0] + 1e-6; t += GAP) {
      const band = bands.find((key) => Math.abs(t - BAND_AT[key]) <= GAP / 2);
      // The slice nearest to a measurement sits exactly on it, so its edge is that circumference.
      const at = band ? BAND_AT[band] : t;
      const [halfWidth, halfDepth, z, x] = between(keys, at);
      for (const side of sides) all.push({ t: at, halfWidth, halfDepth, z, x: x * side, band });
    }
  }
  add(leg, ["thigh_cm"], [-1, 1]);
  add(trunk, ["waist_cm", "chest_cm"], [0]);
  add(limb, ["arm_cm"], [-1, 1]);
  return all.sort((a, b) => a.t - b.t);
}

const WINDOW = 30;
const [LOWEST, HIGHEST] = [LIMITS.weight_kg.min, LIMITS.weight_kg.max];

/**
 * First kilogram of the 30 a weight dial shows (REQ-20). It keeps `current` until the value comes within a kilogram of an
 * end; then it opens round both weights when they are near each other, or round the dial's own.
 */
export function dialWindow(value: number, other: number | null, current?: number) {
  if (current !== undefined && value >= current + 1 && value <= current + WINDOW - 1) return current;
  const middle = other !== null && Math.abs(value - other) <= 20 ? (value + other) / 2 : value;
  return Math.min(HIGHEST - WINDOW, Math.max(LOWEST, Math.floor(middle) - WINDOW / 2));
}
