/*
 * Wallpapers that move, each a small program for the graphics card. They get
 * the size, the time in seconds, and whether the app is dark (1) or light (0).
 */
const common = `
precision highp float;
uniform vec2 size;
uniform float time;
uniform float dark;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float cloud(vec2 p) {
  float sum = 0.0, part = 0.5;
  for (int i = 0; i < 4; i++) { sum += part * noise(p); p = p * 2.03 + 7.1; part *= 0.5; }
  return sum;
}
/* 1 below a line, softened over one pixel. */
float under(float y, float line) {
  return smoothstep(1.2, -0.2, (y - line) * size.y);
}
float stars(vec2 at, float cell, float amount) {
  vec2 p = at / cell, i = floor(p);
  float lot = hash(i);
  if (lot > amount) return 0.0;
  vec2 spot = 0.2 + 0.6 * vec2(hash(i + 3.7), hash(i + 9.1));
  float blink = 0.6 + 0.4 * sin(time * (0.4 + 1.4 * hash(i + 5.5)) + 40.0 * lot);
  return smoothstep(1.5, 0.2, length(fract(p) - spot) * cell) * blink;
}
`;

/** Curtains of light over quiet mountains; pastel when the app is light. */
const aurora = `
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  float wide = size.x / size.y;
  float x = uv.x * wide;
  vec3 night = mix(vec3(0.05, 0.16, 0.25), vec3(0.015, 0.025, 0.09), smoothstep(0.1, 0.9, uv.y));
  vec3 day = mix(vec3(0.98, 0.94, 0.96), vec3(0.80, 0.89, 0.99), smoothstep(0.1, 0.95, uv.y));
  vec3 color = mix(day, night, dark);
  color += dark * stars(gl_FragCoord.xy, 34.0, 0.32) * smoothstep(0.25, 0.7, uv.y) * 0.7;
  for (int i = 0; i < 4; i++) {
    float n = float(i);
    float drift = time * (0.018 + 0.006 * n);
    float bend = cloud(vec2(x * 1.1 + n * 5.3 - drift, time * 0.03 + n)) - 0.47;
    float foot = 0.43 + 0.1 * n + 0.42 * bend;
    float up = uv.y - foot;
    float rays = 0.45 + 0.9 * noise(vec2((x + bend * 1.6) * (9.0 + 3.0 * n) + time * 0.09, time * 0.13 + n * 9.0));
    float place = smoothstep(0.25, 0.72, cloud(vec2(x * 0.8 - drift * 1.7 + n * 11.0, time * 0.02)));
    float light = smoothstep(-0.05, 0.03, up) * exp(-max(up, 0.0) * (4.2 + n)) * rays * place;
    vec3 low = mix(vec3(0.10, 0.95, 0.62), vec3(0.15, 0.72, 0.95), n / 3.0);
    vec3 high = mix(vec3(0.42, 0.25, 0.95), vec3(0.85, 0.28, 0.75), n / 3.0);
    vec3 glow = mix(low, high, smoothstep(0.02, 0.34, up));
    color = mix(mix(color, mix(glow, vec3(1.0), 0.28), min(light * 0.75, 0.8)), color + glow * light * 0.85, dark);
  }
  float far = 0.17 + 0.16 * (cloud(vec2(x * 1.7 + 3.0, 1.0)) - 0.4);
  float near = 0.08 + 0.17 * (cloud(vec2(x * 1.3 + 20.0, 4.0)) - 0.35);
  color = mix(color, mix(vec3(0.66, 0.73, 0.87), vec3(0.03, 0.09, 0.15), dark), under(uv.y, far));
  color = mix(color, mix(vec3(0.50, 0.58, 0.77), vec3(0.012, 0.03, 0.06), dark), under(uv.y, near));
  color += (hash(gl_FragCoord.xy) - 0.5) / 200.0;
  gl_FragColor = vec4(color, 1.0);
}
`;

const waves = `
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  float x = uv.x;
  vec3 color = mix(vec3(0.83, 0.93, 1.0), vec3(0.93, 0.97, 1.0), uv.y);
  for (int i = 0; i < 9; i++) {
    float n = float(i), k = n / 8.0;
    float line = 0.78 - 0.085 * n
      + (0.075 - 0.03 * k) * sin(x * (3.1 + 0.25 * n) + n * 0.72 + time * (0.10 + 0.012 * n))
      + 0.035 * sin(x * 6.3 - n * 1.1 - time * 0.13)
      + 0.07 * (x - 0.5) * (1.0 - k);
    float above = uv.y - line;
    color *= 1.0 - 0.26 * exp(-max(above, 0.0) * 42.0) * step(0.0, above);
    vec3 left = mix(vec3(0.50, 0.78, 1.0), vec3(0.05, 0.10, 0.45), k);
    vec3 right = mix(vec3(0.24, 0.52, 0.94), vec3(0.04, 0.07, 0.30), k);
    color = mix(color, mix(left, right, x) * (1.0 + 0.5 * above), under(uv.y, line));
  }
  color += (hash(gl_FragCoord.xy) - 0.5) / 200.0;
  gl_FragColor = vec4(color, 1.0);
}
`;

const dawn = `
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  vec2 p = uv + 0.06 * vec2(sin(uv.y * 5.0 + time * 0.11), cos(uv.x * 4.0 - time * 0.09));
  vec3 sum = vec3(1.0, 0.84, 0.74) * 0.12;
  float weight = 0.12;
  for (int i = 0; i < 6; i++) {
    float n = float(i);
    vec2 at = 0.5 + 0.48 * vec2(sin(time * (0.050 + 0.007 * n) + n * 2.1), cos(time * (0.042 + 0.008 * n) + n * 1.3));
    float w = exp(-dot(p - at, p - at) * 7.0);
    vec3 tint = i == 0 ? vec3(1.0, 0.80, 0.58) : i == 1 ? vec3(1.0, 0.62, 0.67)
      : i == 2 ? vec3(0.76, 0.62, 0.95) : i == 3 ? vec3(0.62, 0.75, 1.0)
      : i == 4 ? vec3(0.98, 0.93, 0.90) : vec3(1.0, 0.72, 0.60);
    sum += tint * w;
    weight += w;
  }
  vec3 color = sum / weight + (hash(gl_FragCoord.xy) - 0.5) / 200.0;
  gl_FragColor = vec4(color, 1.0);
}
`;

const night = `
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  float wide = size.x / size.y;
  vec2 p = vec2(uv.x * wide, uv.y);
  vec3 color = mix(vec3(0.24, 0.22, 0.48), vec3(0.03, 0.05, 0.15), smoothstep(0.12, 0.95, uv.y));
  color += vec3(0.9, 0.92, 1.0) * (stars(gl_FragCoord.xy, 26.0, 0.30) + 0.6 * stars(gl_FragCoord.xy + 400.0, 15.0, 0.22)) * smoothstep(0.15, 0.5, uv.y);
  /* A shooting star now and then. */
  float turn = floor(time / 11.0), since = fract(time / 11.0) * 11.0;
  vec2 from = vec2(wide * (0.15 + 0.6 * hash(vec2(turn, 1.0))), 0.72 + 0.23 * hash(vec2(turn, 2.0)));
  vec2 way = normalize(vec2(1.0, -0.42));
  vec2 to = p - from - way * since * 0.75;
  float along = dot(to, way), side = abs(dot(to, vec2(-way.y, way.x)));
  color += step(since, 1.1) * sin(min(since / 1.1, 1.0) * 3.1416) * step(along, 0.0) * exp(along * 11.0) * smoothstep(0.0022, 0.0, side);
  vec2 moon = p - vec2(wide * 0.74, 0.74);
  float away = length(moon);
  color += vec3(0.50, 0.52, 0.80) * 0.6 * exp(-away * 6.5) * (0.94 + 0.06 * sin(time * 0.3));
  vec3 face = vec3(0.95, 0.94, 1.0) - 0.10 * smoothstep(0.45, 0.7, cloud(moon * 26.0 + 5.0));
  color = mix(color, face, smoothstep(0.0735, 0.072, away));
  float mist = cloud(vec2(p.x * 1.6 - time * 0.022, uv.y * 5.0)) * smoothstep(0.75, 0.3, uv.y);
  color = mix(color, vec3(0.36, 0.34, 0.62), smoothstep(0.4, 0.9, mist) * 0.5);
  color = mix(color, vec3(0.13, 0.12, 0.31), under(uv.y, 0.24 + 0.06 * sin(uv.x * 5.0 + 3.6)));
  color = mix(color, vec3(0.06, 0.06, 0.18), under(uv.y, 0.17 + 0.07 * sin(uv.x * 4.6 + 0.6)));
  color += (hash(gl_FragCoord.xy) - 0.5) / 200.0;
  gl_FragColor = vec4(color, 1.0);
}
`;

export const liveScenes: Partial<Record<string, string>> = {
  aurora: common + aurora,
  waves: common + waves,
  dawn: common + dawn,
  night: common + night,
};
