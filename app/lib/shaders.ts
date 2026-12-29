// Colours are blended in linear light. Media is read as plain sRGB values and converted here.
const COLOUR = /* glsl */`
vec3 toLinear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
vec3 toScreen(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
`

export const tileVertex = /* glsl */`
uniform vec2 uSize;
uniform float uRadius;
uniform float uBend;
out vec2 vUv;
void main() {
  vUv = uv;
  vec2 p = position.xy * uSize;
  float d = length(p);
  float a = d / uRadius;
  // Wrap the tile onto the inside of the ball. It flattens as it opens.
  vec3 bent = vec3(d > 0.0001 ? p * (sin(a) * uRadius / d) : p, uRadius * (1.0 - cos(a)));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(mix(vec3(p, 0.0), bent, uBend), 1.0);
}`

export const tileFragment = /* glsl */`
precision highp float;
uniform sampler2D uStill;
uniform sampler2D uVideo;
uniform float uStillReady;
uniform float uVideoMix;
uniform float uAlpha;
uniform float uDark;
in vec2 vUv;
layout(location = 0) out vec4 outColour;
${COLOUR}
void main() {
  // Pictures can have see-through parts, so everything is mixed with its alpha multiplied in.
  vec4 picture = texture(uStill, vUv);
  picture.rgb = toLinear(picture.rgb / max(picture.a, 0.001)) * picture.a;
  vec4 colour = mix(vec4(vec3(uDark > 0.5 ? 0.012 : 0.86), 1.0), picture, uStillReady);
  colour = mix(colour, vec4(toLinear(texture(uVideo, vUv).rgb), 1.0), uVideoMix);
  outColour = vec4(colour.rgb / max(colour.a, 0.001), colour.a * uAlpha);
}`

export const screenVertex = /* glsl */`
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`

// Where a pixel was, given the turn of the camera. Exact, because the camera only rotates.
const REPROJECT = /* glsl */`
uniform mat3 uTurn;
uniform vec2 uTan;
vec2 travel(vec2 uv) {
  vec3 was = uTurn * vec3((uv * 2.0 - 1.0) * uTan, -1.0);
  if (was.z > -0.05) return vec2(0.0);
  vec2 d = (was.xy / -was.z / uTan) * 0.5 + 0.5 - uv;
  float len = length(d);
  return len > 0.12 ? d * 0.12 / len : d;
}
float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`

// The ink left in the paper. It soaks outwards a little each frame while it dries.
export const inkFragment = /* glsl */`
precision highp float;
uniform sampler2D uPrevious;
uniform sampler2D uScene;
uniform vec2 uPixel;
uniform float uDry;
uniform float uSoak;
uniform float uGain;
uniform float uDark;
in vec2 vUv;
out vec4 outColour;
${REPROJECT}
void main() {
  vec3 wet = texture(uPrevious, vUv).rgb * 0.36;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7853982;
    wet += texture(uPrevious, vUv + vec2(cos(a), sin(a)) * uPixel * uSoak).rgb * 0.08;
  }
  wet *= uDry;
  if (uGain > 0.001) {
    vec2 stride = travel(vUv) / 8.0;
    float jitter = noise(gl_FragCoord.xy);
    vec3 ink = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      vec4 s = texture(uScene, vUv + stride * (float(i) + jitter));
      // On white paper, ink is what a tile takes away. On black, it is the tile's own color.
      ink += uDark > 0.5 ? s.rgb : clamp(vec3(s.a) - s.rgb, 0.0, 1.0);
    }
    wet = max(wet, ink / 8.0 * uGain);
  }
  outColour = vec4(wet, 1.0);
}`

export const finalFragment = /* glsl */`
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uInk;
uniform vec3 uPaper;
uniform float uInkMix;
uniform float uDark;
in vec2 vUv;
out vec4 outColour;
${COLOUR}
${REPROJECT}
void main() {
  vec2 v = travel(vUv);
  vec4 colour;
  if (length(v) < 0.0006) {
    colour = texture(uScene, vUv);
  } else {
    float jitter = noise(gl_FragCoord.xy) - 0.5;
    colour = vec4(0.0);
    for (int i = 0; i < 10; i++) colour += texture(uScene, vUv + v * ((float(i) + 0.5 + jitter) / 10.0 - 0.5));
    colour /= 10.0;
  }
  // Ink only shows on the paper between tiles, so the films themselves stay clean.
  vec3 ink = texture(uInk, vUv).rgb * uInkMix;
  vec3 paper = toLinear(uPaper) * (uDark > 0.5 ? vec3(1.0) : 1.0 - ink) + (uDark > 0.5 ? ink * 0.3 : vec3(0.0));
  outColour = vec4(toScreen(colour.rgb + paper * (1.0 - clamp(colour.a, 0.0, 1.0))), 1.0);
}`
