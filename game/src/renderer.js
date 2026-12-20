// WebGL1 renderer: vertex-coloured low-poly meshes with sun + fog, a gradient
// sky dome with sun disc, animated water, soft particles and billboard clouds.
import { hexToRgb } from './math3.js';

const SOLID_VS = `
attribute vec3 aPos; attribute vec3 aNorm; attribute vec3 aCol;
uniform mat4 uMVP; uniform mat4 uModel;
varying vec3 vCol; varying vec3 vNorm; varying vec3 vWorld;
void main(){
  vec4 w = uModel * vec4(aPos, 1.0);
  vWorld = w.xyz;
  vNorm = normalize(mat3(uModel[0].xyz, uModel[1].xyz, uModel[2].xyz) * aNorm);
  vCol = aCol;
  gl_Position = uMVP * vec4(aPos, 1.0);
}`;
const SOLID_FS = `
precision mediump float;
varying vec3 vCol; varying vec3 vNorm; varying vec3 vWorld;
uniform vec3 uSun; uniform float uAmbient; uniform vec3 uCam;
uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar;
uniform float uAlpha; uniform float uEmissive;
void main(){
  vec3 n = normalize(vNorm);
  if (!gl_FrontFacing) n = -n;
  float diff = max(dot(n, uSun), 0.0);
  float wrap = max(dot(n, uSun) * 0.5 + 0.5, 0.0);
  vec3 lit = vCol * (uAmbient + (1.0 - uAmbient) * (diff * 0.75 + wrap * wrap * 0.35));
  lit += vCol * uEmissive;
  float d = distance(uCam, vWorld);
  float f = smoothstep(uFogNear, uFogFar, d);
  gl_FragColor = vec4(mix(lit, uFog, f), uAlpha);
}`;
const SKY_VS = `
attribute vec2 aXY; varying vec2 vXY;
void main(){ vXY = aXY; gl_Position = vec4(aXY, 0.9999, 1.0); }`;
const SKY_FS = `
precision mediump float;
varying vec2 vXY;
uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uFwd; uniform float uTanFov; uniform float uAspect;
uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uHorizon; uniform vec3 uSunCol; uniform vec3 uSunDir;
void main(){
  vec3 dir = normalize(uFwd + uRight * vXY.x * uTanFov * uAspect + uUp * vXY.y * uTanFov);
  float h = clamp(dir.y, -0.12, 1.0);
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.22, h));
  col = mix(col, uTop, smoothstep(0.18, 0.75, h));
  float s = max(dot(dir, uSunDir), 0.0);
  col += uSunCol * (pow(s, 350.0) * 1.6 + pow(s, 24.0) * 0.38 + pow(s, 4.0) * 0.14);
  col = mix(col, uHorizon * 0.92, smoothstep(0.02, -0.12, dir.y));
  gl_FragColor = vec4(col, 1.0);
}`;
const WATER_VS = `
attribute vec3 aPos; uniform mat4 uMVP; varying vec3 vWorld;
void main(){ vWorld = aPos; gl_Position = uMVP * vec4(aPos, 1.0); }`;
const WATER_FS = `
precision mediump float;
varying vec3 vWorld;
uniform float uTime; uniform vec3 uDeep; uniform vec3 uHi; uniform vec3 uSunCol;
uniform vec3 uSunDir; uniform vec3 uCam; uniform vec3 uFog;
uniform float uFogNear; uniform float uFogFar;
float wave(vec2 p){ return sin(p.x * 0.055 + uTime * 0.9) * sin(p.y * 0.047 - uTime * 0.7)
  + 0.6 * sin((p.x + p.y) * 0.021 + uTime * 0.45); }
void main(){
  vec2 p = vWorld.xz;
  float w = wave(p);
  vec3 col = mix(uDeep, uHi, 0.24 + 0.2 * w);
  vec3 viewDir = normalize(vWorld - uCam);
  float glint = pow(max(dot(reflect(viewDir, vec3(w * 0.08, 1.0, w * 0.06)), uSunDir), 0.0), 90.0);
  col += uSunCol * glint * 0.85;
  float sparkle = smoothstep(0.92, 1.0, sin(p.x * 0.9 + uTime * 2.0) * sin(p.y * 1.1 - uTime * 1.6));
  col += uHi * sparkle * 0.16;
  float d = distance(uCam, vWorld);
  col = mix(col, uFog, smoothstep(uFogNear, uFogFar, d));
  gl_FragColor = vec4(col, 1.0);
}`;
const POINT_VS = `
attribute vec3 aPos; attribute vec4 aCol; attribute float aSize;
uniform mat4 uVP; uniform float uScale;
varying vec4 vCol;
void main(){
  vec4 mv = uVP * vec4(aPos, 1.0);
  gl_PointSize = clamp(aSize * uScale / max(1.0, -mv.z), 1.0, 90.0);
  vCol = aCol; gl_Position = mv;
}`;
const POINT_FS = `
precision mediump float; varying vec4 vCol;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.08, length(d)) * vCol.a;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vCol.rgb, a);
}`;
const TEX_VS = `
attribute vec3 aPos; attribute vec2 aUV; uniform mat4 uVP; varying vec2 vUV; varying float vFog;
uniform vec3 uCam; uniform float uFogNear; uniform float uFogFar;
void main(){ vUV = aUV; vFog = smoothstep(uFogNear, uFogFar, distance(uCam, aPos));
  gl_Position = uVP * vec4(aPos, 1.0); }`;
const TEX_FS = `
precision mediump float; varying vec2 vUV; varying float vFog;
uniform sampler2D uTex; uniform vec3 uTint; uniform vec3 uFog;
void main(){
  vec4 t = texture2D(uTex, vUV);
  gl_FragColor = vec4(mix(t.rgb * uTint, uFog, vFog), t.a);
}`;
const LINE_VS = `
attribute vec3 aPos; attribute vec4 aCol; uniform mat4 uVP; varying vec4 vCol;
void main(){ vCol = aCol; gl_Position = uVP * vec4(aPos, 1.0); }`;
const LINE_FS = `
precision mediump float; varying vec4 vCol;
void main(){ gl_FragColor = vCol; }`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src); gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
    throw new Error('shader: ' + gl.getShaderInfoLog(sh));
  return sh;
}
function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS))
    throw new Error('link: ' + gl.getProgramInfoLog(p));
  const uniforms = {}, attribs = {};
  const nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < nu; i++) { const info = gl.getActiveUniform(p, i); uniforms[info.name] = gl.getUniformLocation(p, info.name); }
  const na = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
  for (let i = 0; i < na; i++) { const info = gl.getActiveAttrib(p, i); attribs[info.name] = gl.getAttribLocation(p, info.name); }
  return { p, uniforms, attribs };
}

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
    if (!gl) throw new Error('WebGL is not available in this browser.');
    this.gl = gl; this.canvas = canvas;
    gl.getExtension('OES_element_index_uint'); // terrain index buffer
    this.solid = program(gl, SOLID_VS, SOLID_FS);
    this.sky = program(gl, SKY_VS, SKY_FS);
    this.water = program(gl, WATER_VS, WATER_FS);
    this.points = program(gl, POINT_VS, POINT_FS);
    this.tex = program(gl, TEX_VS, TEX_FS);
    this.lines = program(gl, LINE_VS, LINE_FS);
    this.skyBuf = this.buffer(new Float32Array([-1, -1, 3, -1, -1, 3]));
    const EXT = 5400;
    this.waterBuf = this.buffer(new Float32Array([
      -EXT, 0, -EXT, -EXT, 0, EXT, EXT, 0, -EXT, EXT, 0, -EXT, -EXT, 0, EXT, EXT, 0, EXT]));
    this.cloudTex = this.makeCloudTexture();
    this.dynBufs = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer()];
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
  }
  buffer(data, dynamic = false) {
    const gl = this.gl, buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    return buf;
  }
  upload(mesh) {
    const gl = this.gl;
    const out = { count: mesh.count, indexed: mesh.indexed,
      pos: this.buffer(mesh.pos), norm: this.buffer(mesh.norm), col: this.buffer(mesh.col) };
    if (mesh.indexed) {
      out.idx = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, out.idx);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STATIC_DRAW);
    }
    return out;
  }
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(innerWidth * dpr), h = Math.floor(innerHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
    return w / h;
  }
  makeCloudTexture() {
    const gl = this.gl, cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const ctx = cv.getContext('2d');
    let seed = 42;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 46; i++) {
      const x = 40 + rnd() * 176, y = 96 + rnd() * 64, r = 22 + rnd() * 46;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,252,246,0.55)');
      g.addColorStop(0.65, 'rgba(255,246,232,0.28)');
      g.addColorStop(1, 'rgba(255,246,232,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    // Fade the sprite edges so no rectangle ever shows.
    ctx.globalCompositeOperation = 'destination-in';
    const fade = ctx.createRadialGradient(128, 128, 30, 128, 128, 126);
    fade.addColorStop(0, 'rgba(0,0,0,1)');
    fade.addColorStop(0.72, 'rgba(0,0,0,0.85)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 256, 256);
    ctx.globalCompositeOperation = 'source-over';
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }
  setScene(palette, sunDir, camPos) {
    this.palette = palette; this.sunDir = sunDir; this.camPos = camPos;
  }
  drawSky(right, up, fwd, tanFov, aspect) {
    const gl = this.gl, pr = this.sky, pal = this.palette;
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE);
    gl.useProgram(pr.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyBuf);
    gl.enableVertexAttribArray(pr.attribs.aXY);
    gl.vertexAttribPointer(pr.attribs.aXY, 2, gl.FLOAT, false, 0, 0);
    const U = pr.uniforms;
    gl.uniform3fv(U.uRight, right); gl.uniform3fv(U.uUp, up); gl.uniform3fv(U.uFwd, fwd);
    gl.uniform1f(U.uTanFov, tanFov); gl.uniform1f(U.uAspect, aspect);
    gl.uniform3fv(U.uTop, hexToRgb(pal.skyTop));
    gl.uniform3fv(U.uMid, hexToRgb(pal.skyMid));
    gl.uniform3fv(U.uHorizon, hexToRgb(pal.horizon));
    gl.uniform3fv(U.uSunCol, hexToRgb(pal.sun));
    gl.uniform3fv(U.uSunDir, this.sunDir);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(pr.attribs.aXY);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.enable(gl.CULL_FACE);
  }
  drawWater(vp, time) {
    const gl = this.gl, pr = this.water, pal = this.palette;
    gl.useProgram(pr.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.waterBuf);
    gl.enableVertexAttribArray(pr.attribs.aPos);
    gl.vertexAttribPointer(pr.attribs.aPos, 3, gl.FLOAT, false, 0, 0);
    const U = pr.uniforms;
    gl.uniformMatrix4fv(U.uMVP, false, vp);
    gl.uniform1f(U.uTime, time);
    gl.uniform3fv(U.uDeep, hexToRgb(pal.water));
    gl.uniform3fv(U.uHi, hexToRgb(pal.waterHi));
    gl.uniform3fv(U.uSunCol, hexToRgb(pal.sun));
    gl.uniform3fv(U.uSunDir, this.sunDir);
    gl.uniform3fv(U.uCam, this.camPos);
    gl.uniform3fv(U.uFog, hexToRgb(pal.horizon));
    gl.uniform1f(U.uFogNear, pal.fogNear); gl.uniform1f(U.uFogFar, pal.fogFar * 1.35);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disableVertexAttribArray(pr.attribs.aPos);
  }
  // opts: {alpha, emissive, additive, noCull, depthWrite}
  drawMesh(mesh, vp, model, opts = {}) {
    const gl = this.gl, pr = this.solid, pal = this.palette;
    gl.useProgram(pr.p);
    const mvp = multiply(vp, model);
    const U = pr.uniforms;
    gl.uniformMatrix4fv(U.uMVP, false, mvp);
    gl.uniformMatrix4fv(U.uModel, false, model);
    gl.uniform3fv(U.uSun, this.sunDir);
    gl.uniform1f(U.uAmbient, pal.ambient);
    gl.uniform3fv(U.uCam, this.camPos);
    gl.uniform3fv(U.uFog, hexToRgb(pal.fog));
    gl.uniform1f(U.uFogNear, pal.fogNear); gl.uniform1f(U.uFogFar, pal.fogFar);
    gl.uniform1f(U.uAlpha, opts.alpha ?? 1);
    gl.uniform1f(U.uEmissive, opts.emissive ?? 0);
    const bind = (buf, loc, size) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    bind(mesh.pos, pr.attribs.aPos, 3);
    bind(mesh.norm, pr.attribs.aNorm, 3);
    bind(mesh.col, pr.attribs.aCol, 3);
    if (opts.noCull) gl.disable(gl.CULL_FACE);
    if ((opts.alpha ?? 1) < 1 || opts.additive) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, opts.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      if (opts.depthWrite === false) gl.depthMask(false);
    }
    if (mesh.indexed) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.idx);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
    } else gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    gl.disable(gl.BLEND); gl.depthMask(true); gl.enable(gl.CULL_FACE);
    gl.disableVertexAttribArray(pr.attribs.aPos);
    gl.disableVertexAttribArray(pr.attribs.aNorm);
    gl.disableVertexAttribArray(pr.attribs.aCol);
  }
  drawPoints(vp, pos, col, size, additive = false) {
    if (!pos.length) return;
    const gl = this.gl, pr = this.points;
    gl.useProgram(pr.p);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    const bind = (buf, data, loc, n) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0);
    };
    bind(this.dynBufs[0], pos, pr.attribs.aPos, 3);
    bind(this.dynBufs[1], col, pr.attribs.aCol, 4);
    bind(this.dynBufs[2], size, pr.attribs.aSize, 1);
    gl.uniformMatrix4fv(pr.uniforms.uVP, false, vp);
    gl.uniform1f(pr.uniforms.uScale, this.canvas.height * 0.9);
    gl.drawArrays(gl.POINTS, 0, pos.length / 3);
    gl.disable(gl.BLEND); gl.depthMask(true);
    for (const k of ['aPos', 'aCol', 'aSize']) gl.disableVertexAttribArray(pr.attribs[k]);
  }
  drawLines(vp, pos, col) {
    if (!pos.length) return;
    const gl = this.gl, pr = this.lines;
    gl.useProgram(pr.p);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dynBufs[0]);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(pr.attribs.aPos);
    gl.vertexAttribPointer(pr.attribs.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dynBufs[1]);
    gl.bufferData(gl.ARRAY_BUFFER, col, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(pr.attribs.aCol);
    gl.vertexAttribPointer(pr.attribs.aCol, 4, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(pr.uniforms.uVP, false, vp);
    gl.drawArrays(gl.LINES, 0, pos.length / 3);
    gl.disable(gl.BLEND); gl.depthMask(true);
    gl.disableVertexAttribArray(pr.attribs.aPos);
    gl.disableVertexAttribArray(pr.attribs.aCol);
  }
  // Billboard quads (clouds): verts = interleaved pos(3)+uv(2), built by caller.
  drawBillboards(vp, verts, tint) {
    if (!verts.length) return;
    const gl = this.gl, pr = this.tex, pal = this.palette;
    gl.useProgram(pr.p);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false); gl.disable(gl.CULL_FACE);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dynBufs[0]);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(pr.attribs.aPos);
    gl.vertexAttribPointer(pr.attribs.aPos, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(pr.attribs.aUV);
    gl.vertexAttribPointer(pr.attribs.aUV, 2, gl.FLOAT, false, 20, 12);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.cloudTex);
    gl.uniform1i(pr.uniforms.uTex, 0);
    gl.uniformMatrix4fv(pr.uniforms.uVP, false, vp);
    gl.uniform3fv(pr.uniforms.uTint, tint);
    gl.uniform3fv(pr.uniforms.uCam, this.camPos);
    gl.uniform3fv(pr.uniforms.uFog, hexToRgb(pal.fog));
    gl.uniform1f(pr.uniforms.uFogNear, pal.fogNear * 1.6);
    gl.uniform1f(pr.uniforms.uFogFar, pal.fogFar * 1.5);
    gl.drawArrays(gl.TRIANGLES, 0, verts.length / 5);
    gl.disable(gl.BLEND); gl.depthMask(true); gl.enable(gl.CULL_FACE);
    gl.disableVertexAttribArray(pr.attribs.aPos);
    gl.disableVertexAttribArray(pr.attribs.aUV);
  }
}
function multiply(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
    for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
