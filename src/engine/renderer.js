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
out vec3 v_normal;
out vec3 v_color;
out vec3 v_world;
out vec4 v_light;
out float v_emissive;
out float v_material;
void main() {
  mat4 m = u_model * mat4(i_m0, i_m1, i_m2, i_m3);
  vec4 world = m * vec4(a_position, 1.0);
  if (a_material > 0.5 && a_material < 1.5) {
    // wind in leaves and grass, stronger higher up
    float h = clamp(world.y, 0.0, 7.0);
    float w = sin(u_time * 1.7 + world.x * 0.37 + world.z * 0.29) + 0.5 * sin(u_time * 2.9 + world.x * 0.9);
    world.x += w * 0.03 * h;
    world.z += cos(u_time * 1.3 + world.z * 0.41) * 0.022 * h;
  }
  if (a_material > 1.5 && a_material < 2.5 && a_normal.y > 0.5) {
    world.y += sin(u_time * 1.4 + world.x * 0.8 + world.z * 0.6) * 0.025;
  }
  v_world = world.xyz;
  v_normal = mat3(m) * a_normal;
  v_color = a_color.rgb * i_tint.rgb;
  v_emissive = max(a_color.a, i_tint.a);
  v_material = a_material;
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
uniform float u_time;
uniform float u_night;
uniform float u_exposure;
uniform float u_saturation;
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
  float s = 0.0;
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      s += texture(u_shadowMap, vec3(p.xy + vec2(float(x), float(y)) * u_texel, p.z - bias));
    }
  }
  return s / 9.0;
}
vec3 toLinear(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }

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

  float gloss = mat == 2 ? 1.0 : mat == 3 ? 0.85 : mat == 4 ? 0.45 : 0.0;
  if (gloss > 0.0) {
    vec3 H = normalize(u_lightDir + V);
    float spec = pow(max(dot(n, H), 0.0), mix(24.0, 280.0, gloss)) * sh;
    float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
    vec3 r = reflect(-V, n);
    vec3 sky = mix(u_reflHorizon, u_reflTop, clamp(r.y, 0.0, 1.0));
    col = mix(col, sky, clamp(fres * gloss * (mat == 2 ? 1.3 : 0.7), 0.0, 1.0));
    col += u_sun * spec * gloss * (mat == 2 ? 3.5 : 1.8);
  }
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
  outColor = vec4(mix(col, u_fogColor, f), 1.0);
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
  constructor(canvas, { shadowSize = 2048, maxDpr = 2 } = {}) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.canvas = canvas;
    this.maxDpr = maxDpr;
    this.main = program(gl, MAIN_VS, MAIN_FS, [
      'u_viewProj', 'u_lightViewProj', 'u_model', 'u_lightDir', 'u_sun', 'u_sky', 'u_ground',
      'u_fogColor', 'u_fog', 'u_camera', 'u_shadowMap', 'u_texel', 'u_shadows',
      'u_time', 'u_night', 'u_exposure', 'u_saturation', 'u_reflTop', 'u_reflHorizon', 'u_lights', 'u_lightColor', 'u_headPos', 'u_headDir',
    ]);
    this.depth = program(gl, DEPTH_VS, DEPTH_FS, ['u_lightViewProj', 'u_model']);

    // Constant instance attributes for meshes drawn without instancing.
    gl.vertexAttrib4f(3, 1, 0, 0, 0);
    gl.vertexAttrib4f(4, 0, 1, 0, 0);
    gl.vertexAttrib4f(5, 0, 0, 1, 0);
    gl.vertexAttrib4f(6, 0, 0, 0, 1);
    gl.vertexAttrib4f(7, 1, 1, 1, 0);

    this.shadowSize = shadowSize;
    this.shadows = this.#setupShadows(shadowSize);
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
    const items = frame.items.filter((i) => i.visible !== false);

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

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const fc = frame.fogColor;
    gl.clearColor(fc[0], fc[1], fc[2], 1);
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
    gl.uniform1f(loc.u_time, frame.time);
    gl.uniform1f(loc.u_night, frame.night);
    gl.uniform1f(loc.u_exposure, frame.exposure);
    gl.uniform1f(loc.u_saturation, frame.saturation ?? 1);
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
    gl.bindVertexArray(null);
  }
}
