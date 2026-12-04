// A small WebGL2 renderer: one lit, flat-shaded material with vertex colours,
// hemisphere light, a sun with soft shadow maps, distance fog and instancing.

import { IDENTITY } from './math.js';

const MAIN_VS = `#version 300 es
layout(location=0) in vec3 a_position;
layout(location=1) in vec3 a_normal;
layout(location=2) in vec4 a_color;
layout(location=3) in vec4 i_m0;
layout(location=4) in vec4 i_m1;
layout(location=5) in vec4 i_m2;
layout(location=6) in vec4 i_m3;
layout(location=7) in vec4 i_tint;
layout(location=8) in float a_material;
uniform mat4 u_viewProj;
uniform mat4 u_lightViewProj;
uniform mat4 u_model;
uniform float u_time;
uniform float u_alphaMode;
uniform vec3 u_rover;
uniform vec3 u_focus;
uniform float u_grassSize;
uniform sampler2D u_grassMask;
out vec3 v_normal;
out vec3 v_color;
out vec3 v_world;
out vec4 v_light;
out float v_emissive;
out float v_material;
out float v_alpha;
void main() {
  mat4 m = u_model * mat4(i_m0, i_m1, i_m2, i_m3);
  vec4 world = m * vec4(a_position, 1.0);
  vec3 nrm = a_normal;
  float material = a_material;
  if (a_material > 7.5 && a_material < 8.5) {
    // Grass: a patch of blades that wraps around the camera target, so the lawn
    // always looks full. The normal slot carries each blade's root.
    vec2 root = a_normal.xz;
    vec2 wr = u_focus.xz + mod(root - u_focus.xz + u_grassSize * 0.5, u_grassSize) - u_grassSize * 0.5;
    vec3 local = a_position - vec3(root.x, 0.0, root.y);
    float lawn = texture(u_grassMask, (wr + 80.0) / 160.0).r;
    vec2 dd = abs(wr - u_focus.xz);
    float k = smoothstep(0.35, 0.8, lawn) * (1.0 - smoothstep(u_grassSize * 0.34, u_grassSize * 0.5, max(dd.x, dd.y)));
    float tip = step(0.001, local.y) * local.y * k;
    // gusts roll across the field, and the rover flattens what it drives over
    float gust = sin(dot(wr, vec2(0.21, 0.13)) - u_time * 1.7) * 0.5 + 0.5;
    float sway = sin(u_time * 2.3 + wr.x * 0.9 + wr.y * 0.7) * 0.08;
    vec2 bend = vec2(0.55, 0.32) * (gust * 0.55 + 0.08) + vec2(sway, sway * 0.6);
    vec2 away = wr - u_rover.xz;
    float d = length(away);
    float push = max(0.0, 1.0 - d / 2.6);
    push *= push;
    bend += away / max(d, 0.001) * push * 1.6;
    world = vec4(wr.x + local.x * k + bend.x * tip, local.y * k * (1.0 - push * 0.65), wr.y + local.z * k + bend.y * tip, 1.0);
    nrm = vec3(0.0, 1.0, 0.0);
    material = 1.0;
  }
  if (a_material > 0.5 && a_material < 1.5) {
    // wind in leaves and grass, stronger higher up
    float h = clamp(world.y, 0.0, 7.0);
    float w = sin(u_time * 1.7 + world.x * 0.37 + world.z * 0.29) + 0.5 * sin(u_time * 2.9 + world.x * 0.9);
    world.x += w * 0.03 * h;
    world.z += cos(u_time * 1.3 + world.z * 0.41) * 0.022 * h;
    // grass and bushes part around the rover
    vec2 away = world.xz - u_rover.xz;
    float d = length(away);
    if (d < 2.8 && world.y < 1.6) {
      float k = 1.0 - d / 2.8;
      k *= k;
      float hh = clamp(world.y - u_rover.y, 0.0, 1.6);
      world.xz += away / max(d, 0.001) * k * hh * 0.9;
      world.y -= k * hh * 0.45;
    }
  }
  if (a_material > 1.5 && a_material < 2.5 && a_normal.y > 0.5) {
    world.y += sin(u_time * 1.4 + world.x * 0.8 + world.z * 0.6) * 0.025;
  }
  if (a_material > 6.5 && a_material < 7.5) {
    // sea: a long swell offshore, and surges that wash up and back on the beach
    float r = length(world.xz);
    float off = smoothstep(76.0, 130.0, r);
    float a = atan(world.z, world.x);
    float swell = sin(dot(world.xz, vec2(0.13, 0.08)) + u_time * 0.9) * 0.6 + sin(dot(world.xz, vec2(-0.07, 0.17)) + u_time * 1.3) * 0.4;
    float surge = sin(u_time * 0.85 + r * 0.35 + sin(a * 5.0) * 1.5);
    world.y += mix(0.04, 0.26, off) * swell + 0.07 * (1.0 - off) * surge;
  }
  v_world = world.xyz;
  v_normal = mat3(m) * nrm;
  v_color = a_color.rgb * i_tint.rgb;
  // translucent items use the instance alpha for opacity instead of glow
  v_emissive = u_alphaMode > 0.5 ? a_color.a : max(a_color.a, i_tint.a);
  v_alpha = u_alphaMode > 0.5 ? i_tint.a : 1.0;
  v_material = material;
  v_light = u_lightViewProj * world;
  gl_Position = u_viewProj * world;
}`;

const MAIN_FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 v_normal;
in vec3 v_color;
in vec3 v_world;
in vec4 v_light;
in float v_emissive;
in float v_material;
in float v_alpha;
uniform vec3 u_lightDir;
uniform vec3 u_sun;
uniform vec3 u_sky;
uniform vec3 u_ground;
uniform vec3 u_fogColor;
uniform vec2 u_fog;
uniform vec3 u_camera;
uniform sampler2DShadow u_shadowMap;
uniform float u_texel;
uniform float u_shadows;
uniform float u_pcf;
uniform float u_time;
uniform float u_night;
uniform float u_exposure;
uniform float u_saturation;
uniform float u_alphaMode;
uniform float u_bloomGain;
uniform float u_wet;
uniform vec3 u_reflTop;
uniform vec3 u_reflHorizon;
uniform vec4 u_lights[12];
uniform vec3 u_lightColor;
uniform vec3 u_headPos;
uniform vec3 u_headDir;
out vec4 outColor;

float shadowAt(vec3 n) {
  vec3 p = v_light.xyz / v_light.w * 0.5 + 0.5;
  if (p.x <= 0.0 || p.x >= 1.0 || p.y <= 0.0 || p.y >= 1.0 || p.z >= 1.0) return 1.0;
  float bias = 0.0008 + 0.0018 * (1.0 - max(dot(n, u_lightDir), 0.0));
  // percentage-closer filtering: 3x3 on phones, 5x5 on computers; each tap is
  // itself bilinear, so edges come out soft
  int R = int(u_pcf);
  float s = 0.0, wsum = 0.0;
  for (int x = -2; x <= 2; x++) {
    for (int y = -2; y <= 2; y++) {
      if (abs(x) > R || abs(y) > R) continue;
      float w = 1.0 - 0.12 * float(abs(x) + abs(y));
      s += w * texture(u_shadowMap, vec3(p.xy + vec2(float(x), float(y)) * u_texel, p.z - bias));
      wsum += w;
    }
  }
  return s / wsum;
}
vec3 toLinear(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x), u.y);
}
// mirrors seaBed() in world/build.js
float seaBed(float r) {
  if (r <= 73.0) return 0.0;
  if (r <= 79.0) return -0.35 * smoothstep(73.0, 79.0, r);
  if (r <= 92.0) return -0.35 - 1.65 * smoothstep(79.0, 92.0, r);
  return -2.0 - (r - 92.0) * 0.08;
}

void main() {
  int mat = int(v_material + 0.5);
  vec3 base = toLinear(v_color);
  vec3 n = normalize(v_normal);
  vec3 V = normalize(u_camera - v_world);
  if (mat == 2 && n.y > 0.5) {
    vec2 p = v_world.xz;
    float t = u_time;
    n = normalize(vec3(sin(p.x * 1.1 + t * 1.3) * 0.07 + sin(p.y * 1.7 - t * 1.1) * 0.05, 1.0,
                       cos(p.y * 0.9 + t * 1.2) * 0.07 + cos(p.x * 1.5 + t * 0.8) * 0.05));
  }
  float foam = 0.0;
  if (mat == 7) {
    vec2 p = v_world.xz;
    float t = u_time;
    float r = length(p);
    float depth = v_world.y - seaBed(r);
    n = normalize(vec3(
      sin(p.x * 0.6 + t * 1.1) * 0.05 + sin(p.y * 1.3 - t * 1.4) * 0.035 + sin((p.x + p.y) * 2.9 + t * 2.1) * 0.02 * (1.0 + u_wet * 2.0),
      1.0,
      cos(p.y * 0.55 + t * 1.0) * 0.05 + cos(p.x * 1.2 + t * 0.9) * 0.035 + cos((p.x - p.y) * 2.6 - t * 1.9) * 0.02 * (1.0 + u_wet * 2.0)));
    // clear shallows over sand, turquoise, then deep teal
    vec3 shallow = toLinear(vec3(0.27, 0.76, 0.72));
    vec3 deep = toLinear(vec3(0.05, 0.3, 0.42));
    vec3 sand = toLinear(vec3(0.84, 0.74, 0.56));
    base = mix(sand, mix(shallow, deep, smoothstep(0.25, 2.6, depth)), smoothstep(0.0, 0.45, depth));
    // foam: a white fringe where the water is thinnest, lines rolling in to the shore,
    // and a few whitecaps further out
    float shore = r - 76.1;
    float ang = atan(p.y, p.x);
    float wob = sin(ang * 23.0 + t * 0.35) * 0.55 + sin(ang * 57.0 - t * 0.6) * 0.3;
    float bands = sin((shore + wob) * 2.1 + t * 2.2);
    foam = max(1.0 - smoothstep(0.03, 0.16, depth), smoothstep(0.86, 0.98, bands) * (1.0 - smoothstep(0.0, 8.0, shore)) * 0.9);
    float caps = sin(p.x * 0.31 + t * 0.7) * sin(p.y * 0.27 - t * 0.5) * sin((p.x + p.y) * 0.17 + t * 0.4);
    foam = max(foam, smoothstep(0.55, 0.62, caps) * smoothstep(6.0, 30.0, shore) * 0.5);
  }
  if (mat == 9) {
    // ground: soft patches of lush and sun-dried grass (or damp and dry sand)
    vec2 p = v_world.xz;
    float lush = vnoise(p * 0.055) * 0.55 + vnoise(p * 0.19) * 0.3 + vnoise(p * 0.62) * 0.15;
    float dry = smoothstep(0.55, 0.85, vnoise(p * 0.035 + 17.0));
    base *= mix(0.8, 1.14, lush);
    base = mix(base, base * vec3(1.2, 1.08, 0.72), dry * 0.55);
  }
  // rain darkens and polishes upward-facing ground, roads and roofs
  if (u_wet > 0.0 && (mat == 0 || mat == 4 || mat == 9) && n.y > 0.6) base *= 1.0 - 0.28 * u_wet;
  float ndl = max(dot(n, u_lightDir), 0.0);
  float sh = u_shadows > 0.5 ? shadowAt(n) : 1.0;

  // Contact shadow: walls darken where they meet the ground; upward faces are left alone.
  float aoY = mix(0.52, 1.0, smoothstep(-0.05, 1.4, v_world.y));
  float ao = mat == 5 ? 1.0 : mix(aoY, 1.0, step(0.7, n.y));
  vec3 hemi = mix(u_ground, u_sky, n.y * 0.5 + 0.5) * ao;

  vec3 col;
  if (mat == 5) {
    col = base * (u_sky * 1.25 + u_sun * (ndl * 0.55 + 0.35));
  } else {
    col = base * (hemi + u_sun * ndl * sh);
  }
  if (mat == 1) col += base * u_sun * 0.3 * pow(max(dot(-u_lightDir, V), 0.0), 3.0);
  if (mat == 0 || mat == 1 || mat == 4) {
    // a soft rim of sky light so shapes stand out from the ground
    float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0) * (1.0 - step(0.85, n.y));
    col += base * u_sky * rim * 0.9;
  }

  float gloss = mat == 2 || mat == 7 ? 1.0 - foam : mat == 3 ? 0.85 : mat == 4 ? 0.45 : 0.0;
  if (u_wet > 0.0 && (mat == 0 || mat == 4 || mat == 9) && n.y > 0.6) gloss = max(gloss, 0.55 * u_wet);
  if (gloss > 0.0) {
    vec3 H = normalize(u_lightDir + V);
    float spec = pow(max(dot(n, H), 0.0), mix(24.0, 280.0, gloss)) * sh;
    float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
    vec3 r = reflect(-V, n);
    vec3 sky = mix(u_reflHorizon, u_reflTop, clamp(r.y, 0.0, 1.0));
    bool wet = mat == 2 || mat == 7;
    col = mix(col, sky, clamp(fres * gloss * (wet ? 1.3 : 0.7), 0.0, 1.0));
    col += u_sun * spec * gloss * (wet ? 3.5 : 1.8);
  }
  if (foam > 0.0) col = mix(col, vec3(0.92, 0.96, 0.97) * (hemi * 1.15 + u_sun * (ndl * 0.8 + 0.2) * sh), foam);
  if (mat == 2 && n.y < 0.5) {
    float s = sin(v_world.y * 2.6 + u_time * 9.0 + v_world.x * 1.7 + v_world.z * 1.3);
    col = mix(col, vec3(0.85, 0.92, 1.0) * (u_sky + 0.4), 0.3 + 0.22 * s);
  }

  if (u_night > 0.01) {
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 12; i++) {
      vec4 L = u_lights[i];
      if (L.w <= 0.0) continue;
      vec3 d = L.xyz - v_world;
      float dist2 = dot(d, d);
      float nd = max(dot(n, normalize(d)), 0.0) * 0.75 + 0.25;
      // tight pools of light that fade out completely by ~12 m
      acc += vec3(L.w * nd / (1.0 + dist2 * 0.3) * smoothstep(144.0, 30.0, dist2));
    }
    col += base * u_lightColor * acc * u_night;
    vec3 hd = v_world - u_headPos;
    float hl = length(hd);
    float cone = smoothstep(0.86, 0.97, dot(hd / max(hl, 0.001), u_headDir));
    col += base * vec3(1.0, 0.9, 0.7) * cone * 4.5 / (1.0 + hl * hl * 0.06) * u_night;
  }

  float e = clamp(v_emissive, 0.0, 1.0);
  vec3 glow = base;
  float gain = 1.7;
  if (mat == 3) {
    // a random share of windows are lit after dark, in warm lamplight
    float lit = step(0.45, hash(floor(v_world * vec3(0.6, 0.85, 0.6))));
    e = max(e, u_night * lit * 0.9);
    glow = mix(base, vec3(1.0, 0.58, 0.22), lit);
    gain = 0.85;
  }
  if (mat == 6) e = mix(0.3, 1.0, u_night);
  col = mix(col, glow * gain, e);

  col = pow(aces(col * u_exposure), vec3(1.0 / 2.2));
  col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, u_saturation);
  float f = smoothstep(u_fog.x, u_fog.y, distance(v_world, u_camera));
  // Opaque surfaces store how much they glow in alpha; the bloom pass reads it.
  float bloomMask = clamp(e * u_bloomGain, 0.0, 1.0) * (1.0 - f);
  outColor = vec4(mix(col, u_fogColor, f), u_alphaMode > 0.5 ? v_alpha : bloomMask);
}`;

const DEPTH_VS = `#version 300 es
layout(location=0) in vec3 a_position;
layout(location=3) in vec4 i_m0;
layout(location=4) in vec4 i_m1;
layout(location=5) in vec4 i_m2;
layout(location=6) in vec4 i_m3;
uniform mat4 u_lightViewProj;
uniform mat4 u_model;
void main() {
  gl_Position = u_lightViewProj * u_model * mat4(i_m0, i_m1, i_m2, i_m3) * vec4(a_position, 1.0);
}`;

const DEPTH_FS = `#version 300 es
precision mediump float;
void main() {}`;

// ---- post-processing: bloom from glowing surfaces and bright sun glints ----
const QUAD_VS = `#version 300 es
layout(location=0) in vec2 a_pos;
out vec2 v_uv;
void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }`;

const BRIGHT_FS = `#version 300 es
precision mediump float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_texel;
uniform float u_threshold;
out vec4 o;
vec4 tap(vec2 d) { return texture(u_tex, v_uv + u_texel * d); }
void main() {
  vec4 c = (tap(vec2(-0.5, -0.5)) + tap(vec2(0.5, -0.5)) + tap(vec2(-0.5, 0.5)) + tap(vec2(0.5, 0.5))) * 0.25;
  float l = max(c.r, max(c.g, c.b));
  o = vec4(c.rgb * c.a + c.rgb * smoothstep(u_threshold, 1.0, l) * 0.6, 1.0);
}`;

const BLUR_FS = `#version 300 es
precision mediump float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_dir;
out vec4 o;
void main() {
  vec3 s = texture(u_tex, v_uv).rgb * 0.227027;
  s += (texture(u_tex, v_uv + u_dir * 1.3846).rgb + texture(u_tex, v_uv - u_dir * 1.3846).rgb) * 0.316216;
  s += (texture(u_tex, v_uv + u_dir * 3.2308).rgb + texture(u_tex, v_uv - u_dir * 3.2308).rgb) * 0.070270;
  o = vec4(s, 1.0);
}`;

const COMPOSITE_FS = `#version 300 es
precision mediump float;
in vec2 v_uv;
uniform sampler2D u_scene;
uniform sampler2D u_near;
uniform sampler2D u_far;
uniform float u_strength;
out vec4 o;
void main() {
  vec3 c = texture(u_scene, v_uv).rgb;
  vec3 b = (texture(u_near, v_uv).rgb * 0.7 + texture(u_far, v_uv).rgb) * u_strength;
  o = vec4(1.0 - (1.0 - c) * (1.0 - min(b, vec3(1.0))), 1.0);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader error');
  return s;
}

function program(gl, vs, fs, names) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link error');
  const loc = {};
  for (const n of names) loc[n] = gl.getUniformLocation(p, n);
  return { p, loc };
}

export class Mesh {
  constructor(gl, geo, maxInstances = 0) {
    this.gl = gl;
    this.count = geo.count;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, geo.toArray(), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 44, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 44, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 44, 24);
    gl.enableVertexAttribArray(8);
    gl.vertexAttribPointer(8, 1, gl.FLOAT, false, 44, 40);
    this.instanced = maxInstances > 0;
    this.instanceCount = 0;
    if (this.instanced) {
      this.max = maxInstances;
      this.instances = new Float32Array(maxInstances * 20);
      this.ib = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ib);
      gl.bufferData(gl.ARRAY_BUFFER, this.instances.byteLength, gl.DYNAMIC_DRAW);
      for (let i = 0; i < 5; i++) {
        gl.enableVertexAttribArray(3 + i);
        gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, 80, i * 16);
        gl.vertexAttribDivisor(3 + i, 1);
      }
    }
    gl.bindVertexArray(null);
  }

  set(i, m, r = 1, g = 1, b = 1, e = 0) {
    const o = i * 20;
    this.instances.set(m, o);
    this.instances[o + 16] = r;
    this.instances[o + 17] = g;
    this.instances[o + 18] = b;
    this.instances[o + 19] = e;
  }

  upload(count) {
    const gl = this.gl;
    this.instanceCount = Math.min(count, this.max);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ib);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.instances, 0, this.instanceCount * 20);
  }
}

export class Renderer {
  constructor(canvas, { shadowSize = 2048, maxDpr = 2, post = false, pcf = 1 } = {}) {
    // With post-processing on, anti-aliasing happens in our own multisampled target.
    const gl = canvas.getContext('webgl2', { antialias: !post, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.canvas = canvas;
    this.maxDpr = maxDpr;
    this.main = program(gl, MAIN_VS, MAIN_FS, [
      'u_viewProj', 'u_lightViewProj', 'u_model', 'u_lightDir', 'u_sun', 'u_sky', 'u_ground',
      'u_fogColor', 'u_fog', 'u_camera', 'u_shadowMap', 'u_texel', 'u_shadows',
      'u_time', 'u_night', 'u_exposure', 'u_saturation', 'u_alphaMode', 'u_bloomGain', 'u_wet', 'u_rover', 'u_focus', 'u_grassSize', 'u_grassMask', 'u_pcf', 'u_reflTop', 'u_reflHorizon', 'u_lights', 'u_lightColor', 'u_headPos', 'u_headDir',
    ]);
    this.depth = program(gl, DEPTH_VS, DEPTH_FS, ['u_lightViewProj', 'u_model']);
    this.post = false;
    this.bloomOn = true; // can be switched off on slow machines; anti-aliasing stays
    if (post) {
      try {
        this.bright = program(gl, QUAD_VS, BRIGHT_FS, ['u_tex', 'u_texel', 'u_threshold']);
        this.blur = program(gl, QUAD_VS, BLUR_FS, ['u_tex', 'u_dir']);
        this.composite = program(gl, QUAD_VS, COMPOSITE_FS, ['u_scene', 'u_near', 'u_far', 'u_strength']);
        this.quad = gl.createVertexArray();
        gl.bindVertexArray(this.quad);
        const qb = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, qb);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.bindVertexArray(null);
        this.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0);
        this.post = true;
      } catch (e) {
        console.warn('Bloom unavailable:', e);
      }
    }

    // Constant instance attributes for meshes drawn without instancing.
    gl.vertexAttrib4f(3, 1, 0, 0, 0);
    gl.vertexAttrib4f(4, 0, 1, 0, 0);
    gl.vertexAttrib4f(5, 0, 0, 1, 0);
    gl.vertexAttrib4f(6, 0, 0, 0, 1);
    gl.vertexAttrib4f(7, 1, 1, 1, 0);

    this.shadowSize = Math.min(shadowSize, gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048);
    this.shadows = this.#setupShadows(this.shadowSize);
    this.pcf = pcf;
    // a 1x1 stand-in until a grass map is supplied
    this.blank = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
  }

  #setupShadows(size) {
    const gl = this.gl;
    try {
      this.shadowTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      this.shadowFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return ok;
    } catch (e) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return false;
    }
  }

  #texture(w, h) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { tex: t, fbo, w, h };
  }

  // (Re)build the off-screen targets for the current canvas size.
  #targets(w, h) {
    if (this.rt && this.rt.w === w && this.rt.h === h) return true;
    const gl = this.gl;
    if (this.rt) {
      for (const k of ['scene', 'halfA', 'halfB', 'quarterA', 'quarterB']) { gl.deleteTexture(this.rt[k].tex); gl.deleteFramebuffer(this.rt[k].fbo); }
      gl.deleteRenderbuffer(this.rt.color);
      gl.deleteRenderbuffer(this.rt.depth);
      gl.deleteFramebuffer(this.rt.fbo);
    }
    const rt = { w, h };
    rt.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fbo);
    rt.color = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, rt.color);
    if (this.samples > 0) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.RGBA8, w, h);
    else gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rt.color);
    rt.depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, rt.depth);
    if (this.samples > 0) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.DEPTH_COMPONENT24, w, h);
    else gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rt.depth);
    let ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1), qw = Math.max(1, w >> 2), qh = Math.max(1, h >> 2);
    rt.scene = this.#texture(w, h);
    rt.halfA = this.#texture(hw, hh);
    rt.halfB = this.#texture(hw, hh);
    rt.quarterA = this.#texture(qw, qh);
    rt.quarterB = this.#texture(qw, qh);
    for (const k of ['scene', 'halfA', 'halfB', 'quarterA', 'quarterB']) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, rt[k].fbo);
      ok = ok && gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.rt = rt;
    if (!ok) { console.warn('Bloom targets incomplete; drawing without bloom'); this.post = false; }
    return ok;
  }

  #pass(prog, src, dst, setup) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fbo : null);
    gl.viewport(0, 0, dst ? dst.w : this.canvas.width, dst ? dst.h : this.canvas.height);
    gl.useProgram(prog.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.uniform1i(prog.loc.u_tex ?? prog.loc.u_scene, 0);
    setup?.(prog.loc);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  #bloom(strength) {
    const gl = this.gl, rt = this.rt;
    // resolve the multisampled frame into a texture
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, rt.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, rt.scene.fbo);
    gl.blitFramebuffer(0, 0, rt.w, rt.h, 0, 0, rt.w, rt.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.quad);
    const { halfA, halfB, quarterA, quarterB } = rt;
    if (this.bloomOn) {
      this.#pass(this.bright, rt.scene, halfA, (l) => { gl.uniform2f(l.u_texel, 1 / rt.w, 1 / rt.h); gl.uniform1f(l.u_threshold, 0.9); });
      const blur = (src, dst, dx, dy) => this.#pass(this.blur, src, dst, (l) => gl.uniform2f(l.u_dir, dx / src.w, dy / src.h));
      blur(halfA, halfB, 1, 0);
      blur(halfB, halfA, 0, 1);
      blur(halfA, quarterB, 1.5, 0);
      blur(quarterB, quarterA, 0, 1.5);
      blur(quarterA, quarterB, 2.5, 0);
      blur(quarterB, quarterA, 0, 2.5);
    } else {
      strength = 0;
    }
    this.#pass(this.composite, rt.scene, null, (l) => {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, halfA.tex);
      gl.uniform1i(l.u_near, 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, quarterA.tex);
      gl.uniform1i(l.u_far, 2);
      gl.uniform1f(l.u_strength, strength);
    });
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.DEPTH_TEST);
    gl.bindVertexArray(null);
  }

  // Where grass may grow: an R8 map covering x and z from -extent to +extent.
  grassMask({ size, extent, data }) {
    const gl = this.gl;
    this.maskTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, size, size, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.maskExtent = extent;
  }

  mesh(geo, maxInstances = 0) {
    return new Mesh(this.gl, geo, maxInstances);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    const w = Math.round(this.canvas.clientWidth * dpr), h = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    return { width: w, height: h };
  }

  #draw(item, loc) {
    const gl = this.gl;
    const mesh = item.mesh;
    gl.uniformMatrix4fv(loc.u_model, false, item.model || IDENTITY);
    gl.bindVertexArray(mesh.vao);
    if (mesh.instanced) {
      if (mesh.instanceCount > 0) gl.drawArraysInstanced(gl.TRIANGLES, 0, mesh.count, mesh.instanceCount);
    } else {
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    }
  }

  render(frame) {
    const gl = this.gl;
    const items = frame.items.filter((i) => i.visible !== false && !i.transparent);
    const clear = frame.items.filter((i) => i.visible !== false && i.transparent);

    if (this.shadows) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.viewport(0, 0, this.shadowSize, this.shadowSize);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.depth.p);
      gl.uniformMatrix4fv(this.depth.loc.u_lightViewProj, false, frame.lightViewProj);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.5, 3);
      for (const item of items) if (item.shadow !== false) this.#draw(item, this.depth.loc);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    const post = this.post && this.#targets(this.canvas.width, this.canvas.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, post ? this.rt.fbo : null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const fc = frame.fogColor;
    gl.clearColor(fc[0], fc[1], fc[2], 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const { p, loc } = this.main;
    gl.useProgram(p);
    gl.uniformMatrix4fv(loc.u_viewProj, false, frame.viewProj);
    gl.uniformMatrix4fv(loc.u_lightViewProj, false, frame.lightViewProj);
    gl.uniform3fv(loc.u_lightDir, frame.lightDir);
    gl.uniform3fv(loc.u_sun, frame.sun);
    gl.uniform3fv(loc.u_sky, frame.sky);
    gl.uniform3fv(loc.u_ground, frame.ground);
    gl.uniform3fv(loc.u_fogColor, fc);
    gl.uniform2fv(loc.u_fog, frame.fog);
    gl.uniform3fv(loc.u_camera, frame.camera);
    gl.uniform1f(loc.u_texel, 1 / this.shadowSize);
    gl.uniform1f(loc.u_shadows, this.shadows ? 1 : 0);
    gl.uniform1f(loc.u_pcf, this.pcf);
    gl.uniform1f(loc.u_time, frame.time);
    gl.uniform1f(loc.u_night, frame.night);
    gl.uniform1f(loc.u_exposure, frame.exposure);
    gl.uniform1f(loc.u_saturation, frame.saturation ?? 1);
    gl.uniform1f(loc.u_bloomGain, frame.bloomGain ?? 0.5);
    gl.uniform1f(loc.u_wet, frame.wet ?? 0);
    gl.uniform3fv(loc.u_rover, frame.rover ?? [1e5, 0, 1e5]);
    gl.uniform3fv(loc.u_focus, frame.focus ?? [0, 0, 0]);
    gl.uniform1f(loc.u_grassSize, frame.grassSize ?? 56);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex || this.blank);
    gl.uniform1i(loc.u_grassMask, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(loc.u_alphaMode, 0);
    gl.uniform3fv(loc.u_reflTop, frame.reflTop);
    gl.uniform3fv(loc.u_reflHorizon, frame.reflHorizon);
    gl.uniform4fv(loc.u_lights, frame.lights);
    gl.uniform3fv(loc.u_lightColor, frame.lightColor);
    gl.uniform3fv(loc.u_headPos, frame.headPos);
    gl.uniform3fv(loc.u_headDir, frame.headDir);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadows ? this.shadowTex : null);
    gl.uniform1i(loc.u_shadowMap, 0);
    for (const item of items) this.#draw(item, loc);
    if (clear.length) {
      // Dust, smoke and tyre marks: blended over the scene, glow mask untouched.
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.depthMask(false);
      gl.uniform1f(loc.u_alphaMode, 1);
      for (const item of clear) this.#draw(item, loc);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
    if (post) this.#bloom(frame.bloom ?? 0.6);
  }
}
