import React from "react";
import { Plus } from "lucide-react";
import {
  customColorCount,
  hexOfHsv,
  hsvOf,
  isHexColor,
  startingColors,
  type Hsv,
} from "../features/settings/customColor";
import type { AppSettings } from "../features/settings/settings";
import "./ProfileDialog.css"; // The switch.
import "./ColorChoice.css";

export type ColorSettings = Pick<
  AppSettings,
  "customColors" | "colorSlot" | "colorIcon"
>;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Every color in one circle: around it the hue, toward the middle paler. It
 * starts at `color` and then decides itself, so a late repaint of the app never
 * pulls the dot back.
 */
function ColorCircle({
  color,
  onChange,
  children,
}: {
  color: string;
  onChange: (color: string) => void;
  /** What stands beside the code. */
  children?: React.ReactNode;
}) {
  // Kept apart from the color: black has no hue, yet the dot must not jump.
  const [hsv, setHsv] = React.useState<Hsv>(() => hsvOf(color));
  const [text, setText] = React.useState(color);
  const sent = React.useRef(color);

  // The whole app is repainted with each color, so not for every pixel moved.
  const waiting = React.useRef<number | undefined>(undefined);
  const latest = React.useRef(onChange);
  React.useLayoutEffect(() => {
    latest.current = onChange;
  });
  const flush = () => {
    window.clearTimeout(waiting.current);
    waiting.current = undefined;
    latest.current(sent.current);
  };
  React.useEffect(() => () => window.clearTimeout(waiting.current), []);
  const choose = (next: Hsv) => {
    setHsv(next);
    sent.current = hexOfHsv(next);
    setText(sent.current);
    waiting.current ??= window.setTimeout(flush, 60);
  };

  const pointTo = (event: React.PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    choose({
      ...hsv,
      hue: (Math.atan2(x, -y) * (180 / Math.PI) + 360) % 360,
      saturation: clamp(Math.hypot(x, y) * 2),
      // On black every hue looks the same: choosing one brings light back.
      value: hsv.value < 0.15 ? 0.8 : hsv.value,
    });
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    const turn = { ArrowRight: 5, ArrowLeft: -5 }[event.key];
    const move = { ArrowUp: 0.05, ArrowDown: -0.05 }[event.key];
    if (!turn && !move) return;
    event.preventDefault();
    choose({
      ...hsv,
      hue: (hsv.hue + (turn ?? 0) + 360) % 360,
      saturation: clamp(hsv.saturation + (move ?? 0)),
    });
  };

  const angle = (hsv.hue * Math.PI) / 180;
  const shown = hexOfHsv(hsv);
  return (
    <div
      className="color-circle-panel"
      onBlur={() => {
        if (waiting.current !== undefined) flush();
      }}
    >
      <div
        className="color-circle"
        role="slider"
        tabIndex={0}
        aria-label="Color circle"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.hue)}
        aria-valuetext={shown}
        title="Left and right arrows change the color, up and down make it stronger or paler"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture?.(event.pointerId);
          pointTo(event);
        }}
        onPointerMove={(event) => {
          if (event.buttons & 1) pointTo(event);
        }}
        onPointerUp={flush}
        onKeyDown={onKeyDown}
      >
        <span
          className="color-circle-dot"
          style={{
            left: `${50 + Math.sin(angle) * hsv.saturation * 50}%`,
            top: `${50 - Math.cos(angle) * hsv.saturation * 50}%`,
            background: shown,
          }}
        />
      </div>
      <div className="color-circle-fields">
        <label>
          <span>Brightness</span>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(hsv.value * 100)}
            style={{
              background: `linear-gradient(90deg, #000, ${hexOfHsv({ ...hsv, value: 1 })})`,
            }}
            onChange={(event) =>
              choose({ ...hsv, value: Number(event.target.value) / 100 })
            }
          />
        </label>
        <div className="color-circle-code">
          <label>
            <span>Code</span>
            <input
              type="text"
              value={text}
              maxLength={7}
              spellCheck={false}
              onChange={(event) => {
                setText(event.target.value);
                const typed =
                  `#${event.target.value.trim().replace(/^#/, "")}`.toLowerCase();
                if (!isHexColor(typed)) return;
                setHsv(hsvOf(typed));
                sent.current = typed;
                flush();
              }}
              onBlur={() => setText(sent.current)}
            />
          </label>
          {children}
        </div>
      </div>
    </div>
  );
}

/** LatexDo's blue or one of three colors of one's own, for the theme and icon. */
export function ColorChoice({
  settings,
  onChange,
}: {
  settings: ColorSettings;
  onChange: (part: Partial<ColorSettings>) => void;
}) {
  const { customColors, colorSlot, colorIcon } = settings;
  const color = customColors[colorSlot - 1] || null;
  const withColor = (slot: number, next: string) =>
    Array.from({ length: Math.max(customColors.length, slot) }, (_, i) =>
      i === slot - 1 ? next : (customColors[i] ?? ""),
    );

  // One place to add a color is enough, however many are still free.
  const slots = Array.from({ length: customColorCount }, (_, i) => i + 1);
  const free = slots.find((slot) => !customColors[slot - 1]);

  return (
    <div className="color-choice">
      <div className="color-choice-line">
        <span>Accent color</span>
        <div className="color-choice-dots" role="radiogroup" aria-label="Accent color">
          <button
            type="button"
            role="radio"
            aria-checked={!color}
            aria-label="LatexDo blue"
            title="LatexDo blue"
            className="color-dot color-dot-default"
            onClick={() => onChange({ colorSlot: 0 })}
          />
          {slots.map((slot) => {
            const own = customColors[slot - 1];
            if (!own && slot !== free) return null;
            const name = own ? `My color ${slot}` : `Create my color ${slot}`;
            return (
              <button
                key={slot}
                type="button"
                role="radio"
                aria-checked={Boolean(own) && slot === colorSlot}
                aria-label={name}
                title={name}
                className={`color-dot ${own ? "" : "color-dot-empty"}`}
                style={own ? { background: own } : undefined}
                onClick={() =>
                  onChange({
                    colorSlot: slot,
                    ...(own
                      ? {}
                      : { customColors: withColor(slot, startingColors[slot - 1]) }),
                  })
                }
              >
                {own ? null : <Plus size={12} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </div>
      {color ? (
        <>
          <ColorCircle
            key={colorSlot}
            color={color}
            onChange={(next) => onChange({ customColors: withColor(colorSlot, next) })}
          >
            <button
              type="button"
              className="color-choice-remove"
              onClick={() =>
                onChange({ colorSlot: 0, customColors: withColor(colorSlot, "") })
              }
            >
              Remove
            </button>
          </ColorCircle>
          <label className="color-choice-line">
            <span>Tint the app icon</span>
            <input
              type="checkbox"
              role="switch"
              className="account-switch"
              checked={colorIcon}
              onChange={(event) => onChange({ colorIcon: event.target.checked })}
            />
          </label>
        </>
      ) : null}
    </div>
  );
}
