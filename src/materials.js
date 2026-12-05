import * as THREE from 'three';
import { CELL, HS } from './config.js';
import { makeRng } from './rng.js';

// Uniforms shared by every material; sky.js and main.js drive them.
export const U = {
  uTime: { value: 0 },
  uNight: { value: 1 },
  uLit: { value: 0.5 }, // fraction of windows lit
  uSkyRefl: { value: new THREE.Color(0x1c1238) },
  uWet: { value: 1 },
  uGlowGain: { value: 1 },
  uSpill: { value: 1 }, // neon light spilling onto the lowest storeys; 0 where there is no neon
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uGlint: { value: new THREE.Color(0, 0, 0) }, // the sun glittering on the water; black for none
  uPaint: { value: 1 }, // brightness of painted signs, which follow the daylight instead of glowing
  // Lanes painted on open ground, for a map that has them: a chart of where they run (see
  // village/build.js), the part of the world it covers (x, z, 1 / width, 1 / depth; all 0 for
  // no chart), and what each kind of lane is paved with.
  uLanes: { value: new THREE.DataTexture(new Uint8Array([255, 0, 0, 0]), 1, 1) },
  uLaneBox: { value: new THREE.Vector4(0, 0, 0, 0) },
  uPave: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
};
U.uLanes.value.needsUpdate = true;

// Window light, for each tint a facade can ask for: [most windows, the odd one out].
const WINDOW = [
  [[1.0, 0.72, 0.38], [1.0, 0.45, 0.22]], // 0 warm
  [[0.5, 0.78, 1.0], [0.9, 0.95, 1.0]], // 1 cool
  [[0.25, 1.0, 0.8], [1.0, 0.72, 0.38]], // 2 teal
  [[1.0, 0.35, 0.7], [0.5, 0.78, 1.0]], // 3 pink
  [[0.95, 0.93, 0.84], [0.74, 0.86, 0.98]], // 4 soft white
  [[1.0, 0.82, 0.42], [1.0, 0.62, 0.34]], // 5 warm yellow
  [[0.72, 0.92, 0.88], [0.95, 0.93, 0.84]], // 6 pale aqua
];
// Street light washing over the lowest storeys, for each zone a builder can be set to:
// two colours that drift into each other along the street, and a third that comes and goes.
// A paler, dimmer wash is a quieter street. Zone 0 is the island as a whole; the rest are
// its districts, in the order of PALETTE in city.js.
const SPILL = [
  [[1.0, 0.12, 0.5], [0.08, 0.7, 1.0], [1.0, 0.5, 0.12]], // 0 everywhere else: pink, cyan, orange
  [[0.08, 0.7, 1.0], [0.2, 0.42, 1.0], [0.85, 0.3, 0.9]], // 1 Downtown: cyan, blue, a little violet
  [[0.95, 0.16, 0.46], [0.9, 0.36, 0.16], [1.0, 0.6, 0.15]], // 2 Lantern Quarter: pink, red, gold
  [[0.34, 0.5, 0.42], [0.38, 0.48, 0.54], [0.46, 0.52, 0.5]], // 3 Misty Hollow: pale sage and blue-grey
  [[0.58, 0.4, 0.3], [0.56, 0.44, 0.32], [0.62, 0.38, 0.36]], // 4 Dawnside: peach and apricot
  [[0.3, 0.44, 0.48], [0.36, 0.42, 0.5], [0.34, 0.48, 0.46]], // 5 Stillwater: stone under grey-teal
  [[0.58, 0.44, 0.3], [0.48, 0.4, 0.32], [0.42, 0.45, 0.5]], // 6 Foundry District: pale amber and cold floodlight
  [[0.36, 0.42, 0.56], [0.46, 0.5, 0.58], [0.32, 0.44, 0.52]], // 7 Old Docks: navy and cold white
];
const vec3s = (name, list) => `const vec3 ${name}[${list.length}] = vec3[${list.length}](${list.map((c) => `vec3(${c.map((v) => v.toFixed(3)).join(', ')})`).join(', ')});`;

// The two tables are read once a corner, in the vertex shader, and handed on flat: looked up
// for every pixel they cost about 0.3 ms a frame.
const SOLID_PARS_V = /* glsl */ `
attribute vec2 aUv;
attribute vec3 aData;
varying vec2 vUvF;
flat varying vec3 vData;
flat varying vec3 vWin[2];
flat varying vec3 vSpill[3];
varying vec3 vWPos;
${vec3s('WINDOW', WINDOW.flat())}
${vec3s('SPILL', SPILL.flat())}
`;
// aData.z is the window tint + 8 x the zone.
const SOLID_MAIN_V = /* glsl */ `
vUvF = aUv; vData = aData; vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
int zone = int(aData.z * 0.125 + 0.01), tint = int(aData.z + 0.5) - zone * 8;
vWin[0] = WINDOW[tint * 2]; vWin[1] = WINDOW[tint * 2 + 1];
vSpill[0] = SPILL[zone * 3]; vSpill[1] = SPILL[zone * 3 + 1]; vSpill[2] = SPILL[zone * 3 + 2];
`;

const SOLID_PARS_F = /* glsl */ `
uniform float uTime;
uniform float uNight;
uniform float uLit;
uniform float uWet;
uniform float uSpill;
uniform vec3 uSkyRefl;
uniform vec3 uSunDir;
uniform vec3 uGlint;
uniform sampler2D uLanes;
uniform vec4 uLaneBox;
uniform vec3 uPave[4];
varying vec2 vUvF;
flat varying vec3 vData;
flat varying vec3 vWin[2];
flat varying vec3 vSpill[3];
varying vec3 vWPos;

float h21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

const SOLID_MAIN_F = /* glsl */ `
#include <emissivemap_fragment>
{
  float sType = vData.y;
  float sSeed = vData.x;
  vec2 fwUv = fwidth(vUvF);
  float fwW = fwidth(vWPos.x) + fwidth(vWPos.z);
  vec3 toCam = normalize(cameraPosition - vWPos);

  if (sType > 11.5 && sType < 12.5 && uLaneBox.z > 0.0) {
    // Open ground with lanes across it. The chart gives the distance to the nearest lane's
    // edge (red; half is the edge itself, 8 m from end to end) and which kind it is.
    vec4 lm = textureLod(uLanes, (vWPos.xz - uLaneBox.xy) * uLaneBox.zw, 0.0);
    float on = clamp(0.5 - (lm.r - 0.5) * 8.0 / max(fwW, 0.04), 0.0, 1.0);
    if (on > 0.0) {
      vec3 pave = lm.g > 0.5 ? uPave[1] : lm.b > 0.5 ? uPave[2] : lm.a > 0.5 ? uPave[3] : uPave[0];
      diffuseColor.rgb = mix(diffuseColor.rgb, pave, on);
      if (on > 0.5) sType = lm.g > 0.5 ? 13.0 : lm.b > 0.5 ? 15.0 : lm.a > 0.5 ? 14.0 : 11.0;
    }
  }

  if (sType > 0.5 && sType < 5.5) {
    // Procedural windows: one cell per window, lit or dark by hash.
    vec2 id = floor(vUvF);
    vec2 f = fract(vUvF);
    vec2 lo = vec2(0.22, 0.25);
    vec2 hi = vec2(0.78, 0.8);
    if (sType > 4.5) { lo = vec2(0.31, 0.27); hi = vec2(0.69, 0.75); }
    else if (sType > 3.5) { lo = vec2(0.28, 0.3); hi = vec2(0.72, 0.72); }
    else if (sType > 2.5) { lo = vec2(0.3, 0.0); hi = vec2(0.7, 1.0); id.y = floor(id.y / 3.0); }
    else if (sType > 1.5) { lo = vec2(0.0, 0.32); hi = vec2(1.0, 0.78); }
    vec2 aa = clamp(fwUv, 0.001, 0.5);
    float mask = smoothstep(lo.x - aa.x, lo.x + aa.x, f.x) * (1.0 - smoothstep(hi.x - aa.x, hi.x + aa.x, f.x))
               * smoothstep(lo.y - aa.y, lo.y + aa.y, f.y) * (1.0 - smoothstep(hi.y - aa.y, hi.y + aa.y, f.y));
    // Far away the cells are smaller than a pixel: fade to their average.
    float detail = 1.0 - smoothstep(0.35, 0.9, max(fwUv.x, fwUv.y));
    if (sType > 4.5) {
      // Cottage window: a painted frame round the glass and a cross of glazing bars.
      vec2 b0 = lo - vec2(0.05, 0.035), b1 = hi + vec2(0.05, 0.035);
      float outer = smoothstep(b0.x - aa.x, b0.x + aa.x, f.x) * (1.0 - smoothstep(b1.x - aa.x, b1.x + aa.x, f.x))
                  * smoothstep(b0.y - aa.y, b0.y + aa.y, f.y) * (1.0 - smoothstep(b1.y - aa.y, b1.y + aa.y, f.y));
      float bar = max(1.0 - smoothstep(0.014, 0.014 + aa.x, abs(f.x - 0.5)), 1.0 - smoothstep(0.012, 0.012 + aa.y, abs(f.y - 0.53)));
      float glass = mask * (1.0 - bar);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.58, 0.53), (outer - glass) * detail);
      mask = glass;
    }
    float r1 = h21(id + sSeed * 91.7);
    float r2 = h21(id * 1.31 + sSeed * 37.1 + 5.0);
    float floorBias = 0.3 + 1.4 * h21(vec2(id.y, sSeed * 57.0));
    float p = clamp(uLit * floorBias, 0.0, 0.95);
    float lit = step(1.0 - p, r1);
    vec3 wc = mix(vWin[0], vWin[1], step(0.72, r2));
    float inten = 0.45 + 0.9 * r2;
    float tv = step(0.97, r1) * step(sType, 4.5); // a television flickering in a flat; not in a cottage
    inten *= mix(1.0, 0.65 + 0.35 * sin(uTime * (6.0 + r2 * 9.0) + r2 * 40.0), tv);
    float area = (hi.x - lo.x) * (hi.y - lo.y);
    vec3 em = wc * inten * lit * mask;
    vec3 emAvg = vWin[0] * 0.9 * p * area;
    totalEmissiveRadiance += mix(emAvg, em, detail) * 1.15;
    totalEmissiveRadiance += uSkyRefl * 0.22 * mask * detail * (1.0 - lit);
    diffuseColor.rgb *= mix(1.0, 0.3, mask * detail);
  } else if (sType > 5.5 && sType < 6.5) {
    // Courses: roof tiles, planks, boards. Rows run along u; the joints are staggered row by row.
    float row = floor(vUvF.y);
    float r = h21(vec2(row, sSeed * 31.0 + 3.0));
    float detail = 1.0 - smoothstep(0.35, 0.9, max(fwUv.x, fwUv.y));
    float seam = max(step(0.88, fract(vUvF.y)), 0.6 * step(0.93, fract(vUvF.x + r * 5.0)));
    diffuseColor.rgb *= mix(1.0, (0.84 + 0.3 * r) * (1.0 - 0.3 * seam), detail);
  } else if (sType > 7.5 && sType < 8.5) {
    // Asphalt: puddles, a wet sheen at grazing angles, painted lane marks.
    vec2 c = mod(vWPos.xz + ${(CELL / 2).toFixed(1)}, ${CELL.toFixed(1)}) - ${(CELL / 2).toFixed(1)};
    vec2 ac = abs(c);
    float pn = vnoise(vWPos.xz * 0.3) * 0.65 + vnoise(vWPos.xz * 1.1) * 0.35;
    float puddle = smoothstep(0.5, 0.6, pn);
    diffuseColor.rgb *= mix(1.0, 0.5, puddle * uWet);
    float fres = pow(1.0 - clamp(toCam.y, 0.0, 1.0), 4.0);
    totalEmissiveRadiance += uSkyRefl * fres * (0.12 + 0.5 * puddle) * uWet;
    float hs = ${HS.toFixed(1)};
    float near = 1.0 - smoothstep(0.25, 0.7, fwW);
    float dashZ = step(ac.x, 0.18) * step(hs + 4.0, ac.y) * step(0.5, fract(vWPos.z / 6.0));
    float dashX = step(ac.y, 0.18) * step(hs + 4.0, ac.x) * step(0.5, fract(vWPos.x / 6.0));
    float cwZ = step(ac.x, hs - 1.0) * step(hs + 0.8, ac.y) * step(ac.y, hs + 3.4) * step(0.5, fract(c.x / 1.4));
    float cwX = step(ac.y, hs - 1.0) * step(hs + 0.8, ac.x) * step(ac.x, hs + 3.4) * step(0.5, fract(c.y / 1.4));
    totalEmissiveRadiance += vec3(1.0, 0.55, 0.15) * max(dashZ, dashX) * near * (0.12 + 0.3 * uNight);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3), max(cwZ, cwX) * 0.75 * near);
  } else if (sType > 8.5 && sType < 9.5) {
    // Pavement tiles.
    vec2 t = fract(vWPos.xz / 2.0);
    float line = min(step(0.955, t.x) + step(0.955, t.y), 1.0);
    diffuseColor.rgb *= 1.0 - 0.3 * line * (1.0 - smoothstep(0.1, 0.4, fwW));
    float fres = pow(1.0 - clamp(toCam.y, 0.0, 1.0), 4.0);
    totalEmissiveRadiance += uSkyRefl * fres * 0.14 * uWet;
  } else if (sType > 9.5 && sType < 10.5) {
    // Sea: dark, with slow ripples that catch the glow of the sky.
    // Slightly stretched one way, like wind on water.
    float n1 = vnoise(vWPos.xz * vec2(0.05, 0.11) + vec2(uTime * 0.04, uTime * 0.05));
    float n2 = vnoise(vWPos.xz * vec2(0.2, 0.42) - vec2(uTime * 0.07, uTime * 0.09));
    float rip = n1 * 0.6 + n2 * 0.4;
    float fres = pow(1.0 - clamp(toCam.y, 0.0, 1.0), 3.0);
    float near = 1.0 - smoothstep(0.3, 1.2, fwW);
    totalEmissiveRadiance += uSkyRefl * (0.08 + fres * (0.3 + 0.9 * smoothstep(0.45, 0.75, rip) * near));
    diffuseColor.rgb *= 0.7 + 0.6 * rip;
    // A low sun lays a path of glitter across the ripples.
    vec3 wn = normalize(vec3((n2 - 0.5) * 0.7 * near, 1.0, (n1 - 0.5) * 0.7 * near));
    float sg = pow(max(dot(reflect(-toCam, wn), uSunDir), 0.0), mix(60.0, 220.0, near));
    totalEmissiveRadiance += uGlint * sg * (0.35 + 0.65 * smoothstep(0.4, 0.7, rip));
  } else if (sType > 10.5 && sType < 11.5) {
    // Cobbles: small stones in staggered rows, each its own shade, darker in the joints.
    vec2 q = vWPos.xz / 0.5;
    q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 f = fract(q);
    float near = 1.0 - smoothstep(0.1, 0.45, fwW);
    float joint = smoothstep(0.0, 0.16, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
    diffuseColor.rgb *= mix(0.9, (0.74 + 0.4 * h21(floor(q))) * (0.5 + 0.5 * joint), near);
    float fres = pow(1.0 - clamp(toCam.y, 0.0, 1.0), 4.0);
    totalEmissiveRadiance += uSkyRefl * fres * 0.16 * uWet;
  } else if (sType > 11.5 && sType < 12.5) {
    // Open ground: grass, sand, rock and earth, mottled so wide slopes are not flat colour.
    float n = vnoise(vWPos.xz * 0.21) * 0.6 + vnoise(vWPos.xz * 1.3) * 0.4;
    diffuseColor.rgb *= 0.8 + 0.4 * n;
  } else if (sType > 12.5 && sType < 13.5) {
    // Steps, drawn on a slope: every fifth of a metre of height is one step, its riser in shadow
    // and its tread worn pale. Level ground of this kind is a landing, and plain.
    float sy = vWPos.y / 0.2;
    float fy = fwidth(sy);
    float up = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
    float steep = 1.0 - smoothstep(0.985, 0.998, up);
    float riser = 1.0 - smoothstep(0.3, 0.3 + clamp(fy, 0.03, 0.5), fract(sy));
    float near = 1.0 - smoothstep(0.45, 1.1, fy);
    diffuseColor.rgb *= mix(0.9, mix(1.08, 0.5, riser), steep * near);
    diffuseColor.rgb *= 0.9 + 0.2 * h21(floor(vec2(sy, dot(vWPos.xz, vec2(0.71, 0.71)) / 0.8)));
    float fres = pow(1.0 - clamp(toCam.y, 0.0, 1.0), 4.0);
    totalEmissiveRadiance += uSkyRefl * fres * 0.12 * uWet;
  } else if (sType > 13.5 && sType < 14.5) {
    // A boardwalk: planks laid across it, each its own shade.
    float px = vWPos.x / 0.26;
    float near = 1.0 - smoothstep(0.35, 0.9, fwidth(px));
    diffuseColor.rgb *= mix(1.0, (0.82 + 0.34 * h21(vec2(floor(px), 7.0))) * (1.0 - 0.4 * step(0.9, fract(px))), near);
  }

  // Neon spill: the first storeys are bathed in coloured street light.
  float gy = exp(-max(vWPos.y, 0.0) / 9.0);
  float gm = 0.5 + 0.5 * sin(vWPos.x * 0.021 + vWPos.z * 0.017);
  float gm2 = 0.5 + 0.5 * sin(vWPos.x * 0.013 - vWPos.z * 0.023 + 2.0);
  vec3 gcol = mix(vSpill[0], vSpill[1], gm);
  gcol = mix(gcol, vSpill[2], gm2 * 0.5);
  totalEmissiveRadiance += diffuseColor.rgb * gcol * gy * (0.4 + 2.6 * uNight) * uSpill;
}
`;

export function makeSolidMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + SOLID_PARS_V)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + SOLID_MAIN_V);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SOLID_PARS_F)
      .replace('#include <emissivemap_fragment>', SOLID_MAIN_F);
  };
  return m;
}

export function makeGlowMaterial(atlas) {
  const m = new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aFx;
        uniform float uTime;
        varying float vFx;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float fxv = 1.0;
        if (aFx < -0.5) {
          fxv = -1.0; // painted, not lit: see the fragment shader
        } else if (aFx > 1.5) {
          fxv = 0.12 + 0.88 * step(0.55, fract(uTime * 0.55 + aFx));
        } else if (aFx > 0.0) {
          float ft = uTime * 13.0 + aFx * 100.0;
          float fn = sin(ft) * sin(ft * 0.37 + aFx * 7.0) * sin(ft * 0.13);
          fxv = fn > 0.5 ? 0.3 : 1.0;
        }
        vFx = fxv;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uGlowGain;
        uniform float uPaint;
        varying float vFx;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= vFx < 0.0 ? uPaint : vFx * uGlowGain;`)
      // Lights cut through the haze further than walls do.
      .replace('#include <fog_fragment>', `
        #ifdef USE_FOG
          float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, pow(fogFactor, 1.7));
        #endif`);
  };
  return m;
}

// Additive light shafts (lighthouse beam). Brightness comes from vertex colours.
export function makeBeamMaterial() {
  const m = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <fog_fragment>', `
      #ifdef USE_FOG
        gl_FragColor.rgb *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth * 0.35);
      #endif`);
  };
  return m;
}

export function makeDecalMaterial() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.35, '#8a8a8a');
  g.addColorStop(0.7, '#2a2a2a');
  g.addColorStop(1, '#000000');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshBasicMaterial({
    map: tex, vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= (0.25 + 0.75 * uNight) * 0.4;`)
      // Additive: fade to black in fog instead of toward the fog colour.
      .replace('#include <fog_fragment>', `
        #ifdef USE_FOG
          gl_FragColor.rgb *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
        #endif`);
  };
  return m;
}

// ---------------------------------------------------------------------------
// Sign atlas: pixel-art shop signs drawn at low resolution on a canvas, in white
// and grey. Each sign takes its colour from its quad's vertex colour, so a word can
// be lit in any colour. Top half: horizontal signs (128x64). Bottom half: a row of
// vertical signs (32x128), and a white block for plain glowing boxes.

const H_WORDS = [
  'NOODLES', 'HOTEL', 'ARCADE', 'DINER', 'KARAOKE', 'BAKERY', 'SYNTH', 'TAVERN',
  'LAUNDRY', 'PHARMACY', 'BOOKS', 'FLORIST', 'GROCER', 'BARBER', 'CLINIC', 'PIZZA',
  'TAILOR', 'VIDEO', 'TEA ROOM',
];
const V_WORDS = ['BAR', 'HOTEL', 'RAMEN', 'CAFE', '24H', 'SUSHI', 'JAZZ', 'ZEN', 'KOI', 'NEON', 'TEA', 'TAXI', 'OPEN', 'SAUNA', 'DATA', 'BOOKS', 'PIZZA'];
const AW = 1024, AH = 512;
const hAt = (i) => [(i % 8) * 128, Math.floor(i / 8) * 64];
const vAt = (i) => [i * 32, 256];
const uvOf = ([x, y], w, h) => [x / AW, 1 - (y + h) / AH, (x + w) / AW, 1 - y / AH];

// Where each word sits, by word. The layout is fixed, so this is known before it is drawn.
export const SIGN_H = Object.fromEntries(H_WORDS.map((w, i) => [w, uvOf(hAt(i), 128, 64)]));
export const SIGN_V = Object.fromEntries(V_WORDS.map((w, i) => [w, uvOf(vAt(i), 32, 128)]));
// The middle of the white block. The village's atlas (village/signs.js) is half the size
// and has its white block at the same place in uv, so this works for both.
export const WHITE_UV = [(960 + 32) / AW, 1 - (256 + 128) / AH];

export function makeSignAtlas() {
  const W = AW, H = AH;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const tmp = document.createElement('canvas');
  const tctx = tmp.getContext('2d', { willReadFrequently: true });
  const rng = makeRng(4242);
  const FONT = '"Arial Black", "DejaVu Sans", Impact, Arial, sans-serif';
  // Lit parts are white, the dark letters of an inverted sign near black, and the
  // board behind the letters a dim grey: tinted, it is the colour at a tenth.
  const INK = '#0a0a0a', BOARD = '#1a1a1a', FAINT = '#999999';

  // Draw text, then threshold alpha so the edges are hard pixels.
  function stamp(draw, w, h, color, x, y) {
    tmp.width = w; tmp.height = h;
    tctx.clearRect(0, 0, w, h);
    tctx.fillStyle = '#fff';
    tctx.textAlign = 'center';
    tctx.textBaseline = 'middle';
    draw(tctx);
    const img = tctx.getImageData(0, 0, w, h);
    const d = img.data;
    const css = parseInt(color.slice(1), 16);
    const cr = (css >> 16) & 255, cg = (css >> 8) & 255, cb = css & 255;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 100) { d[i] = cr; d[i + 1] = cg; d[i + 2] = cb; d[i + 3] = 255; } else d[i + 3] = 0;
    }
    tctx.putImageData(img, 0, 0);
    ctx.drawImage(tmp, x, y);
  }

  function fitFont(c, text, maxW, start) {
    let size = start;
    do { c.font = `900 ${size}px ${FONT}`; size -= 1; } while (c.measureText(text).width > maxW && size > 6);
  }

  // A row of made-up glyphs: random 5x7 patterns, mirrored left to right.
  function glyphRow(x, y, n, px, color) {
    ctx.fillStyle = color;
    for (let k = 0; k < n; k++) {
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < 3; gx++) {
          if (rng() < 0.5) {
            ctx.fillRect(x + k * px * 7 + gx * px, y + gy * px, px, px);
            ctx.fillRect(x + k * px * 7 + (4 - gx) * px, y + gy * px, px, px);
          }
        }
      }
    }
  }

  H_WORDS.forEach((word, i) => {
    const [x, y] = hAt(i);
    const inverted = i % 3 === 2, fg = inverted ? INK : '#ffffff';
    ctx.fillStyle = inverted ? '#fff' : BOARD;
    ctx.fillRect(x, y, 128, 64);
    ctx.fillStyle = fg;
    ctx.fillRect(x + 2, y + 2, 124, 2); ctx.fillRect(x + 2, y + 60, 124, 2);
    ctx.fillRect(x + 2, y + 2, 2, 60); ctx.fillRect(x + 124, y + 2, 2, 60);
    stamp((c) => { fitFont(c, word, 108, 34); c.fillText(word, 64, 22); }, 128, 42, fg, x, y + 4);
    glyphRow(x + 22, y + 44, 6, 2, inverted ? INK : FAINT);
  });

  V_WORDS.forEach((word, i) => {
    const [x, y] = vAt(i);
    const inverted = i % 4 === 3, fg = inverted ? INK : '#ffffff';
    ctx.fillStyle = inverted ? '#fff' : BOARD;
    ctx.fillRect(x, y, 32, 128);
    ctx.fillStyle = fg;
    ctx.fillRect(x + 1, y + 1, 30, 1); ctx.fillRect(x + 1, y + 126, 30, 1);
    ctx.fillRect(x + 1, y + 1, 1, 126); ctx.fillRect(x + 30, y + 1, 1, 126);
    const lh = 120 / word.length;
    stamp((c) => {
      c.font = `900 ${Math.floor(Math.min(26, lh * 0.95))}px ${FONT}`;
      for (let k = 0; k < word.length; k++) c.fillText(word[k], 16, 4 + lh * (k + 0.5));
    }, 32, 128, fg, x, y);
  });

  ctx.fillStyle = '#fff';
  ctx.fillRect(960, 256, 64, 256);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  return tex;
}
