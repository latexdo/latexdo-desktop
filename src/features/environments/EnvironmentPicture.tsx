import type { CSSProperties, ReactElement } from "react";
import type { Environment } from "./environment";
import "./environmentPicture.css";

const after = (seconds: number) => ({ "--after": `${seconds}s` }) as CSSProperties;

const Page = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => (
  <rect className="ep-page" x={x} y={y} width={w} height={h} rx={w / 26} />
);

/** Lines of text, each drawn after the one before. */
const Text = ({
  x,
  y,
  widths,
  step = 11,
  from = 0,
}: {
  x: number;
  y: number;
  widths: number[];
  step?: number;
  from?: number;
}) => (
  <>
    {widths.map((width, index) => (
      <rect
        key={index}
        className="ep-line ep-grow"
        style={after(from + index * 0.12)}
        x={x}
        y={y + index * step}
        width={width}
        height="4"
        rx="2"
      />
    ))}
  </>
);

const papers = [
  [160, 96, 1.25],
  [66, 54, 0.85],
  [72, 146, 0.95],
  [246, 48, 0.95],
  [262, 134, 1.05],
  [164, 28, 0.6],
] as const;

function LibraryPicture() {
  return (
    <>
      {papers.slice(1).map(([x, y], index) => (
        <g key={index}>
          <path
            className="ep-link ep-draw"
            pathLength="1"
            style={after(0.4 + index * 0.18)}
            d={`M160 96L${x} ${y}`}
          />
          <circle className="ep-spark" r="2.6" style={after(1.4 + index * 0.25)}>
            <animateMotion
              dur="2.4s"
              begin={`${index * 0.4}s`}
              repeatCount="indefinite"
              path={`M160 96L${x} ${y}`}
            />
          </circle>
        </g>
      ))}
      <path
        className="ep-link ep-draw"
        pathLength="1"
        style={after(1.3)}
        d="M66 54L72 146M246 48L262 134"
      />
      {papers.map(([x, y, size], index) => (
        <g key={index} transform={`translate(${x} ${y}) scale(${size})`}>
          <g className="ep-pop" style={after(index * 0.16)}>
            <Page x={-17} y={-22} w={34} h={44} />
            <rect
              className={`ep-cover-${index}`}
              x="-12"
              y="-17"
              width="24"
              height="13"
              rx="2"
            />
            <path className="ep-tiny" d="M-12 2h24M-12 8h24M-12 14h14" />
          </g>
        </g>
      ))}
    </>
  );
}

function ReviewPicture() {
  return (
    <>
      <Page x={62} y={18} w={132} h={182} />
      <rect className="ep-ink" x="78" y="34" width="84" height="8" rx="3" />
      <rect
        className="ep-mark ep-grow"
        style={after(0.6)}
        x="76"
        y="71"
        width="104"
        height="14"
        rx="2"
      />
      <rect
        className="ep-mark ep-grow"
        style={after(1.1)}
        x="76"
        y="86"
        width="66"
        height="14"
        rx="2"
      />
      <Text x={78} y={54} widths={[100]} />
      <Text x={78} y={76} step={15} widths={[100, 100]} />
      <Text x={78} y={108} widths={[100, 92, 100, 54]} />
      <g className="ep-pop" style={after(1.6)}>
        <path
          className="ep-note"
          d="M206 58h78a8 8 0 0 1 8 8v30a8 8 0 0 1-8 8h-70l-16 10 4-14v-34a8 8 0 0 1 4-8Z"
        />
        <path className="ep-note-text" d="M214 74h62M214 86h40" />
      </g>
      <g className="ep-pop" style={after(2.3)}>
        <circle className="ep-yes" cx="194" cy="156" r="23" />
        <path
          className="ep-tick ep-draw"
          pathLength="1"
          style={after(2.5)}
          d="M184 157l7 7 14-15"
        />
      </g>
    </>
  );
}

const source = [
  [0, 40, 34],
  [0, 26, 60],
  [10, 0, 86],
  [10, 0, 70],
  [0, 34, 40],
  [10, 0, 80],
  [0, 26, 30],
] as const;

function WritePicture() {
  return (
    <>
      <rect className="ep-editor" x="22" y="26" width="132" height="148" rx="10" />
      {source.map(([indent, command, words], index) => (
        <g key={index} className="ep-grow" style={after(index * 0.24)}>
          {command ? (
            <rect
              className="ep-command"
              x={36 + indent}
              y={46 + index * 17}
              width={command}
              height="5"
              rx="2.5"
            />
          ) : null}
          <rect
            className="ep-code"
            x={36 + indent + (command ? command + 5 : 0)}
            y={46 + index * 17}
            width={words}
            height="5"
            rx="2.5"
          />
        </g>
      ))}
      <Page x={176} y={14} w={122} h={164} />
      <rect
        className="ep-ink ep-pop"
        style={after(0.5)}
        x="196"
        y="30"
        width="82"
        height="9"
        rx="3"
      />
      <Text x={190} y={52} from={0.8} widths={[94, 94, 60]} />
      <text
        className="ep-formula ep-pop"
        style={after(1.3)}
        x="237"
        y="106"
        textAnchor="middle"
      >
        e
        <tspan dy="-6" fontSize="11">
          iπ
        </tspan>
        <tspan dy="6"> + 1 = 0</tspan>
      </text>
      <Text x={190} y={122} from={1.6} widths={[94, 88, 94, 48]} />
    </>
  );
}

function ToolsPicture() {
  return (
    <>
      <path
        className="ep-grid"
        d="M24 40h272M24 80h272M24 120h272M24 160h272M60 16v168M110 16v168M160 16v168M210 16v168M260 16v168"
      />
      <path className="ep-axis" d="M50 24v138h222" />
      <path
        className="ep-curve ep-draw"
        pathLength="1"
        style={after(0.3)}
        d="M50 142C80 142 84 50 116 50S146 128 174 128 206 74 262 40"
      />
      {[
        [116, 50, 1],
        [174, 128, 1.4],
        [262, 40, 1.9],
      ].map(([x, y, when]) => (
        <circle
          key={x}
          className="ep-dot ep-pop"
          style={after(when)}
          cx={x}
          cy={y}
          r="6.5"
        />
      ))}
      <g className="ep-pop" style={after(2.2)}>
        <rect className="ep-chip" x="184" y="142" width="112" height="40" rx="11" />
        <text className="ep-chip-text" x="240" y="168" textAnchor="middle">
          f(x) = ∫ g
        </text>
      </g>
      <g className="ep-pencil">
        <path d="M0 0l5-14 26-26 9 9-26 26Z" />
        <path d="M0 0l5-14 9 9Z" />
      </g>
    </>
  );
}

const days = [34, 52, 44, 76, 64, 98, 118];

function StatisticsPicture() {
  return (
    <>
      {days.map((height, index) => (
        <rect
          key={index}
          className={`ep-bar ep-rise ${index === days.length - 1 ? "is-today" : ""}`}
          style={after(index * 0.13)}
          x={26 + index * 24}
          y={174 - height}
          width="15"
          height={height}
          rx="5"
        />
      ))}
      <path
        className="ep-trend ep-draw"
        pathLength="1"
        style={after(0.9)}
        d="M33 126L57 108L81 116L105 84L129 96L153 62L177 40"
      />
      <circle className="ep-ring-back" cx="250" cy="100" r="42" />
      <circle
        className="ep-ring ep-draw"
        pathLength="1"
        style={{ ...after(0.5), "--part": 0.78 } as CSSProperties}
        cx="250"
        cy="100"
        r="42"
        transform="rotate(-90 250 100)"
      />
      <path className="ep-flag ep-pop" style={after(1.8)} d="M240 101l8 8 14-17" />
    </>
  );
}

const sparkles = [
  [74, 112, 1, 0.5],
  [118, 66, 0.42, 0.8],
  [36, 66, 0.3, 1],
] as const;

function AiPicture() {
  return (
    <>
      <g className="ep-pop" style={after(0)}>
        <rect className="ep-asked" x="154" y="24" width="142" height="38" rx="19" />
        <path className="ep-asked-text" d="M174 43h84M270 43h6" />
      </g>
      {sparkles.map(([x, y, size, when]) => (
        <g key={x} transform={`translate(${x} ${y}) scale(${size})`}>
          <path
            className="ep-star ep-pop"
            style={after(when)}
            d="M0-40C4.8-12 12-4.8 40 0C12 4.8 4.8 12 0 40C-4.8 12-12 4.8-40 0C-12-4.8-4.8-12 0-40Z"
          />
        </g>
      ))}
      <g className="ep-pop" style={after(1.1)}>
        <rect className="ep-answer" x="136" y="78" width="160" height="98" rx="18" />
      </g>
      <Text x={154} y={96} from={1.4} widths={[122, 108, 122, 70]} step={13} />
      <g className="ep-pop" style={after(2.2)}>
        <circle className="ep-yes" cx="282" cy="164" r="17" />
        <path className="ep-tick" d="M274 165l5.5 5.5 11-12" />
      </g>
    </>
  );
}

const pictures: Record<Environment, () => ReactElement> = {
  library: LibraryPicture,
  review: ReviewPicture,
  write: WritePicture,
  tools: ToolsPicture,
  statistics: StatisticsPicture,
  ai: AiPicture,
};

/** What happens in an environment, drawn; it plays once when it appears. */
export function EnvironmentPicture({
  of,
  still = false,
}: {
  of: Environment;
  still?: boolean;
}) {
  const Picture = pictures[of];
  return (
    <svg
      className={`environment-picture ep-${of} ${still ? "is-still" : ""}`}
      viewBox="0 0 320 200"
      aria-hidden="true"
    >
      <Picture />
    </svg>
  );
}
