import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { liveScenes } from "./liveScenes";
import { useWallpaper, wallpaper } from "./wallpaper";

/** Slow pictures: more than this is not seen, and costs battery. */
const framesPerSecond = 30;
const widest = 1600;

function start(canvas: HTMLCanvasElement, scene: string) {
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
    [gl.FRAGMENT_SHADER, scene],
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
  const [size, time, dark] = ["size", "time", "dark"].map((name) =>
    gl.getUniformLocation(program, name),
  );
  return {
    draw: (seconds: number, isDark: boolean) => {
      const scale = Math.min(1, widest / Math.max(1, window.innerWidth));
      const width = Math.max(1, Math.round(window.innerWidth * scale));
      const height = Math.max(1, Math.round(window.innerHeight * scale));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      gl.uniform2f(size, width, height);
      gl.uniform1f(time, seconds);
      gl.uniform1f(dark, isDark ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    end: () => {
      gl.deleteBuffer(corners);
      gl.deleteProgram(program);
    },
  };
}

/** Goes on where it was when another one was looked at. */
let seconds = 60;

function Scene({ scene, dark }: { scene: string; dark: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const isDark = useRef(dark);
  const redraw = useRef<() => void>(() => undefined);
  const [failed, setFailed] = useState(false);
  const [restored, setRestored] = useState(0);

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const running = start(element, scene);
    if (!running) {
      setFailed(true);
      return;
    }
    const draw = () => running.draw(seconds, isDark.current);
    redraw.current = draw;
    draw();
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last = 0;
    const step = (now: number) => {
      frame = requestAnimationFrame(step);
      const passed = now - last;
      if (passed < 1000 / framesPerSecond - 2) return;
      last = now;
      seconds += Math.min(passed, 100) / 1000;
      draw();
    };
    // It rests while someone looks elsewhere.
    const watch = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (!document.hidden && document.hasFocus() && !still?.matches)
        frame = requestAnimationFrame(step);
    };
    const lost = (event: Event) => {
      event.preventDefault();
      cancelAnimationFrame(frame);
    };
    const back = () => setRestored((count) => count + 1);
    watch();
    window.addEventListener("focus", watch);
    window.addEventListener("blur", watch);
    window.addEventListener("resize", draw);
    document.addEventListener("visibilitychange", watch);
    still?.addEventListener?.("change", watch);
    element.addEventListener("webglcontextlost", lost);
    element.addEventListener("webglcontextrestored", back);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("focus", watch);
      window.removeEventListener("blur", watch);
      window.removeEventListener("resize", draw);
      document.removeEventListener("visibilitychange", watch);
      still?.removeEventListener?.("change", watch);
      element.removeEventListener("webglcontextlost", lost);
      element.removeEventListener("webglcontextrestored", back);
      redraw.current = () => undefined;
      running.end();
    };
  }, [scene, restored]);

  useEffect(() => {
    isDark.current = dark;
    redraw.current();
  }, [dark]);

  return failed ? null : <canvas ref={canvas} />;
}

/** The moving picture behind the app; its still one where that cannot be drawn. */
export function LiveWallpaper({ dark }: { dark: boolean }) {
  const chosen = wallpaper.use();
  const picture = useWallpaper();
  const scene = liveScenes[chosen];
  if (!scene || !picture) return null;
  return createPortal(
    <div
      className="live-wallpaper"
      style={{ backgroundImage: `url("${picture}")` }}
      aria-hidden="true"
    >
      <Scene key={chosen} scene={scene} dark={dark} />
    </div>,
    document.body,
  );
}
