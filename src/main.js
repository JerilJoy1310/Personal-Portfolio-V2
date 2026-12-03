import { content } from './content.js';
import { Renderer } from './engine/renderer.js';
import { mat4, multiply, perspective, lookAt, ortho, damp, lerp, clamp, easeInOut, hex } from './engine/math.js';
import { buildWorld } from './world/build.js';
import { Rover } from './world/rover.js';
import { Tokens } from './world/tokens.js';
import { Props } from './world/props.js';
import { Tracks } from './world/tracks.js';
import { Ambient } from './world/ambient.js';
import { PALETTE } from './world/palette.js';
import { Input } from './ui/input.js';
import { Hud } from './ui/hud.js';
import { Autopilot } from './ui/autopilot.js';
import { Sound } from './ui/sound.js';

const FOV = (40 * Math.PI) / 180;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touch = matchMedia('(pointer: coarse)').matches;

// Late-afternoon sun from the south-west: long, warm shadows that fall up and right on screen.
const LIGHT_DIR = (() => { const v = [-0.6, 0.54, 0.6]; const l = Math.hypot(...v); return v.map((c) => c / l); })();
// Lighting is in linear space; the shader tone-maps it. Day is a clear monsoon-season
// afternoon, night is a deep indigo sky lit by lamps, windows and headlights.
const ENV = {
  day: {
    sun: [2.5, 1.95, 1.35], sky: [0.3, 0.36, 0.5], ground: [0.2, 0.15, 0.1],
    fog: hex(PALETTE.haze).slice(0, 3), reflTop: [0.22, 0.38, 0.62], reflHorizon: [0.86, 0.7, 0.55],
    exposure: 0.7, saturation: 0.86, lightColor: [1, 0.68, 0.34],
  },
  night: {
    sun: [0.06, 0.1, 0.17], sky: [0.018, 0.032, 0.055], ground: [0.008, 0.008, 0.01],
    fog: hex(PALETTE.night).slice(0, 3), reflTop: [0.008, 0.02, 0.035], reflHorizon: [0.03, 0.06, 0.08],
    exposure: 1.3, saturation: 0.75, lightColor: [1, 0.62, 0.28],
  },
};
const FOG = [70, 235];
const blendEnv = (k) => {
  const out = {};
  for (const key of Object.keys(ENV.day)) {
    const a = ENV.day[key], b = ENV.night[key];
    out[key] = Array.isArray(a) ? a.map((v, i) => lerp(v, b[i], k)) : lerp(a, b, k);
  }
  return out;
};

function boot() {
  document.documentElement.classList.replace('no-js', 'js');
  const hud = new Hud(content);
  const canvas = document.getElementById('scene');

  let renderer;
  // Bloom costs a few extra passes, so phones skip it (?bloom / ?nobloom override).
  const bloom = /[?&]bloom\b/.test(location.search) || (!touch && !/[?&]nobloom\b/.test(location.search));
  try {
    renderer = new Renderer(canvas, { shadowSize: touch ? 1024 : 2048, maxDpr: touch ? 1.5 : bloom ? 1.75 : 2, post: bloom });
  } catch (err) {
    console.warn('3D unavailable:', err);
    hud.fallback();
    return;
  }

  const world = buildWorld(content);
  const staticMesh = renderer.mesh(world.geo);
  const rover = new Rover(renderer, world.spawn, world.ground);
  const [first, ...rest] = content.name.split(' ');
  const tokens = new Tokens(renderer, [
    // kasavu colours: the first name in gold, the rest in white, on laterite stone
    { text: first, cell: 1.0, size: 0.9, z: -2, colors: [PALETTE.marigold, '#e8b450', '#d39a2e'] },
    { text: rest.join(' '), cell: 0.55, size: 0.48, z: 5, colors: [PALETTE.kasavu, '#efe7d6', '#fbf7ee'] },
  ]);
  const props = new Props(renderer, world.features.playground, world.ground);
  const tracks = new Tracks(renderer, (x, z) => props.surface(x, z));
  const ambient = new Ambient(renderer, world, { lite: touch });
  const sound = new Sound();
  const autopilot = new Autopilot(world);
  const input = new Input({ stick: document.getElementById('stick'), knob: document.querySelector('.stick__knob'), boost: document.getElementById('boost') });
  const play = world.features.playground;
  hud.buildLabels(world.zones, [
    { id: 'play-ramp', title: 'Jump ramp', label: [play.ramps[0].sx + 4, 3.6, play.ramps[0].sz], minor: true },
    { id: 'play-cones', title: 'Cone slalom', label: [29, 2, -10], minor: true },
    { id: 'play-bowling', title: 'Bowling lane', label: [-30, 2.4, -2.4], minor: true },
  ]);
  hud.el.labels.hidden = true;

  const items = [{ mesh: staticMesh }, tracks.item, ...rover.items(), { mesh: tokens.mesh }, ...props.drawables, ...ambient.items];

  // ---- feel: landings shake the camera, things clatter, sound follows ----
  let shake = 0, lastAirToast = -10;
  rover.onLand = (impact, airTime) => {
    shake = Math.max(shake, Math.min(0.75, impact * 0.075));
    sound.land(impact);
    tracks.stamp(0.25);
    const n = Math.min(18, Math.round(impact * 2));
    for (let i = 0; i < n; i++) ambient.emit(rover.x + (Math.random() - 0.5) * 2, 0.2 + rover.y, rover.z + (Math.random() - 0.5) * 2.4, 'puff');
    if (airTime > 0.85 && t - lastAirToast > 5) {
      lastAirToast = t;
      hud.toast(`Airborne for ${airTime.toFixed(1)} seconds`, 2200);
    }
  };
  rover.onBump = (s) => { shake = Math.max(shake, Math.min(0.4, s * 0.04)); sound.hit('thud', s); };
  props.onHit = (kind, s) => sound.hit(kind, s);
  tokens.onHit = (kind, s) => sound.hit(kind, s);
  props.onScore = (n) => {
    if (n === 10) { hud.toast('Strike! All ten pins down', 3200); sound.chime(3); }
    else if (n >= 7) { hud.toast(`${n} pins down. Nice roll!`, 2800); sound.chime(2); }
    else if (n > 0) hud.toast(n === 1 ? 'One pin down' : `${n} pins down`, 2400);
    else hud.toast('Gutter ball! Try again', 2400);
  };
  // First visit to the playground: a hint, once each.
  const hints = [
    { x: play.ramps[0].sx - 6, z: play.ramps[0].sz, r: 9, text: touch ? 'Hold Boost up the ramp for big air' : 'Hold Shift up the ramp for big air' },
    { x: play.ball.x + 3, z: play.ball.z, r: 8, text: 'Push the big ball down the lane' },
    { x: 29, z: -10, r: 9, text: 'Weave through the cones, or don’t' },
  ];
  const soundBtn = document.getElementById('sound');
  const showSound = () => {
    soundBtn.setAttribute('aria-pressed', String(sound.enabled));
    soundBtn.textContent = sound.enabled ? 'Sound on' : 'Sound off';
  };
  showSound();
  soundBtn.addEventListener('click', () => { sound.toggle(); showSound(); });
  // Browsers only start audio after a gesture: any click or key press unlocks it.
  const unlock = () => sound.unlock();
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);

  // ---- time of day: follows the visitor's clock, toggle any time ----
  const hour = new Date().getHours();
  let nightTarget = hour >= 19 || hour < 6 ? 1 : 0;
  if (/[?&]night\b/.test(location.search)) nightTarget = 1;
  if (/[?&]day\b/.test(location.search)) nightTarget = 0;
  let night = nightTarget;
  const dayNightBtn = document.getElementById('daynight');
  const setNight = (on, announce) => {
    nightTarget = on ? 1 : 0;
    document.documentElement.classList.toggle('is-night', on);
    document.querySelector('meta[name="theme-color"]').setAttribute('content', on ? PALETTE.night : PALETTE.haze);
    dayNightBtn.setAttribute('aria-pressed', String(on));
    if (announce) hud.toast(on ? 'Night falls on the island' : 'Good morning', 2000);
  };
  setNight(nightTarget === 1, false);
  dayNightBtn.addEventListener('click', () => setNight(nightTarget === 0, true));
  const lights = new Float32Array(48);
  const lampList = [...world.features.lamps];
  if (world.features.hologram) { const h = world.features.hologram; lampList.push([h.x, h.y, h.z, 4.5]); }

  // ---- state ----
  let state = 'intro';
  let transition = 0;
  let paused = false;
  let activeZone = null;
  const cam = { x: 0, y: 40, z: 40, tx: 0, ty: 0, tz: 1 };
  const from = { ...cam };
  const view = mat4(), proj = mat4(), viewProj = mat4();
  const lightView = mat4(), lightProj = mat4(), lightViewProj = mat4();
  let t = 0;
  let last = performance.now();

  if (!reduceMotion) tokens.drop();

  const tanH = Math.tan(FOV / 2);

  function introPose(aspect) {
    const dist = Math.max(62, 20 / (tanH * aspect));
    const sway = reduceMotion ? 0 : Math.sin(t * 0.18) * 5;
    const tz = aspect < 1 ? 12 : 9;
    return { x: sway, y: dist * 0.74, z: tz + dist * 0.67, tx: 0, ty: 0, tz };
  }

  // Follow the rover. Inside a zone, frame the landmark too, and keep both
  // clear of the info panel (right side on desktop, bottom sheet on phones).
  function followPose(aspect) {
    const ahead = clamp(rover.speed * 0.35, -2, 6);
    let tx = rover.x + Math.sin(rover.h) * ahead, tz = rover.z + Math.cos(rover.h) * ahead;
    let dist = Math.max(36, (aspect < 1 ? 8.5 : 15) / (tanH * aspect)) + Math.abs(rover.speed) * 0.35;
    if (activeZone) {
      const [lx, , lz] = activeZone.label;
      tx = lerp(tx, lx, 0.45);
      tz = lerp(tz, lz, 0.45);
      dist += 5;
    }
    if (hud.zone) {
      const cssW = canvas.clientWidth;
      if (cssW > 720) tx += dist * tanH * aspect * Math.min(0.5, 470 / cssW);
      else tz += dist * tanH * 0.62;
    }
    const lift = rover.y * 0.7;
    return { x: tx, y: dist * 0.74 + lift, z: tz + dist * 0.67, tx, ty: 0.6 + lift, tz };
  }

  function beginPlay(withTour) {
    if (state !== 'intro') return;
    state = 'transition';
    transition = 0;
    Object.assign(from, cam);
    hud.play(touch);
    if (withTour) startTour();
    else hud.toast(touch ? 'Point the stick where you want to go' : 'Drive with WASD or the arrow keys', 3800);
  }

  function startTour() {
    autopilot.start(rover);
    hud.setAutopilot(true);
    hud.toast('Autopilot on. Steer any time to take over.', 3600);
  }

  function stopTour(msg) {
    if (!autopilot.active) return;
    autopilot.stop();
    hud.setAutopilot(false);
    if (msg) hud.toast(msg);
  }

  hud.ready(() => beginPlay(false), () => beginPlay(true));
  hud.el.autopilot.addEventListener('click', () => (autopilot.active ? stopTour('Tour stopped. You are driving.') : startTour()));
  hud.onClassic = (open) => { paused = open; sound.pause(open); if (!open) { last = performance.now(); requestAnimationFrame(frame); } };

  input.on('drive', () => {
    if (state === 'intro') beginPlay(false);
    else stopTour('You are driving again');
  });
  input.on('r', () => {
    if (state === 'intro') return;
    stopTour();
    rover.reset();
    hud.toast('Back at the start');
  });
  input.on('h', () => { if (state !== 'intro') { ambient.honk(rover); sound.unlock(); sound.horn(); } });
  input.on('n', () => setNight(nightTarget === 0, true));
  input.on('m', () => { sound.toggle(); showSound(); hud.toast(sound.enabled ? 'Sound on' : 'Sound off', 1400); });
  input.on('escape', () => {
    if (hud.classicOpen) hud.closeClassic();
    else if (!hud.el.helpPop.hidden) hud.toggleHelp(false);
    else if (hud.zone) hud.closeZone(true);
  });

  function updateZones() {
    let best = null, bd = Infinity;
    if (autopilot.active) {
      // On the tour, open a panel only at the stop the agent is parked at.
      best = autopilot.current;
    } else {
      for (const z of world.zones) {
        const d = Math.hypot(rover.x - z.x, rover.z - z.z);
        if (d < z.r && d < bd) { best = z; bd = d; }
      }
    }
    if (best !== activeZone) {
      activeZone = best;
      if (best) {
        if (hud.dismissed !== best.id) hud.openZone(best);
        if (best.kind === 'projects' && ambient.launch()) { hud.toast('Launch!'); sound.rocket(); }
      } else {
        hud.dismissed = null;
        hud.closeZone();
      }
    }
  }

  function emitDust(ctl) {
    if (rover.air) return;
    const [rl, rr] = rover.rearContacts();
    const y = rover.y + 0.15;
    const busy = (Math.abs(ctl.throttle) > 0.4 && Math.abs(rover.speed) < 8 && Math.abs(rover.speed) > 0.4) || rover.slip > 2.4 || (ctl.boost && rover.speed > 8);
    if (busy && Math.random() < 0.6) for (const [x, z] of [rl, rr]) ambient.emit(x, y, z, 'dust');
    if (rover.boosting && Math.random() < 0.8) {
      // a flicker of flame from the exhaust
      const fx = Math.sin(rover.h), fz = Math.cos(rover.h);
      ambient.emit(rover.x - fx * 1.45 + Math.cos(rover.h) * 0.45, rover.y + 0.45, rover.z - fz * 1.45 - Math.sin(rover.h) * 0.45, 'flame');
    }
  }

  function updateHints() {
    for (const h of hints) {
      if (!h.done && Math.hypot(rover.x - h.x, rover.z - h.z) < h.r) {
        h.done = true;
        if (!autopilot.active) hud.toast(h.text, 3200);
      }
    }
  }

  // Slow machine? Step down: first a lower resolution, then no bloom.
  const adapt = { on: bloom && !/[?&]bloom\b/.test(location.search), frames: 0, time: 0, stage: 0 };
  function adaptQuality(raw) {
    if (!adapt.on || adapt.stage >= 2 || state !== 'play' || raw > 0.25) return;
    adapt.frames++;
    adapt.time += raw;
    if (adapt.frames < 120) return;
    if (adapt.time / adapt.frames > 1 / 40) {
      if (adapt.stage === 0) renderer.maxDpr = Math.min(renderer.maxDpr, 1.25);
      else renderer.bloomOn = false;
      adapt.stage++;
    } else {
      adapt.stage = 2;
    }
    adapt.frames = 0;
    adapt.time = 0;
  }

  function frame(now) {
    if (paused) return;
    // Real time even on slow devices: long frames get more physics substeps.
    const raw = (now - last) / 1000;
    const dt = Math.min(0.1, raw);
    last = now;
    t += dt;
    adaptQuality(raw);

    let ctl = { throttle: 0, steer: 0, boost: false, brake: false };
    if (state !== 'intro') ctl = (autopilot.active && autopilot.controls(rover, dt)) || (autopilot.active ? ctl : input.controls(rover.h));
    if (!autopilot.active && hud.el.autopilot.getAttribute('aria-pressed') === 'true') {
      hud.setAutopilot(false);
      hud.toast('Tour complete. Thanks for visiting!', 3600);
    }

    const steps = Math.max(2, Math.ceil(dt / 0.0125));
    for (let i = 0; i < steps; i++) {
      rover.step(dt / steps, ctl, world.colliders, world.boundary);
      tokens.step(dt / steps, rover, world.colliders, world.boundary);
      props.step(dt / steps, rover, world.colliders, world.boundary);
    }
    rover.update();
    tokens.update();
    props.update();
    const skid = rover.slip > 2.6 ? (rover.slip - 2.6) / 4 : rover.braking && rover.speed > 6 ? 0.5 : rover.boosting && rover.speed < 9 ? 0.4 : 0;
    tracks.step(dt, rover.rearContacts(), skid, rover.air);
    tracks.update(dt);
    night = damp(night, nightTarget, 1.6, dt);
    ambient.update(dt, t, rover, { night, focus: [cam.tx, cam.tz] });
    sound.update(dt, rover, ctl, night);
    if (state !== 'intro') { emitDust(ctl); updateZones(); updateHints(); }

    // camera
    const { width, height } = renderer.resize();
    const aspect = width / Math.max(1, height);
    if (state === 'intro') {
      Object.assign(cam, introPose(aspect));
    } else {
      const target = followPose(aspect);
      if (state === 'transition') {
        transition += dt / (reduceMotion ? 0.01 : 1.9);
        const k = easeInOut(Math.min(1, transition));
        for (const key of Object.keys(cam)) cam[key] = lerp(from[key], target[key], k);
        if (transition >= 1) state = 'play';
      } else {
        for (const key of ['tx', 'ty', 'tz']) cam[key] = damp(cam[key], target[key], 5, dt);
        for (const key of ['x', 'y', 'z']) cam[key] = damp(cam[key], target[key], 4, dt);
      }
    }
    perspective(proj, FOV, aspect, 0.5, 520);
    // landing shake: a quick, smooth wobble that dies away
    shake *= Math.exp(-7 * dt);
    const sx = reduceMotion ? 0 : shake * Math.sin(t * 47), sy = reduceMotion ? 0 : shake * Math.sin(t * 61 + 1.3) * 0.8;
    lookAt(view, cam.x + sx, cam.y + sy, cam.z, cam.tx + sx * 0.6, cam.ty + sy * 0.6, cam.tz);
    multiply(viewProj, proj, view);

    // sun shadow follows the camera target, snapped to texels to avoid shimmer
    const span = state === 'intro' ? 50 : 44;
    const snap = (2 * span) / renderer.shadowSize;
    const lx = Math.round(cam.tx / snap) * snap, lz = Math.round(cam.tz / snap) * snap;
    lookAt(lightView, lx + LIGHT_DIR[0] * 90, LIGHT_DIR[1] * 90, lz + LIGHT_DIR[2] * 90, lx, 0, lz);
    ortho(lightProj, -span, span, -span, span, 1, 200);
    multiply(lightViewProj, lightProj, lightView);

    // nearest street lamps become real lights after dark
    lights.fill(0);
    if (night > 0.01) {
      lampList.sort((a, b) => Math.hypot(a[0] - cam.tx, a[2] - cam.tz) - Math.hypot(b[0] - cam.tx, b[2] - cam.tz));
      for (let i = 0; i < Math.min(12, lampList.length); i++) {
        const L = lampList[i];
        lights.set([L[0], L[1], L[2], L[3] || 5], i * 4);
      }
    }
    const env = blendEnv(night);
    const fx = Math.sin(rover.h), fz = Math.cos(rover.h);
    renderer.render({
      items, viewProj, lightViewProj, lightDir: LIGHT_DIR, camera: [cam.x, cam.y, cam.z],
      sun: env.sun, sky: env.sky, ground: env.ground, fogColor: env.fog, fog: FOG,
      time: t, night, exposure: env.exposure, saturation: env.saturation, reflTop: env.reflTop, reflHorizon: env.reflHorizon,
      lights, lightColor: env.lightColor,
      headPos: [rover.x + fx * 1.35, rover.y + 0.75, rover.z + fz * 1.35], headDir: [fx * 0.96, -0.27, fz * 0.96],
      bloom: lerp(0.5, 0.95, night), bloomGain: lerp(0.28, 1, night),
    });

    if (state !== 'intro') {
      const cssW = canvas.clientWidth, cssH = canvas.clientHeight;
      hud.updateLabels(viewProj, cssW, cssH, [rover.x, rover.z], activeZone?.id);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  if (/[?&]debug\b/.test(location.search)) {
    window.__island = {
      world, renderer, rover, tokens, props, tracks, sound, ambient, autopilot, hud, items, cam,
      get state() { return state; },
      start: () => beginPlay(false),
      tour: () => beginPlay(true),
      teleport(x, z, h = Math.PI) { rover.x = x; rover.z = z; rover.h = h; rover.vx = rover.vz = 0; },
    };
  }
}

boot();
