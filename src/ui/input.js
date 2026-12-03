// Keyboard and touch input. Touch uses a "point where you want to go" stick.
import { clamp, wrapAngle } from '../engine/math.js';

const DRIVE_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', ' ']);

export class Input {
  constructor({ stick, knob, boost }) {
    this.keys = new Set();
    this.stick = { x: 0, y: 0, active: false };
    this.boostTouch = false;
    this.handlers = {};
    this.lastDrive = 0;

    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (this.#typingOrReading(e)) return;
      if (k === ' ' && document.activeElement && document.activeElement !== document.body) return;
      if (DRIVE_KEYS.has(k)) {
        this.keys.add(k);
        this.lastDrive = performance.now();
        if (k.startsWith('arrow') || k === ' ') e.preventDefault();
        this.handlers.drive?.();
      }
      if (!e.repeat) this.handlers[k]?.(e);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());

    if (stick) this.#setupStick(stick, knob);
    if (boost) {
      const on = (e) => { e.preventDefault(); this.boostTouch = true; };
      const off = () => { this.boostTouch = false; };
      boost.addEventListener('pointerdown', on);
      boost.addEventListener('pointerup', off);
      boost.addEventListener('pointercancel', off);
      boost.addEventListener('pointerleave', off);
    }
  }

  #typingOrReading(e) {
    const t = e.target;
    if (!(t instanceof HTMLElement)) return false;
    if (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName)) return true;
    return !!t.closest('#panel, #classic, #help-pop');
  }

  #setupStick(stick, knob) {
    let id = null;
    const move = (e) => {
      const r = stick.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let dx = (e.clientX - cx) / (r.width / 2), dy = (e.clientY - cy) / (r.height / 2);
      const l = Math.hypot(dx, dy);
      if (l > 1) { dx /= l; dy /= l; }
      this.stick.x = dx;
      this.stick.y = dy;
      knob.style.transform = `translate(${dx * 36}px, ${dy * 36}px)`;
    };
    stick.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      stick.setPointerCapture(id);
      this.stick.active = true;
      this.lastDrive = performance.now();
      this.handlers.drive?.();
      move(e);
    });
    stick.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    const end = (e) => {
      if (e.pointerId !== id) return;
      id = null;
      this.stick.active = false;
      this.stick.x = this.stick.y = 0;
      knob.style.transform = '';
    };
    stick.addEventListener('pointerup', end);
    stick.addEventListener('pointercancel', end);
  }

  on(key, fn) {
    this.handlers[key] = fn;
  }

  // heading: rover heading, used to turn the touch stick into steering
  controls(heading) {
    const k = this.keys;
    let throttle = 0, steer = 0;
    if (k.has('w') || k.has('arrowup')) throttle += 1;
    if (k.has('s') || k.has('arrowdown')) throttle -= 1;
    if (k.has('a') || k.has('arrowleft')) steer += 1;
    if (k.has('d') || k.has('arrowright')) steer -= 1;
    if (this.stick.active) {
      const mag = Math.min(1, Math.hypot(this.stick.x, this.stick.y));
      if (mag > 0.15) {
        // Screen right is world +x, screen down is world +z.
        const want = Math.atan2(this.stick.x, this.stick.y);
        const diff = wrapAngle(want - heading);
        if (Math.abs(diff) > 2.3) {
          throttle = -mag;
          steer = clamp(-wrapAngle(diff - Math.PI) * 2, -1, 1);
        } else {
          throttle = mag * clamp(1.2 - Math.abs(diff) / 2.5, 0.35, 1);
          steer = clamp(diff * 2.2, -1, 1);
        }
      }
    }
    return { throttle, steer, boost: k.has('shift') || this.boostTouch, brake: k.has(' ') };
  }

  get driving() {
    return this.stick.active || [...this.keys].some((k) => DRIVE_KEYS.has(k));
  }
}
