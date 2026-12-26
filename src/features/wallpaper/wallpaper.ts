/*
 * The picture behind LatexDo: one that comes with it, or the person's own,
 * which is made small enough for a screen and kept on this computer.
 */
import { useEffect, useState } from "react";
import { saved } from "../wellbeing/saved";
import aurora from "./pictures/aurora.webp";
import dawn from "./pictures/dawn.webp";
import dunes from "./pictures/dunes.webp";
import earth from "./pictures/earth.webp";
import ink from "./pictures/ink.webp";
import mars from "./pictures/mars.webp";
import neptune from "./pictures/neptune.webp";
import planets from "./pictures/planets.webp";
import night from "./pictures/night.webp";
import paper from "./pictures/paper.webp";
import ridge from "./pictures/ridge.webp";
import today from "./pictures/today.webp";
import waves from "./pictures/waves.webp";

export const wallpapers = [
  // The first nine move: see liveScenes.
  { id: "today", name: "Today", url: today },
  { id: "earth", name: "Earth", url: earth },
  { id: "mars", name: "Mars", url: mars },
  { id: "neptune", name: "Neptune", url: neptune },
  { id: "planets", name: "Solar System", url: planets },
  { id: "aurora", name: "Aurora", url: aurora },
  { id: "waves", name: "Waves", url: waves },
  { id: "night", name: "Night", url: night },
  { id: "dawn", name: "Dawn", url: dawn },
  { id: "ridge", name: "Ridge", url: ridge },
  { id: "dunes", name: "Dunes", url: dunes },
  { id: "paper", name: "Paper", url: paper },
  { id: "ink", name: "Ink", url: ink },
] as const;

export type WallpaperId = "" | "own" | (typeof wallpapers)[number]["id"];

const isWallpaper = (stored: unknown): stored is WallpaperId =>
  stored === "" || stored === "own" || wallpapers.some(({ id }) => id === stored);

/** "" is no wallpaper; until someone chooses, there is the sky of today. */
export const wallpaper = saved<WallpaperId>("latexdo.wallpaper.v2", (stored) => {
  if (isWallpaper(stored)) return stored;
  // Before there was a sky, a picture of one's own or none was a choice too.
  const before = localStorage.getItem("latexdo.wallpaper.v1");
  return before === '"own"' ? "own" : before === '""' ? "" : "today";
});

const databaseName = "latexdo-wallpaper";
const storeName = "pictures";
const key = "own";

async function inStore<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("No storage."));
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      const request = work(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () =>
        reject(transaction.error ?? new Error("The picture could not be kept."));
    });
  } finally {
    database.close();
  }
}

const longestSide = 2560;

async function forScreen(file: Blob): Promise<Blob> {
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file);
  } catch {
    throw new Error("This picture cannot be read. Choose a JPEG, PNG or WebP.");
  }
  const scale = Math.min(1, longestSide / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not read it."))),
      "image/webp",
      0.86,
    ),
  );
}

/** Grows with each new picture, so what shows the old one looks again. */
const version = saved("latexdo.wallpaper.version", (stored) =>
  typeof stored === "number" ? stored : 0,
);

export async function keepAsWallpaper(file: Blob): Promise<void> {
  const picture = await forScreen(file);
  await inStore("readwrite", (store) => store.put(picture, key));
  version.set((count) => count + 1);
  wallpaper.set("own");
}

export async function removeOwnWallpaper(): Promise<void> {
  await inStore("readwrite", (store) => store.delete(key));
  if (wallpaper.get() === "own") wallpaper.set("");
  version.set(0);
}

/** The address of the person's own picture, once there is one. */
export function useOwnWallpaper(): string | null {
  const count = version.use();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!count) {
      setUrl(null);
      return;
    }
    let current = true;
    let made = "";
    inStore<unknown>("readonly", (store) => store.get(key)).then(
      (picture) => {
        if (!current || !(picture instanceof Blob)) return;
        made = URL.createObjectURL(picture);
        setUrl(made);
      },
      () => undefined,
    );
    return () => {
      current = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [count]);
  return url;
}

export function useWallpaper(): string | null {
  const chosen = wallpaper.use();
  const own = useOwnWallpaper();
  if (chosen === "own") return own;
  return wallpapers.find(({ id }) => id === chosen)?.url ?? null;
}
