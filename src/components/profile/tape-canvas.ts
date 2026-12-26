// Draws the measuring tape and moves it (specs/profile REQ-23): it follows the finger, coasts when let go and always
// comes to rest on a step within the limits.
import { formatValue, LIMITS, settle, type ValueKey } from "@/lib/profile";

export type TapeView = {
  key: ValueKey;
  /** Where the tape rests: the value, or the start value when there is none. */
  at: number;
  empty: boolean;
  /** The stored value, marked on the tape. */
  saved: number | null;
};

const PX_PER_STEP: Record<ValueKey, number> = { height_cm: 22, weight_kg: 11, goal_kg: 11, chest_cm: 22, waist_cm: 22, arm_cm: 22, thigh_cm: 22 };
const FRICTION = 0.94;
/** Below this it is a press, not a drag, px. */
const SLOP = 3;

export function createTape(host: HTMLElement, canvas: HTMLCanvasElement, first: TapeView, onValue: (value: number) => void) {
  const context = canvas.getContext("2d");
  if (!context) return null;
  const c = context;
  const { fontFamily } = getComputedStyle(host);
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let view = first;
  let position = first.at;
  let speed = 0;
  let coasting = false;
  // What the tape last reported; null while the value is empty and untouched.
  let reported = first.empty ? null : first.at;
  let drag: { id: number; from: number; x: number; time: number; moved: boolean } | null = null;
  let frame = 0;

  const wake = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };
  const perUnit = () => PX_PER_STEP[view.key] / LIMITS[view.key].step;
  function moveTo(next: number) {
    const { min, max } = LIMITS[view.key];
    position = Math.min(max, Math.max(min, next));
    if (position !== next) speed = 0;
    const value = settle(view.key, position);
    if (value === reported) return;
    reported = value;
    onValue(value);
  }

  function tick() {
    frame = 0;
    if (!drag && coasting) {
      moveTo(position + speed);
      speed *= FRICTION;
      if (Math.abs(speed) * perUnit() < 0.4) coasting = false;
      wake();
    } else if (!drag) {
      const rest = reported ?? view.at;
      const left = rest - position;
      position = motion.matches || Math.abs(left) * perUnit() < 0.3 ? rest : position + left * 0.2;
      if (position !== rest) wake();
    }
    draw();
  }

  function draw() {
    const [width, height] = [host.clientWidth, host.clientHeight];
    if (!width || !height) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, width, height);
    const { min, max, step } = LIMITS[view.key];
    const [unit, middle] = [perUnit(), width / 2];
    // Every 10 cm of height, every kilogram, every 5 cm of the rest gets a large number.
    const large = view.key === "height_cm" ? 10 : step === 0.1 ? 1 : 5;
    c.fillStyle = "#0e0e10";
    c.textAlign = "center";
    const last = Math.min(max, position + middle / unit + 1);
    for (let index = Math.ceil(Math.max(min, position - middle / unit - 1) / step); index * step <= last + 1e-9; index++) {
      const value = Number((index * step).toFixed(1));
      const x = middle + (value - position) * unit;
      const whole = Number.isInteger(value);
      const major = whole && value % large === 0;
      const half = view.key === "height_cm" ? value % 5 === 0 : whole || (step === 0.1 && index % 5 === 0);
      c.globalAlpha = major ? 1 : 0.62;
      c.fillRect(x - (major ? 1 : 0.5), 0, major ? 2 : 1, major ? 36 : half ? 26 : 14);
      if (major) {
        c.font = `500 20px ${fontFamily}`;
        c.fillText(String(value), x, 60);
      } else if (whole && view.key !== "height_cm") {
        c.globalAlpha = 0.8;
        c.font = `400 13px ${fontFamily}`;
        c.fillText(String(value), x, 44);
      }
    }
    c.globalAlpha = 1;
    if (view.saved === null) return;
    const x = middle + (view.saved - position) * unit;
    if (x < -60 || x > width + 60) return;
    c.fillStyle = "#7d3013";
    c.beginPath();
    c.moveTo(x - 6, height);
    c.lineTo(x + 6, height);
    c.lineTo(x, height - 10);
    c.fill();
    c.font = `500 13px ${fontFamily}`;
    c.fillText(`Guardado: ${formatValue(view.key, view.saved)}`, x, height - 15);
  }

  function onDown(event: PointerEvent) {
    if (drag || event.button !== 0) return;
    drag = { id: event.pointerId, from: event.clientX, x: event.clientX, time: event.timeStamp, moved: false };
    coasting = false;
    speed = 0;
    host.setPointerCapture(event.pointerId);
  }
  function onMove(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.moved && Math.abs(event.clientX - drag.from) < SLOP) return;
    const moved = (drag.x - event.clientX) / perUnit();
    speed = 0.6 * speed + 0.4 * (moved / Math.max(4, event.timeStamp - drag.time)) * 16;
    drag = { ...drag, x: event.clientX, time: event.timeStamp, moved: true };
    moveTo(position + moved);
    wake();
  }
  function onUp(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    // Held still before letting go is a placement, not a flick.
    coasting = drag.moved && !motion.matches && event.type === "pointerup" && event.timeStamp - drag.time < 80;
    drag = null;
    wake();
  }

  host.addEventListener("pointerdown", onDown);
  host.addEventListener("pointermove", onMove);
  host.addEventListener("pointerup", onUp);
  host.addEventListener("pointercancel", onUp);
  const resize = new ResizeObserver(wake);
  resize.observe(host);

  return {
    show(next: TapeView) {
      const other = next.key !== view.key;
      view = next;
      // Its own report coming back changes nothing; anything else (typed, a key, another value) takes the tape there.
      if (other || next.empty || next.at !== reported) {
        coasting = false;
        speed = 0;
        reported = next.empty ? null : next.at;
        if (other) position = next.at;
      }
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
