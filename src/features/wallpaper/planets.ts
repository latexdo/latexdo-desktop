/*
 * Where the nine planets are around the sun, from the orbits NASA's JPL
 * publishes for 1800 to 2050. Right to a small part of a degree.
 */

interface Orbit {
  name: string;
  /** Half its length, in distances from the Earth to the sun, and how oval. */
  size: number;
  oval: number;
  /** Degrees in the year 2000, and how many more each century. */
  along: [number, number];
  nearest: [number, number];
}
const orbit = (
  name: string,
  size: number,
  oval: number,
  along: [number, number],
  nearest: [number, number],
): Orbit => ({ name, size, oval, along, nearest });

export const orbits: Orbit[] = [
  orbit("Mercury", 0.3871, 0.20564, [252.2503, 149472.6741], [77.4578, 0.1605]),
  orbit("Venus", 0.72334, 0.00678, [181.9791, 58517.8154], [131.6025, 0.0027]),
  orbit("Earth", 1, 0.01671, [100.4646, 35999.3724], [102.9377, 0.3233]),
  orbit("Mars", 1.52371, 0.09339, [-4.5534, 19140.3027], [-23.9436, 0.4444]),
  orbit("Jupiter", 5.20289, 0.04839, [34.3964, 3034.7461], [14.7285, 0.2125]),
  orbit("Saturn", 9.53668, 0.05386, [49.9542, 1222.4936], [92.5989, -0.419]),
  orbit("Uranus", 19.18916, 0.04726, [313.2381, 428.482], [170.9543, 0.4081]),
  orbit("Neptune", 30.06992, 0.00859, [-55.12, 218.4595], [44.9648, -0.3224]),
  orbit("Pluto", 39.48212, 0.24883, [238.929, 145.2078], [224.0689, -0.0406]),
];

const turn = Math.PI / 180;
const days = (time: number) => time / 86_400_000 - 10957.5;
const at = ([start, more]: [number, number], time: number) =>
  start + (more * days(time)) / 36525;

/** Its direction from the sun in degrees, and its distance. */
export function planetAt(planet: Orbit, time: number) {
  const { size, oval } = planet;
  const nearest = at(planet.nearest, time);
  const mean = (((at(planet.along, time) - nearest) % 360) + 360) % 360;
  let part = mean * turn;
  for (let i = 0; i < 8; i++)
    part -= (part - oval * Math.sin(part) - mean * turn) / (1 - oval * Math.cos(part));
  const x = size * (Math.cos(part) - oval);
  const y = size * Math.sqrt(1 - oval ** 2) * Math.sin(part);
  return {
    direction: (((Math.atan2(y, x) / turn + nearest) % 360) + 360) % 360,
    distance: Math.hypot(x, y),
    nearest,
  };
}

/** How a planet stands and turns: its north pole, and its day. */
interface Spin {
  orbit: Orbit;
  /** How much its orbit leans against ours, and from which direction on. */
  lean: [number, number];
  pole: [number, number];
  start: number;
  perDay: number;
}
export const mars: Spin = {
  orbit: orbits[3],
  lean: [1.8497, 49.5595],
  pole: [317.681, 52.887],
  start: 176.63,
  perDay: 350.89198226,
};
export const neptune: Spin = {
  orbit: orbits[7],
  lean: [1.77, 131.7842],
  pole: [299.36, 43.46],
  start: 253.18,
  perDay: 536.3128492,
};

/** Over which point of that planet the sun stands, in degrees. */
export function noonOn(planet: Spin, time: number) {
  const { direction } = planetAt(planet.orbit, time);
  const tilt = 23.439 * turn;
  const over = Math.asin(
    Math.sin(planet.lean[0] * turn) * Math.sin((direction - planet.lean[1]) * turn),
  );
  const x = -Math.cos(over) * Math.cos(direction * turn);
  const y = -Math.cos(over) * Math.sin(direction * turn);
  const z = -Math.sin(over);
  const sun = [
    x,
    y * Math.cos(tilt) - z * Math.sin(tilt),
    y * Math.sin(tilt) + z * Math.cos(tilt),
  ];
  const [across, up] = planet.pole.map((degrees) => degrees * turn);
  const pole = [
    Math.cos(up) * Math.cos(across),
    Math.cos(up) * Math.sin(across),
    Math.sin(up),
  ];
  const node = [-Math.sin(across), Math.cos(across), 0];
  const side = [
    pole[1] * node[2] - pole[2] * node[1],
    pole[2] * node[0] - pole[0] * node[2],
    pole[0] * node[1] - pole[1] * node[0],
  ];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const spun = planet.start + planet.perDay * days(time);
  const longitude = Math.atan2(dot(sun, side), dot(sun, node)) / turn - spun;
  return {
    latitude: Math.asin(dot(sun, pole)) / turn,
    longitude: (((longitude % 360) + 540) % 360) - 180,
  };
}
