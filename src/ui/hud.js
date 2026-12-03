// The page layer over the 3D world: intro, top bar, floating labels, info panel,
// toasts, touch controls and the classic view.
import { panelHtml } from './templates.js';
import { project, clamp } from '../engine/math.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor(content) {
    this.c = content;
    this.el = {
      intro: $('intro'), start: $('start'), tour: $('tour-intro'), classicIntro: $('open-classic-intro'),
      hud: $('hud'), autopilot: $('autopilot'), classicBtn: $('open-classic'), help: $('help'), helpPop: $('help-pop'),
      panel: $('panel'), panelBody: $('panel-body'), panelClose: $('panel-close'), status: $('status'),
      labels: $('labels'), toast: $('toast'), touch: $('touch'), classic: $('classic'), classicBack: $('classic-back'),
      notice: $('classic-notice'),
    };
    for (const node of document.querySelectorAll('[data-bind]')) node.textContent = content[node.dataset.bind] ?? '';
    this.labels = [];
    this.zone = null;
    this.classicOpen = false;
    this.toastTimer = 0;

    this.el.help.addEventListener('click', () => this.toggleHelp());
    this.el.panelClose.addEventListener('click', () => this.closeZone(true));
    this.el.classicBtn.addEventListener('click', () => this.openClassic());
    this.el.classicIntro.addEventListener('click', () => this.openClassic());
    this.el.classicBack.addEventListener('click', () => this.closeClassic());
  }

  ready(onStart, onTour) {
    const { start, tour } = this.el;
    start.disabled = false;
    tour.disabled = false;
    start.textContent = 'Start driving';
    start.addEventListener('click', onStart, { once: true });
    tour.addEventListener('click', onTour, { once: true });
    start.focus({ preventScroll: true });
  }

  play(touch) {
    this.el.intro.classList.add('is-leaving');
    setTimeout(() => { this.el.intro.hidden = true; }, 600);
    this.el.hud.hidden = false;
    this.el.labels.hidden = false;
    if (touch) this.el.touch.hidden = false;
  }

  // Zones get a label each; extras (the playground) get smaller, quieter ones.
  buildLabels(zones, extras = []) {
    for (const z of [...zones, ...extras]) {
      const el = document.createElement('div');
      el.className = z.minor ? 'label label--minor' : 'label';
      el.textContent = z.title.length > 26 ? `${z.title.slice(0, 24)}…` : z.title;
      this.el.labels.appendChild(el);
      this.labels.push({ zone: z, el, shown: false });
    }
  }

  updateLabels(viewProj, width, height, focus, activeId) {
    for (const l of this.labels) {
      const [x, y, z] = l.zone.label;
      const p = project(viewProj, x, y, z, width, height);
      const d = Math.hypot(x - focus[0], z - focus[1]);
      const fade = clamp(1 - (d - 55) / 35, 0, 1);
      const show = p && fade > 0.02 && p.x > -80 && p.x < width + 80 && p.y > -40 && p.y < height + 40;
      if (!show) {
        if (l.shown) { l.el.style.opacity = '0'; l.shown = false; }
        continue;
      }
      l.shown = true;
      l.el.style.opacity = fade.toFixed(2);
      l.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%)`;
      l.el.classList.toggle('is-active', l.zone.id === activeId);
    }
  }

  openZone(zone) {
    this.zone = zone;
    const { panel, panelBody, status } = this.el;
    panelBody.innerHTML = panelHtml(zone, this.c);
    panel.setAttribute('aria-label', zone.title);
    panel.scrollTop = 0;
    panel.hidden = false;
    requestAnimationFrame(() => panel.classList.add('is-open'));
    document.body.classList.add('sheet-open');
    status.textContent = `Arrived at ${zone.title}`;
  }

  closeZone(byUser = false) {
    if (!this.zone) return;
    if (byUser) this.dismissed = this.zone.id;
    this.zone = null;
    const { panel } = this.el;
    panel.classList.remove('is-open');
    document.body.classList.remove('sheet-open');
    clearTimeout(this.panelTimer);
    this.panelTimer = setTimeout(() => { if (!this.zone) panel.hidden = true; }, 220);
  }

  toggleHelp(force) {
    const { help, helpPop } = this.el;
    const open = force ?? helpPop.hidden;
    helpPop.hidden = !open;
    help.setAttribute('aria-expanded', String(open));
  }

  setAutopilot(on) {
    this.el.autopilot.setAttribute('aria-pressed', String(on));
    this.el.autopilot.textContent = on ? 'Stop the tour' : 'Autopilot tour';
  }

  toast(text, ms = 2600) {
    const { toast } = this.el;
    toast.textContent = text;
    toast.classList.add('is-on');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => toast.classList.remove('is-on'), ms);
  }

  openClassic(notice) {
    this.classicOpen = true;
    document.documentElement.classList.add('is-classic');
    if (notice) {
      this.el.notice.textContent = notice;
      this.el.notice.hidden = false;
      this.el.classicBack.hidden = true;
    }
    this.el.classic.scrollTop = 0;
    document.getElementById('classic-title')?.focus({ preventScroll: true });
    this.onClassic?.(true);
  }

  closeClassic() {
    this.classicOpen = false;
    document.documentElement.classList.remove('is-classic');
    this.onClassic?.(false);
  }

  fallback() {
    this.el.intro.hidden = true;
    this.openClassic('Your browser can’t show the 3D island, so here is the classic version.');
  }
}
