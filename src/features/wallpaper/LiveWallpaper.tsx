import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { sceneOf, type LiveScene, type Picture } from "./liveScenes";
import { chosenZone, placeOf, type Place } from "./sky";
import { wallpaperSpeed } from "./speed";
import { useWallpaper, wallpaper } from "./wallpaper";

/** Slow pictures: more than this is not seen, and costs battery. */
const framesPerSecond = 30;
/** As sharp as the screen, up to 4K. */
const widest = 3840;

interface View {
  seconds: number;
  dark: boolean;
  time: number;
  place: Place;
}

/** The maps are 8192 wide; a smaller screen shows no more than half of that. */
function mapWidth(gl: WebGLRenderingContext, width: number): number {
  const seen = window.screen.height * window.devicePixelRatio * 0.6 * 2 * Math.PI;
  const most = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  while (width > most || width / 2 > seen * 0.9) width /= 2;
  return width;
}

/** Pictures arrive after the first frame; until then `ready` is 0. */
function hang(
  gl: WebGLRenderingContext,
  unit: number,
  { url, gray }: Picture,
  done: () => void,
) {
  const texture = gl.createTexture();
  const picture = new Image();
  let gone = false;
  const show = async () => {
    // Read beside the page, which goes on meanwhile.
    await picture.decode();
    const width = mapWidth(gl, picture.naturalWidth);
    const bitmap = await createImageBitmap(picture, {
      resizeWidth: width,
      resizeHeight: (picture.naturalHeight * width) / picture.naturalWidth,
      resizeQuality: "high",
    });
    if (!gone && !gl.isContextLost()) {
      const kind = gray ? gl.LUMINANCE : gl.RGB;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, kind, kind, gl.UNSIGNED_BYTE, bitmap);
      // Smaller copies, and more looks along the slant, keep the edge of a globe calm.
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const slant = gl.getExtension("EXT_texture_filter_anisotropic");
      if (slant) gl.texParameteri(gl.TEXTURE_2D, slant.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      done();
    }
    bitmap.close();
  };
  picture.src = url;
  show().catch((error: unknown) => {
    if (!gone) console.warn("A wallpaper map could not be shown.", error);
  });
  return () => {
    gone = true;
    gl.deleteTexture(texture);
  };
}

function start(canvas: HTMLCanvasElement, scene: LiveScene, onPicture: () => void) {
  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [
    [
      gl.VERTEX_SHADER,
      "attribute vec2 at; void main() { gl_Position = vec4(at, 0, 1); }",
    ],
    [gl.FRAGMENT_SHADER, scene.program],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    if (!gl.isContextLost()) console.warn(gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  const corners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  // One triangle that covers everything.
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  const at = gl.getAttribLocation(program, "at");
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const spots = new Map<string, WebGLUniformLocation | null>();
  const tell = (name: string, values: number[]) => {
    if (!spots.has(name)) spots.set(name, gl.getUniformLocation(program, name));
    const spot = spots.get(name)!;
    if (values.length === 1) gl.uniform1f(spot, values[0]);
    else if (values.length === 2) gl.uniform2fv(spot, values);
    else if (values.length === 3) gl.uniform3fv(spot, values);
    else gl.uniform4fv(spot, values);
  };
  const pictures = Object.entries(scene.pictures ?? {});
  let hung = 0;
  let quality = 1;
  const takeDown = pictures.map(([name, picture], unit) => {
    gl.uniform1i(gl.getUniformLocation(program, name), unit);
    return hang(gl, unit, picture, () => {
      hung += 1;
      if (hung === pictures.length) onPicture();
    });
  });
  return {
    draw: ({ seconds, dark, time, place }: View) => {
      const across = Math.max(1, canvas.clientWidth);
      const scale = Math.min(window.devicePixelRatio || 1, widest / across) * quality;
      const width = Math.max(1, Math.round(canvas.clientWidth * scale));
      const height = Math.max(1, Math.round(canvas.clientHeight * scale));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      tell("size", [width, height]);
      tell("ratio", [scale]);
      tell("time", [seconds]);
      tell("dark", [dark ? 1 : 0]);
      if (pictures.length) tell("ready", [hung === pictures.length ? 1 : 0]);
      for (const [name, values] of Object.entries(scene.facts?.(time, place) ?? {}))
        tell(name, values);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    /** For a computer that cannot keep up. */
    easier: () => {
      quality = Math.max(0.4, quality * 0.75);
    },
    end: () => {
      for (const take of takeDown) take();
      gl.deleteBuffer(corners);
      gl.deleteProgram(program);
    },
  };
}

/** Goes on where it was when another one was looked at. */
let seconds = 60;

export function Scene({
  scene,
  dark,
  place,
  clock = Date.now,
}: {
  scene: LiveScene;
  dark: boolean;
  place: Place;
  /** Another time than now, to show how a day looks. */
  clock?: () => number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const speed = wallpaperSpeed.use();
  const latest = useRef({ dark, place, clock, speed });
  latest.current = { dark, place, clock, speed };
  const redraw = useRef<() => void>(() => undefined);
  const pace = useRef<() => void>(() => undefined);
  const [failed, setFailed] = useState(false);
  const [restored, setRestored] = useState(0);

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const draw = () =>
      running?.draw({
        seconds,
        dark: latest.current.dark,
        place: latest.current.place,
        time: latest.current.clock(),
      });
    const running = start(element, scene, () => draw());
    if (!running) {
      setFailed(true);
      return;
    }
    redraw.current = draw;
    draw();
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last = 0;
    let late = 0;
    const step = (now: number) => {
      frame = requestAnimationFrame(step);
      const passed = now - last;
      if (passed < 1000 / framesPerSecond - 2) return;
      last = now;
      late = passed > 55 ? late + 1 : Math.max(0, late - 1);
      if (late > 40) {
        late = 0;
        running.easier();
      }
      seconds += (Math.min(passed, 100) / 1000) * latest.current.speed;
      draw();
    };
    // It rests while someone looks elsewhere.
    const watch = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      const moving = latest.current.speed > 0 && !still?.matches;
      if (moving && !document.hidden && document.hasFocus())
        frame = requestAnimationFrame(step);
    };
    const lost = (event: Event) => {
      event.preventDefault();
      cancelAnimationFrame(frame);
    };
    const back = () => setRestored((count) => count + 1);
    pace.current = watch;
    watch();
    // The sun goes on, also while nothing else moves.
    const minute = window.setInterval(draw, 60_000);
    window.addEventListener("focus", watch);
    window.addEventListener("blur", watch);
    window.addEventListener("resize", draw);
    document.addEventListener("visibilitychange", watch);
    still?.addEventListener?.("change", watch);
    element.addEventListener("webglcontextlost", lost);
    element.addEventListener("webglcontextrestored", back);
    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(minute);
      window.removeEventListener("focus", watch);
      window.removeEventListener("blur", watch);
      window.removeEventListener("resize", draw);
      document.removeEventListener("visibilitychange", watch);
      still?.removeEventListener?.("change", watch);
      element.removeEventListener("webglcontextlost", lost);
      element.removeEventListener("webglcontextrestored", back);
      redraw.current = () => undefined;
      pace.current = () => undefined;
      running.end();
    };
  }, [scene, restored]);

  useEffect(() => redraw.current(), [dark, place]);
  useEffect(() => pace.current(), [speed]);

  return failed ? null : <canvas ref={canvas} />;
}

/** The time, looked at often enough for a sky. */
function useMinute(): number {
  const [time, setTime] = useState(Date.now);
  useEffect(() => {
    const look = () => setTime(Date.now());
    const timer = window.setInterval(look, 60_000);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
  return time;
}

/** The moving picture behind the app; its still one where that cannot be drawn. */
export function LiveWallpaper({ dark }: { dark: boolean }) {
  const chosen = wallpaper.use();
  const picture = useWallpaper();
  const zone = chosenZone.use();
  const place = useMemo(() => placeOf(zone), [zone]);
  const scene = sceneOf(chosen, useMinute(), place);
  const previous = useFading(scene);
  if (!scene || !picture) return null;
  return createPortal(
    <div
      className="live-wallpaper"
      style={{ backgroundImage: `url("${picture}")` }}
      aria-hidden="true"
    >
      {[previous, scene].map((each) =>
        each ? (
          <div key={each.program} data-leaving={each !== scene || undefined}>
            <Scene scene={each} dark={dark} place={place} />
          </div>
        ) : null,
      )}
    </div>,
    document.body,
  );
}

/** The scene before this one, for as long as it takes to fade. */
function useFading(scene: LiveScene | undefined): LiveScene | null {
  const [shown, setShown] = useState({ now: scene, before: null as LiveScene | null });
  if (shown.now !== scene) setShown({ now: scene, before: shown.now ?? null });
  const { before } = shown;
  useEffect(() => {
    if (!before) return;
    const timer = window.setTimeout(
      () => setShown((current) => ({ ...current, before: null })),
      1_600,
    );
    return () => window.clearTimeout(timer);
  }, [before]);
  return before === scene ? null : before;
}
