/*
 * Wallpapers that move, each a small program for the graphics card. They get
 * the size, the time in seconds, and whether the app is dark (1) or light (0).
 *
 * The pictures of the Earth are Blue Marble and Black Marble by NASA, which are
 * in the public domain; so is that of Mars, by the Viking orbiters (NASA, USGS).
 */
import earthByDay from "./earth/day.webp";
import earthByNight from "./earth/night.webp";
import marsSurface from "./mars/surface.webp";
import { mars, neptune, noonOn, orbits, planetAt } from "./planets";
import { marsProgram, neptuneProgram, planetsProgram } from "./spaceScenes";
import { isDeepNight, moonAt, sunAt, sunOverhead, type Place } from "./sky";

const common = `
precision highp float;
uniform vec2 size;
uniform float time;
uniform float dark;
/* Pixels of the screen in one of the page. */
uniform float ratio;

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
/* A map of a globe. Read in two ways, so that no line shows where its ends meet. */
vec3 onGlobe(sampler2D map, vec3 spot) {
  float lon = atan(spot.y, spot.x) / 6.2831853;
  float down = 0.5 - asin(clamp(spot.z, -1.0, 1.0)) / 3.1415927;
  vec3 front = texture2D(map, vec2(lon + 0.5, down)).rgb;
  vec3 back = texture2D(map, vec2(fract(lon) + 0.5, down)).rgb;
  return abs(lon) < 0.25 ? front : back;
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
  color += dark * stars(gl_FragCoord.xy / ratio, 34.0, 0.32) * smoothstep(0.25, 0.7, uv.y) * 0.7;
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
  color += vec3(0.9, 0.92, 1.0) * (stars(gl_FragCoord.xy / ratio, 26.0, 0.30) + 0.6 * stars(gl_FragCoord.xy / ratio + 400.0, 15.0, 0.22)) * smoothstep(0.15, 0.5, uv.y);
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
  color = mix(color, face, smoothstep(0.073 + 1.2 / size.y, 0.073 - 1.2 / size.y, away));
  float mist = cloud(vec2(p.x * 1.6 - time * 0.022, uv.y * 5.0)) * smoothstep(0.75, 0.3, uv.y);
  color = mix(color, vec3(0.36, 0.34, 0.62), smoothstep(0.4, 0.9, mist) * 0.5);
  color = mix(color, vec3(0.13, 0.12, 0.31), under(uv.y, 0.24 + 0.06 * sin(uv.x * 5.0 + 3.6)));
  color = mix(color, vec3(0.06, 0.06, 0.18), under(uv.y, 0.17 + 0.07 * sin(uv.x * 4.6 + 0.6)));
  color += (hash(gl_FragCoord.xy) - 0.5) / 200.0;
  gl_FragColor = vec4(color, 1.0);
}
`;

/** The sky of now: the sun where it is, dusk and dawn, the moon as it is. */
const sky = `
uniform vec3 sun;
uniform vec4 moon;
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  float wide = size.x / size.y, high = sun.z;
  vec2 p = vec2(uv.x * wide, uv.y), at = vec2(sun.x * wide, sun.y), other = vec2(moon.x * wide, moon.y);
  float day = smoothstep(-5.0, 11.0, high);
  float dusk = smoothstep(-15.0, -3.0, high);
  float gold = exp(-pow((high - 1.0) / 6.5, 2.0));
  float up = clamp((uv.y - 0.18) / 0.82, 0.0, 1.0);
  vec3 top = mix(mix(vec3(0.02, 0.03, 0.10), vec3(0.17, 0.18, 0.42), dusk), vec3(0.20, 0.47, 0.84), day);
  vec3 low = mix(mix(vec3(0.07, 0.10, 0.23), vec3(0.98, 0.55, 0.38), dusk), vec3(0.72, 0.87, 0.98), day);
  /* In a dark app the day is dimmed, so that words stay readable; not the sun. */
  vec3 dim = mix(vec3(1.0), vec3(0.36, 0.42, 0.54), dark * day);
  top *= dim;
  low *= dim;
  vec3 color = mix(low, top, pow(up, 0.55));
  color += stars(gl_FragCoord.xy / ratio, 28.0, 0.30) * (1.0 - smoothstep(-13.0, -3.0, high)) * smoothstep(0.2, 0.55, uv.y) * 0.8;
  float away = length(p - at);
  color += vec3(1.0, 0.42, 0.16) * gold * exp(-away * 2.3) * 0.65;
  color += vec3(1.0, 0.90, 0.68) * day * exp(-away * 5.0) * mix(0.42, 0.30, dark);
  color += vec3(1.0, 0.82, 0.50) * dark * day * exp(-away * 16.0) * 0.35;
  float round = mix(0.050, 0.036, day);
  color = mix(color, mix(vec3(1.0, 0.70, 0.40), vec3(1.0, 0.98, 0.90), smoothstep(-1.0, 14.0, high)), smoothstep(round + 1.2 / size.y, round - 1.2 / size.y, away));

  vec2 q = (p - other) / 0.036;
  float disc = smoothstep(1.0 + 34.0 / size.y, 1.0 - 34.0 / size.y, length(q));
  vec3 ball = vec3(q, sqrt(max(0.0, 1.0 - dot(q, q))));
  float lit = smoothstep(-0.06, 0.12, dot(ball, vec3(sin(moon.w), 0.0, -cos(moon.w))));
  vec3 face = vec3(0.96, 0.95, 0.98) - 0.12 * smoothstep(0.45, 0.7, cloud(q * 1.6 + 5.0));
  color += vec3(0.45, 0.48, 0.72) * 0.35 * (1.0 - day) * (0.5 - 0.5 * cos(moon.w)) * exp(-length(p - other) * 7.0) * step(-2.0, moon.z);
  color = mix(color, face, disc * lit * mix(1.0, 0.45, day));

  float puff = cloud(vec2(p.x * 1.5 - time * 0.012, uv.y * 4.6 + 0.6 * cloud(vec2(p.x * 3.0 - time * 0.02, 3.0))));
  float thick = smoothstep(0.50, 0.84, puff) * smoothstep(0.22, 0.45, uv.y);
  vec3 wool = mix(mix(vec3(0.10, 0.12, 0.24), vec3(0.55, 0.36, 0.52), dusk), vec3(0.97, 0.98, 1.0), day);
  wool = mix(wool, vec3(1.0, 0.62, 0.45), gold * exp(-away * 1.1));
  color = mix(color, wool * dim, thick * 0.72);

  vec3 rock = mix(mix(vec3(0.012, 0.02, 0.055), vec3(0.14, 0.11, 0.25), dusk), vec3(0.10, 0.25, 0.35), day) * dim;
  for (int i = 0; i < 4; i++) {
    float n = float(i);
    float line = 0.31 - 0.062 * n + (0.20 - 0.02 * n) * (cloud(vec2(p.x * (1.5 + 0.35 * n) + n * 13.0, n)) - 0.45);
    vec3 haze = mix(low, rock, 0.30 + 0.233 * n) + vec3(1.0, 0.5, 0.25) * gold * 0.10 * exp(-pow(p.x - at.x, 2.0) * 1.6);
    color = mix(color, haze, under(uv.y, line));
  }
  /* And in a light app, the night is a pale one. */
  color = mix(color, vec3(0.86, 0.88, 0.97), (1.0 - dark) * (1.0 - day) * 0.42);
  color += (hash(gl_FragCoord.xy) - 0.5) / 200.0;
  gl_FragColor = vec4(color, 1.0);
}
`;

/** The Earth from space, by day where it is day and by its lights where not. */
const earth = `
uniform sampler2D dayMap;
uniform sampler2D nightMap;
uniform float ready;
uniform vec2 below;
uniform vec3 sun;
uniform vec4 here;
float noise3(vec3 p) {
  float level = floor(p.z), f = fract(p.z);
  return mix(noise(p.xy + level * 37.7), noise(p.xy + (level + 1.0) * 37.7), f * f * (3.0 - 2.0 * f));
}
/* Fine down to a pixel, unlike cloud(). */
float vapor(vec3 p) {
  float sum = 0.0, part = 0.5;
  for (int i = 0; i < 7; i++) {
    sum += part * noise3(p);
    p = 2.07 * vec3(0.8 * p.x - 0.6 * p.z, p.y, 0.6 * p.x + 0.8 * p.z) + 5.3;
    part *= 0.53;
  }
  return sum;
}
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  float wide = size.x / size.y;
  float radius = 0.60;
  vec2 q = (vec2(uv.x * wide, uv.y) - vec2(0.56 * wide, 0.30)) / radius;
  float d = length(q);
  vec3 space = mix(vec3(0.82, 0.86, 0.96), vec3(0.008, 0.012, 0.035), dark);
  vec3 color = space + dark * (stars(gl_FragCoord.xy / ratio, 30.0, 0.28) + 0.5 * stars(gl_FragCoord.xy / ratio + 300.0, 17.0, 0.2)) * 0.8;

  float lon = below.x + (time - 60.0) * 0.006;
  vec3 front = vec3(cos(below.y) * cos(lon), cos(below.y) * sin(lon), sin(below.y));
  vec3 east = vec3(-sin(lon), cos(lon), 0.0);
  vec3 north = cross(front, east);

  vec3 rim = q.x / d * east + q.y / d * north;
  float sunny = smoothstep(-0.45, 0.55, dot(rim, sun));
  vec3 air = vec3(0.30, 0.58, 1.0);
  float halo = exp(-max(d - 1.0, 0.0) * 13.0) * (0.22 + 0.78 * sunny);
  color = mix(mix(color, air, halo * 0.55), color + air * halo * 0.85, dark);

  float z = sqrt(max(0.0, 1.0 - d * d));
  vec3 spot = normalize(q.x * east + q.y * north + z * front);
  vec3 ground = onGlobe(dayMap, spot);
  float lamps = onGlobe(nightMap, spot).r;
  if (d < 1.0) {
    /* A light app looks at the day, a dark one at what is really lit. */
    float light = mix(0.55 + 0.45 * dot(spot, front), dot(spot, sun), dark);
    float day = smoothstep(-0.10, 0.22, light);
    ground = pow(ground, vec3(0.82)) * 1.12;
    float lamp = 0.8 * smoothstep(0.03, 1.0, lamps);

    vec3 blow = spot * vec3(2.6, 2.6, 4.2) + vec3(time * 0.004, 0.0, 0.0);
    vec3 swirl = vec3(noise3(blow * 1.3), noise3(blow * 1.3 + 17.0), noise3(blow * 1.3 + 41.0));
    float clouds = smoothstep(0.52, 0.86, vapor(blow + 1.7 * swirl)) * 0.85;

    vec3 lit = mix(ground, vec3(0.97), clouds) * (0.10 + 1.05 * max(light, 0.0));
    float sea = smoothstep(0.02, 0.12, ground.b - ground.r) * (1.0 - clouds);
    lit += vec3(1.0, 0.92, 0.75) * sea * 0.45 * pow(max(dot(reflect(-sun, spot), front), 0.0), 26.0);
    vec3 unlit = ground * vec3(0.12, 0.16, 0.27) + vec3(0.045, 0.055, 0.09) * clouds;
    unlit += vec3(1.0, 0.74, 0.38) * lamp * 1.9 * (1.0 - 0.75 * clouds);
    vec3 globe = mix(unlit, lit, day);
    globe += vec3(1.0, 0.42, 0.18) * 0.045 * dark * exp(-pow((light - 0.03) / 0.10, 2.0));
    globe += air * pow(1.0 - z, 3.0) * (0.10 + 0.75 * day);
    globe = mix(vec3(0.02, 0.04, 0.09), globe, ready);
    globe = mix(mix(globe, vec3(0.88, 0.92, 0.99), 0.35), globe, dark);
    color = mix(color, globe, smoothstep(0.0, 2.0, (1.0 - d) * radius * size.y));

    /* Where one is: a blue dot, as on a map, with a ring that goes out from it. */
    float facing = here.w * smoothstep(0.02, 0.2, dot(here.xyz, front));
    float off = length(q - vec2(dot(here.xyz, east), dot(here.xyz, north))) * radius * size.y / ratio;
    float beat = fract(time / 3.5);
    float ripple = smoothstep(1.5, 0.0, abs(off - 6.0 - 16.0 * beat)) * (1.0 - beat);
    vec3 blue = vec3(0.04, 0.52, 1.0);
    color = mix(color, blue, facing * ripple * 0.8);
    color = mix(color, vec3(1.0), facing * smoothstep(7.0, 6.2, off));
    color = mix(color, blue, facing * smoothstep(5.0, 4.2, off));
  }
  color += (hash(gl_FragCoord.xy) - 0.5) / 200.0;
  gl_FragColor = vec4(color, 1.0);
}
`;

export interface Picture {
  url: string;
  /** One number for each spot, a third of the memory. */
  gray?: boolean;
}

export interface LiveScene {
  program: string;
  /** What it needs to know of the moment and the place, as numbers. */
  facts?: (time: number, place: Place) => Record<string, number[]>;
  pictures?: Record<string, Picture>;
}

const skyScene: LiveScene = {
  program: common + sky,
  facts: (time, place) => {
    const sun = sunAt(time, place);
    const moon = moonAt(time, place);
    return {
      sun: [sun.x, sun.y, sun.height],
      moon: [moon.x, moon.y, moon.height, (moon.phase * Math.PI) / 180],
    };
  },
};
/** The direction from the middle of the Earth to a spot on it. */
const outwards = (latitude: number, longitude: number) => {
  const [up, along] = [(latitude * Math.PI) / 180, (longitude * Math.PI) / 180];
  return [Math.cos(up) * Math.cos(along), Math.cos(up) * Math.sin(along), Math.sin(up)];
};
const earthScene: LiveScene = {
  program: common + earth,
  pictures: {
    dayMap: { url: earthByDay },
    nightMap: { url: earthByNight, gray: true },
  },
  facts: (time, place) => {
    const turn = Math.PI / 180;
    const { latitude, longitude } = sunOverhead(time);
    return {
      below: [place.longitude * turn, place.latitude * 0.6 * turn],
      sun: outwards(latitude, longitude),
      // A clock without a city does not tell where someone is.
      here: [...outwards(place.latitude, place.longitude), place.city ? 1 : 0],
    };
  },
};

/** Half in the light: one stands beside where it is noon there now. */
const besideNoon = (planet: typeof mars) => (time: number) => {
  const turn = Math.PI / 180;
  const { latitude, longitude } = noonOn(planet, time);
  const [up, along] = [latitude * turn, longitude * turn];
  return {
    below: [along + 0.85, up * 0.5],
    sun: [Math.cos(up) * Math.cos(along), Math.cos(up) * Math.sin(along), Math.sin(up)],
  };
};
const marsScene: LiveScene = {
  program: common + marsProgram,
  pictures: { surface: { url: marsSurface } },
  facts: besideNoon(mars),
};
const neptuneScene: LiveScene = {
  program: common + neptuneProgram,
  facts: besideNoon(neptune),
};

/** How large each is drawn; only the order is real. */
const drawn = [0.011, 0.016, 0.017, 0.013, 0.037, 0.03, 0.022, 0.021, 0.009];
/** The far ones nearer, so that all of them fit; the same as in the program. */
const nearer = (distance: number) => Math.log(1 + distance / 0.3) / 5.11;
const planetsScene: LiveScene = {
  program: common + planetsProgram,
  facts: (time) => {
    const turn = Math.PI / 180;
    const now = orbits.map((orbit) => planetAt(orbit, time));
    return {
      paths: orbits.flatMap(({ size, oval }, i) => [
        size,
        oval,
        now[i].nearest * turn,
        drawn[i],
      ]),
      globes: now.flatMap(({ direction, distance }) => [
        direction * turn,
        nearer(distance),
        0,
        0,
      ]),
    };
  },
};

export const liveScenes: Partial<Record<string, LiveScene>> = {
  earth: earthScene,
  mars: marsScene,
  neptune: neptuneScene,
  planets: planetsScene,
  aurora: { program: common + aurora },
  waves: { program: common + waves },
  dawn: { program: common + dawn },
  night: { program: common + night },
};

/** The scene of a wallpaper. "Today" is the sky, and the Earth late at night. */
export function sceneOf(id: string, time: number, place: Place): LiveScene | undefined {
  if (id !== "today") return liveScenes[id];
  return isDeepNight(time, place) ? earthScene : skyScene;
}

export const moves = (id: string) => id === "today" || id in liveScenes;
/** Those that show where someone is. */
export const hasPlace = (id: string) => id === "today" || id === "earth";
