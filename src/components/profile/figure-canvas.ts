// Draws the figure of figure-geometry.ts on a canvas and eases it to each new shape, angle and highlight. It asks for a
// frame only while something moves. React owns the labels' text; their place is set here, beside their rings.
import { MEASURES, type Measure } from "@/lib/profile";
import { slices, type Body, type Slice } from "./figure-geometry";

type Ring = { key: Measure; x: number; y: number; halfWidth: number };

/** Seen a little from above: how much of a slice's depth shows as height. */
const TILT = 0.25;
const FRONT = -0.38;
const EASE = 0.14;
const TAP = 5;
const LEFT: Measure[] = ["chest_cm", "waist_cm"];
const EDGE = 10;

/** Where Medirme looks: the height in the middle of the view, how close, and how far to the side (the arm's). */
type View = { at: number; zoom: number; side: number };
const WHOLE: View = { at: 0.5, zoom: 1, side: 0 };
const CLOSE: Record<Measure, View> = {
  chest_cm: { at: 0.72, zoom: 1.75, side: 0 },
  waist_cm: { at: 0.62, zoom: 1.75, side: 0 },
  arm_cm: { at: 0.69, zoom: 2, side: 0.16 },
  thigh_cm: { at: 0.43, zoom: 1.85, side: 0 }
};

export function createFigure(host: HTMLElement, canvas: HTMLCanvasElement, labels: Partial<Record<Measure, HTMLElement>>, first: Body, zoomed: boolean, onPick: (key: Measure) => void) {
  const context = canvas.getContext("2d");
  if (!context) return null;
  const c = context;
  const style = getComputedStyle(host);
  const [light, shade, line, ink, band, bandEdge] = ["light", "shade", "line", "ink", "band", "band-edge"].map((name) => style.getPropertyValue(`--pf-fig-${name}`).trim());
  const circle = new Path2D();
  circle.arc(0, 0, 1, 0, Math.PI * 2);
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let goal = first;
  let active: Measure | null = null;
  const body = { ...first };
  const view = { ...WHOLE };
  const glow: Record<Measure, number> = { chest_cm: 0, waist_cm: 0, arm_cm: 0, thigh_cm: 0 };
  let turnTo = FRONT;
  let yaw = motion.matches ? FRONT : FRONT - 0.9;
  let frame = 0;
  let rings: Ring[] = [];

  const wake = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };

  function tick() {
    frame = 0;
    const [width, height] = [host.clientWidth, host.clientHeight];
    if (!width || !height) return;
    let moving = false;
    const ease = (from: number, to: number, near: number) => {
      if (motion.matches || Math.abs(to - from) < near) return to;
      moving = true;
      return from + (to - from) * EASE;
    };
    for (const key of Object.keys(body) as (keyof Body)[]) body[key] = ease(body[key], goal[key], 0.02);
    for (const key of MEASURES) glow[key] = ease(glow[key], key === active ? 1 : 0, 0.01);
    yaw = ease(yaw, turnTo, 0.001);
    const look = zoomed && active ? CLOSE[active] : WHOLE;
    for (const key of Object.keys(view) as (keyof View)[]) view[key] = ease(view[key], look[key], 0.001);
    draw(width, height);
    if (moving) wake();
  }

  function draw(width: number, height: number) {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, width, height);

    // A taller person is drawn taller, at half strength, so a short one still fills the panel.
    const person = body.height_cm;
    const scale = (Math.min(height - (zoomed ? 24 : 120), width * 1.9) / (0.5 * person + 100)) * person * view.zoom;
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    // In the middle of a tall column, and never on the hint at the bottom; zoomed, the measurement is in the middle.
    const x0 = width / 2 - view.side * scale * cos;
    const y0 = zoomed ? height / 2 + view.at * scale : Math.min(height - 48, (height + scale) / 2 + 12);

    c.save();
    c.translate(x0, y0);
    c.scale(1, 0.24);
    const shadow = c.createRadialGradient(0, 0, 0, 0, 0, scale * 0.24);
    shadow.addColorStop(0, "rgb(14 14 16 / 0.22)");
    shadow.addColorStop(1, "rgb(14 14 16 / 0)");
    c.fillStyle = shadow;
    c.beginPath();
    c.arc(0, 0, scale * 0.24, 0, Math.PI * 2);
    c.fill();
    c.restore();

    const depthOf = (slice: Slice) => -slice.x * sin + slice.z * cos;
    // From the feet up, and at the same height from the back to the front.
    const ordered = slices(body).sort((a, b) => (Math.abs(a.t - b.t) < 0.004 ? depthOf(a) - depthOf(b) : a.t - b.t));
    rings = [];
    for (const slice of ordered) {
      const [a, b] = [slice.halfWidth * scale, slice.halfDepth * scale];
      const x = x0 + (slice.x * cos + slice.z * sin) * scale;
      const y = y0 - slice.t * scale + depthOf(slice) * TILT * scale;
      const halfWidth = Math.hypot(a * cos, b * sin);
      const path = new Path2D();
      path.addPath(circle, new DOMMatrix([a * cos, -a * sin * TILT, b * sin, b * cos * TILT, x, y]));
      const fill = c.createLinearGradient(x - halfWidth, 0, x + halfWidth, 0);
      fill.addColorStop(0, shade);
      fill.addColorStop(0.36, light);
      fill.addColorStop(1, shade);
      c.fillStyle = fill;
      c.fill(path);
      c.strokeStyle = line;
      c.lineWidth = 0.9;
      c.stroke(path);
      if (!slice.band) continue;
      const on = glow[slice.band];
      c.strokeStyle = bandEdge;
      c.lineWidth = 1.4 + on * 8.6;
      c.stroke(path);
      c.strokeStyle = band;
      c.lineWidth = 0.9 + on * 7.4;
      c.stroke(path);
      rings.push({ key: slice.band, x, y: y + Math.hypot(a * sin, b * cos) * TILT, halfWidth });
    }
    placeLabels(width, height);
  }

  /** One label per measurement, chest and waist on the left, arm and thigh on the right, each tied to its nearest ring. */
  function placeLabels(width: number, height: number) {
    for (const side of ["left", "right"] as const) {
      let free = 8;
      for (const key of MEASURES.filter((item) => LEFT.includes(item) === (side === "left"))) {
        const label = labels[key];
        if (!label) continue;
        const ring = rings.filter((item) => item.key === key).sort((a, b) => b.x - a.x)[0];
        if (!ring) continue;
        const [w, h] = [label.offsetWidth, label.offsetHeight];
        const x = side === "left" ? EDGE : width - w - EDGE;
        const y = Math.max(free, Math.min(height - h - 8, ring.y - h / 2));
        free = y + h + 8;
        label.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        // How wide the ring is on screen, for the tests: a canvas has nothing else to read.
        label.dataset.width = ring.halfWidth.toFixed(1);
        const [from, to] = side === "left" ? [x + w, ring.x - ring.halfWidth * 0.6] : [x, ring.x + ring.halfWidth * 0.6];
        c.strokeStyle = c.fillStyle = ink;
        c.lineWidth = 1;
        c.globalAlpha = key === active ? 0.9 : 0.4;
        c.beginPath();
        c.moveTo(from, y + h / 2);
        c.lineTo(to, ring.y);
        c.stroke();
        c.globalAlpha = 1;
        c.beginPath();
        c.arc(to, ring.y, key === active ? 4 : 3, 0, Math.PI * 2);
        c.fill();
      }
    }
  }

  // Dragging sideways turns the figure; a tap selects the label under it or the nearest ring.
  let drag: { id: number; from: number; x: number; time: number; speed: number } | null = null;
  function onDown(event: PointerEvent) {
    if (drag || event.button !== 0) return;
    drag = { id: event.pointerId, from: event.clientX, x: event.clientX, time: event.timeStamp, speed: 0 };
    host.setPointerCapture(event.pointerId);
  }
  function onMove(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    const turned = (event.clientX - drag.x) * 0.011;
    drag.speed = (turned / Math.max(8, event.timeStamp - drag.time)) * 16;
    [drag.x, drag.time] = [event.clientX, event.timeStamp];
    turnTo += turned;
    yaw = turnTo;
    wake();
  }
  function onUp(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    const { from, speed, time } = drag;
    drag = null;
    if (event.type === "pointercancel") return;
    if (Math.abs(event.clientX - from) < TAP) return pick(event);
    if (!motion.matches && event.timeStamp - time < 80) turnTo += speed * 9;
    wake();
  }
  function pick(event: PointerEvent) {
    const label = MEASURES.find((key) => {
      const box = labels[key]?.getBoundingClientRect();
      return box && event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    });
    if (label) return onPick(label);
    const box = host.getBoundingClientRect();
    const distance = (ring: Ring) => Math.hypot(Math.max(0, Math.abs(event.clientX - box.left - ring.x) - ring.halfWidth), event.clientY - box.top - ring.y);
    const nearest = [...rings].sort((a, b) => distance(a) - distance(b))[0];
    if (nearest && distance(nearest) < 44) onPick(nearest.key);
  }

  host.addEventListener("pointerdown", onDown);
  host.addEventListener("pointermove", onMove);
  host.addEventListener("pointerup", onUp);
  host.addEventListener("pointercancel", onUp);
  const resize = new ResizeObserver(wake);
  resize.observe(host);

  return {
    show(next: Body, highlighted: Measure | null) {
      goal = next;
      active = highlighted;
      wake();
    },
    destroy() {
      cancelAnimationFrame(frame);
      resize.disconnect();
      host.removeEventListener("pointerdown", onDown);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerup", onUp);
      host.removeEventListener("pointercancel", onUp);
    }
  };
}
