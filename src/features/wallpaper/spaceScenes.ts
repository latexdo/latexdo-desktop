/* Mars, Neptune and the planets around the sun; liveScenes puts them to use. */

const globeStart = `
uniform vec2 below;
uniform vec3 sun;
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  float wide = size.x / size.y;
  float radius = 0.56;
  vec2 q = (vec2(uv.x * wide, uv.y) - vec2(0.58 * wide, 0.36)) / radius;
  float d = length(q);
  q = mat2(0.94, 0.34, -0.34, 0.94) * q;
  vec3 color = mix(pale, vec3(0.008, 0.010, 0.026), dark);
  color += dark * (stars(gl_FragCoord.xy, 30.0, 0.28) + 0.5 * stars(gl_FragCoord.xy + 300.0, 17.0, 0.2)) * 0.8;

  /* One sways a little to the side and back, over what is really lit. */
  float lon = below.x + 0.45 * sin(time * 0.012);
  vec3 front = vec3(cos(below.y) * cos(lon), cos(below.y) * sin(lon), sin(below.y));
  vec3 east = vec3(-sin(lon), cos(lon), 0.0);
  vec3 north = cross(front, east);
  vec3 rim = (q.x * east + q.y * north) / max(d, 0.001);
  float sunny = smoothstep(-0.35, 0.65, dot(rim, sun));
  float halo = exp(-max(d - 1.0, 0.0) * thin) * (0.06 + 0.94 * sunny);
  color = mix(mix(color, air, halo * 0.5), color + air * halo * 0.6, dark);
  if (d < 1.0) {
    float z = sqrt(1.0 - d * d);
    vec3 spot = q.x * east + q.y * north + z * front;
    float light = mix(0.55 + 0.45 * z, dot(spot, sun), dark);
    float day = smoothstep(-0.08, 0.20, light);
`;
const globeEnd = `
    vec3 globe = ground * (0.025 + day * (0.10 + 1.05 * max(light, 0.0)));
    globe += air * pow(1.0 - z, 3.0) * (0.02 + 0.55 * day);
    globe = mix(mix(globe, pale, 0.30), globe, dark);
    color = mix(color, globe, smoothstep(0.0, 2.0, (1.0 - d) * radius * size.y));
  }
  color += (hash(gl_FragCoord.xy) - 0.5) / 200.0;
  gl_FragColor = vec4(color, 1.0);
}
`;

/** Its real ground, with the side in the sun that is in the sun now. */
export const marsProgram = `
uniform sampler2D surface;
uniform float ready;
const vec3 air = vec3(0.95, 0.56, 0.36);
const vec3 pale = vec3(0.96, 0.90, 0.87);
const float thin = 26.0;
${globeStart}
    vec2 map = vec2(atan(spot.y, spot.x) / 6.2831853 + 0.5, 0.5 - asin(clamp(spot.z, -1.0, 1.0)) / 3.1415927);
    vec3 ground = mix(vec3(0.45, 0.24, 0.14), texture2D(surface, map).rgb, ready);
    ground = pow(ground, vec3(1.12)) * 1.12;
    float dust = cloud(spot.xy * 2.6 + spot.z * 2.0 + time * 0.006);
    ground = mix(ground, vec3(0.86, 0.60, 0.42), 0.22 * smoothstep(0.5, 0.8, dust));
${globeEnd}`;

/** No spacecraft ever mapped all of it: blue bands, a dark storm, white ice. */
export const neptuneProgram = `
const vec3 air = vec3(0.35, 0.62, 1.0);
const vec3 pale = vec3(0.85, 0.90, 0.98);
const float thin = 17.0;
${globeStart}
    float across = atan(spot.y, spot.x) - time * 0.008;
    float up = asin(clamp(spot.z, -1.0, 1.0));
    vec2 round = vec2(cos(across), sin(across)) * cos(up);
    float wave = cloud(vec2(round.x * 2.0 + round.y * 1.4, up * 5.0));
    float band = 0.5 + 0.5 * sin(up * 15.0 + wave * 2.6);
    vec3 ground = mix(vec3(0.11, 0.27, 0.72), vec3(0.25, 0.50, 0.93), 0.30 + 0.42 * band * wave + 0.25 * wave);
    ground = mix(ground, vec3(0.16, 0.32, 0.72), smoothstep(0.9, 1.4, abs(up)));
    vec2 storm = vec2(sin((across - below.x + 0.35) * 0.5) * 2.0, (up + 0.36) * 1.9);
    float eye = length(storm);
    ground *= 1.0 - 0.45 * smoothstep(0.30, 0.16, eye + 0.05 * wave);
    float ice = cloud(vec2(round.x * 4.0 - round.y * 3.0, up * 26.0 + wave * 3.0));
    float belt = exp(-pow((up + 0.55) / 0.10, 2.0)) + 0.7 * exp(-pow((up - 0.42) / 0.09, 2.0));
    ground = mix(ground, vec3(0.93, 0.97, 1.0), 0.75 * belt * smoothstep(0.52, 0.76, ice));
${globeEnd}`;

/*
 * The nine around the sun, each in its real direction and on its real oval.
 * To see them all, the far ones are drawn nearer and all of them larger.
 */
export const planetsProgram = `
uniform vec4 paths[9];
uniform vec4 globes[9];
const float lean = 0.42;
float near(float r) { return log(1.0 + r / 0.3) / 5.11; }
vec3 tint(float n) {
  if (n < 0.5) return vec3(0.66, 0.60, 0.55);
  if (n < 1.5) return vec3(0.95, 0.80, 0.52);
  if (n < 2.5) return vec3(0.25, 0.52, 0.95);
  if (n < 3.5) return vec3(0.88, 0.40, 0.22);
  if (n < 4.5) return vec3(0.86, 0.70, 0.54);
  if (n < 5.5) return vec3(0.93, 0.81, 0.57);
  if (n < 6.5) return vec3(0.60, 0.88, 0.92);
  if (n < 7.5) return vec3(0.27, 0.45, 0.97);
  return vec3(0.80, 0.69, 0.60);
}
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  float wide = size.x / size.y;
  float reach = min(0.485 * wide, 1.02);
  vec2 p = (vec2(uv.x * wide, uv.y) - vec2(0.5 * wide, 0.49)) / reach;
  float pixel = 1.0 / (reach * size.y);

  vec3 color = mix(vec3(0.88, 0.90, 0.96), vec3(0.008, 0.011, 0.030), dark);
  color += dark * (stars(gl_FragCoord.xy, 30.0, 0.26) + 0.5 * stars(gl_FragCoord.xy + 300.0, 15.0, 0.22)) * 0.7;
  float way = p.y - 0.62 * p.x - 0.12;
  float milk = exp(-way * way * 9.0) * cloud(p * 3.0 + 4.0) * (0.5 + cloud(p * 9.0));
  color += dark * mix(vec3(0.10, 0.12, 0.26), vec3(0.26, 0.19, 0.24), cloud(p * 2.0)) * milk * 0.75;

  p = mat2(0.99, 0.14, -0.14, 0.99) * p;
  /* One goes slowly around it all; the planets stay where they are. */
  float walk = time * 0.008;
  vec2 flat_ = vec2(p.x, p.y / lean);
  float rho = max(length(flat_), 0.0001);
  float angle = atan(flat_.y, flat_.x) - walk;
  float steep = length(vec2(flat_.x, flat_.y / lean)) / rho;

  vec2 cell = vec2((angle + time * 0.004) * 70.0, rho * 150.0);
  vec2 lot = floor(cell);
  vec2 lies = 0.25 + 0.5 * vec2(hash(lot + 2.3), hash(lot + 7.9));
  float rocks = step(0.62, hash(lot + 0.5)) * hash(lot + 4.4) * smoothstep(0.25, 0.05, length(fract(cell) - lies));
  color = mix(color, mix(vec3(0.45, 0.45, 0.52), vec3(0.62, 0.56, 0.50), dark), rocks * 0.9 * smoothstep(0.405, 0.435, rho) * smoothstep(0.505, 0.475, rho));

  for (int i = 0; i < 9; i++) {
    vec4 path = paths[i];
    float r = path.x * (1.0 - path.y * path.y) / (1.0 + path.y * cos(angle - path.z));
    float off = abs(rho - near(r)) / steep / pixel;
    float behind = fract((globes[i].x - angle) / 6.2831853);
    vec3 ink = mix(tint(float(i)) * 0.50, tint(float(i)), dark);
    color = mix(color, ink, smoothstep(1.5, 0.3, off) * (mix(0.34, 0.20, dark) + 0.62 * exp(-behind * 4.5)));
  }

  float away = length(p);
  float flame = cloud(vec2(atan(p.y, abs(p.x)) * 3.0, away * 14.0 - time * 0.12));
  color += mix(vec3(0.10, -0.06, -0.38), vec3(1.0, 0.62, 0.24), dark) * (exp(-away * 13.0) * (0.55 + 0.5 * flame) + 0.10 * exp(-away * 3.5));
  float heat = cloud(p * 60.0 + time * 0.05);
  color = mix(color, mix(vec3(1.0, 0.72, 0.28), vec3(1.0, 0.96, 0.80), mix(0.0, 0.35, dark) + heat * 0.8), smoothstep(0.047 + pixel, 0.047 - pixel, away));

  for (int i = 0; i < 9; i++) {
    float n = float(i), big = paths[i].w;
    float where = globes[i].x + walk;
    vec2 spot = globes[i].y * vec2(cos(where), sin(where));
    vec2 q = (p - vec2(spot.x, spot.y * lean)) / big;
    float d = length(q);
    if (d > 3.0) continue;
    vec3 sunward = -normalize(vec3(spot.x, spot.y * lean, -spot.y * 0.907));
    float edge = pixel / big;
    vec3 skin = tint(n);
    color += dark * skin * 0.22 * exp(-max(d - 1.0, 0.0) * 3.2);
    vec4 ring = vec4(0.0);
    if (n > 4.5 && n < 5.5) {
      float w = length(vec2(q.x + 0.25 * q.y, q.y / 0.36));
      float gap = 1.0 - 0.8 * smoothstep(0.07, 0.02, abs(w - 1.92));
      ring = vec4(mix(vec3(0.66, 0.55, 0.40), vec3(0.96, 0.87, 0.68), 0.5 + 0.5 * sin(w * 22.0)), smoothstep(1.28, 1.34, w) * smoothstep(2.28, 2.20, w) * gap * 0.9);
      color = mix(color, ring.rgb, ring.a);
    }
    if (d < 1.0 + edge) {
      vec3 ball = vec3(q, sqrt(max(0.0, 1.0 - d * d)));
      if (n > 3.5 && n < 5.5) skin *= 0.80 + 0.26 * sin(q.y * 11.0 + 1.5 * noise(q * 3.0)) * (n < 4.5 ? 1.0 : 0.45);
      if (n > 3.5 && n < 4.5) skin = mix(skin, vec3(0.80, 0.34, 0.20), smoothstep(0.24, 0.14, length((q - vec2(0.32, -0.30)) * vec2(0.7, 1.2))));
      if (n > 1.5 && n < 2.5) {
        skin = mix(skin, vec3(0.32, 0.58, 0.30), smoothstep(0.50, 0.58, cloud(q * 1.7 + vec2(time * 0.02, 3.0))));
        skin = mix(skin, vec3(1.0), 0.8 * smoothstep(0.52, 0.70, cloud(q * vec2(2.0, 3.6) + vec2(time * 0.03, 9.0))));
      }
      if (n < 0.5 || (n > 2.5 && n < 3.5) || n > 7.5) skin *= 0.72 + 0.55 * cloud(q * 2.4 + n);
      float lit = smoothstep(-0.15, 0.75, dot(ball, sunward));
      skin *= mix(0.50, 0.16, dark) + mix(0.55, 1.0, dark) * lit;
      color = mix(color, skin, smoothstep(1.0 + edge, 1.0 - edge, d));
    }
    if (q.y < 0.0) color = mix(color, ring.rgb, ring.a);
  }
  color += (hash(gl_FragCoord.xy) - 0.5) / 200.0;
  gl_FragColor = vec4(color, 1.0);
}
`;
