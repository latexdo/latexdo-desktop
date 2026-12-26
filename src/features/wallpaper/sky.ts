/*
 * Where the sun and the moon stand for someone, from the clock and the city of
 * their time zone. Worked out here: no location is asked for, nothing is sent.
 * The short formulas of the Astronomical Almanac, right to a fraction of a degree.
 */
import { saved } from "../wellbeing/saved";
import { zoneCities } from "./zoneCities";

export interface Place {
  zone: string;
  city: string;
  latitude: number;
  longitude: number;
}

const cityOf = (zone: string) =>
  zone
    .slice(zone.lastIndexOf("/") + 1)
    .replace(/_/g, " ")
    .replace(/^St /, "St. ");

export const places: Place[] = zoneCities
  .trim()
  .split("\n")
  .map((line) => {
    const [zone, latitude, longitude] = line.split(" ");
    return {
      zone,
      city: cityOf(zone),
      latitude: Number(latitude),
      longitude: Number(longitude),
    };
  })
  .sort((a, b) => a.city.localeCompare(b.city));

/** Names that computers still use for zones that were renamed. */
const oldNames: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Indianapolis": "America/Indiana/Indianapolis",
  "America/Godthab": "America/Nuuk",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Africa/Asmera": "Africa/Asmara",
  "Europe/Kiev": "Europe/Kyiv",
};

/** A zone someone chose; "" follows the computer. */
export const chosenZone = saved<string>("latexdo.sky-place.v1", (stored) =>
  places.some(({ zone }) => zone === stored) ? (stored as string) : "",
);

export function computerPlace(now = new Date()): Place {
  const own = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  const zone = oldNames[own] ?? own;
  return (
    places.find((place) => place.zone === zone) ?? {
      // "UTC" and the like: the clock still tells how far east it is.
      zone: own || "UTC",
      city: "",
      latitude: 45,
      longitude: -now.getTimezoneOffset() / 4,
    }
  );
}

export const placeOf = (zone: string): Place =>
  places.find((place) => place.zone === zone) ?? computerPlace();

const turn = Math.PI / 180;
const sin = (degrees: number) => Math.sin(degrees * turn);
const cos = (degrees: number) => Math.cos(degrees * turn);
const around = (degrees: number) => (((degrees % 360) + 540) % 360) - 180;
const tilt = 23.439;
const days = (time: number) => time / 86_400_000 - 10957.5;

/** Over which point of the Earth something stands. */
interface Overhead {
  latitude: number;
  longitude: number;
}
function overhead(time: number, along: number, off: number): Overhead {
  const x = cos(off) * cos(along);
  const y = cos(tilt) * cos(off) * sin(along) - sin(tilt) * sin(off);
  const z = sin(tilt) * cos(off) * sin(along) + cos(tilt) * sin(off);
  const spin = 280.46062 + 360.98564737 * days(time);
  return {
    latitude: Math.asin(z) / turn,
    longitude: around(Math.atan2(y, x) / turn - spin),
  };
}
const sunAlong = (time: number) => {
  const d = days(time);
  const g = 357.529 + 0.98560028 * d;
  return 280.459 + 0.98564736 * d + 1.915 * sin(g) + 0.02 * sin(2 * g);
};
const moonAlong = (time: number) => {
  const d = days(time);
  return 218.316 + 13.176396 * d + 6.289 * sin(134.963 + 13.064993 * d);
};
export const sunOverhead = (time: number) => overhead(time, sunAlong(time), 0);
const moonOverhead = (time: number) =>
  overhead(time, moonAlong(time), 5.128 * sin(93.272 + 13.22935 * days(time)));

const heightOf = (over: Overhead, place: Place) =>
  Math.asin(
    sin(place.latitude) * sin(over.latitude) +
      cos(place.latitude) * cos(over.latitude) * cos(place.longitude - over.longitude),
  ) / turn;

/** Degrees above the horizon; negative when it is down. */
export const sunHeight = (time: number, place: Place) =>
  heightOf(sunOverhead(time), place);

/** A place in the picture: 0 to 1 from the left and from the bottom. */
function inPicture(over: Overhead, place: Place) {
  const height = heightOf(over, place);
  const past = around(place.longitude - over.longitude);
  const half =
    Math.acos(
      Math.max(
        -1,
        Math.min(1, -Math.tan(place.latitude * turn) * Math.tan(over.latitude * turn)),
      ),
    ) / turn;
  // Someone in the south looks north, and sees it go from right to left.
  const way = place.latitude >= 0 ? 1 : -1;
  return {
    x: 0.5 + (way * 0.4 * past) / Math.max(half, 20),
    y: 0.24 + (height > 0 ? 0.68 * (height / 90) ** 0.7 : (0.68 * height) / 40),
    height,
  };
}

export const sunAt = (time: number, place: Place) =>
  inPicture(sunOverhead(time), place);
export const moonAt = (time: number, place: Place) => ({
  ...inPicture(moonOverhead(time), place),
  /** 0 is a new moon, 180 a full one. */
  phase: (around(moonAlong(time) - sunAlong(time)) + 360) % 360,
});

/** The next rise and set, when there are any within a day. */
export function sunTimes(time: number, place: Place) {
  const found: { rise?: number; set?: number } = {};
  const edge = -0.833;
  const step = 300_000;
  let before = sunHeight(time, place);
  for (let at = time + step; at <= time + 86_400_000; at += step) {
    const height = sunHeight(at, place);
    if (before < edge !== height < edge) {
      const moment = at - (step * (height - edge)) / (height - before);
      if (height > before) found.rise ??= moment;
      else found.set ??= moment;
    }
    before = height;
  }
  return found;
}

export const clockAt = (time: number, { zone }: Place) =>
  new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: zone,
  }).format(time);

/** From here on it is night for good, and the view goes up into space. */
const deepNight = -12;
export const isDeepNight = (time: number, place: Place) =>
  sunHeight(time, place) < deepNight;
