/*
 * A template drawn as the top of the page it produces, so an article, a set of
 * slides and a letter can be told apart at a glance.
 */

import type { ReactNode } from "react";

type Bar = [x: number, y: number, width: number];

/** Lines of text. */
function Text({ bars }: { bars: Bar[] }) {
  return (
    <>
      {bars.map(([x, y, width]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={width} height={2} rx={1} />
      ))}
    </>
  );
}

function Heading({ x, y, width }: { x: number; y: number; width: number }) {
  return <rect className="ink" x={x} y={y} width={width} height={3} rx={1} />;
}

/** A centered title and its author. */
function Title() {
  return (
    <>
      <rect className="ink" x={44} y={22} width={72} height={4.5} rx={1} />
      <Text bars={[[64, 31, 32]]} />
    </>
  );
}

/** A booktabs table: three rules and rows of cells. */
function Table({ y, rows }: { y: number; rows: number }) {
  return (
    <>
      <rect className="ink" x={42} y={y} width={76} height={1} />
      <rect className="ink" x={42} y={y + 8} width={76} height={0.7} />
      <rect className="ink" x={42} y={y + 10 + rows * 6} width={76} height={1} />
      {Array.from({ length: rows + 1 }, (_, row) => {
        const top = y + 3 + row * 6 + (row ? 2 : 0);
        return (
          <Text
            key={row}
            bars={[
              [44, top, 24],
              [80, top, 12],
              [102, top, 12],
            ]}
          />
        );
      })}
    </>
  );
}

const article = (
  <>
    <Title />
    <Text
      bars={[
        [48, 41, 64],
        [48, 46, 64],
        [48, 51, 40],
      ]}
    />
    <Heading x={36} y={61} width={34} />
    <Text
      bars={[
        [36, 69, 88],
        [36, 74, 88],
        [36, 79, 88],
        [36, 84, 60],
        [36, 92, 88],
        [36, 97, 88],
      ]}
    />
  </>
);

const report = (
  <>
    <Title />
    <Heading x={36} y={42} width={40} />
    <Text
      bars={[
        [36, 50, 88],
        [36, 55, 64],
      ]}
    />
    <Table y={65} rows={3} />
  </>
);

const drawings: Record<string, ReactNode> = {
  article,
  research: (
    <>
      <Title />
      <Text
        bars={[
          [48, 39, 64],
          [48, 44, 50],
        ]}
      />
      <Heading x={36} y={53} width={28} />
      <Table y={62} rows={2} />
      <Text
        bars={[
          [36, 92, 88],
          [36, 97, 88],
        ]}
      />
    </>
  ),
  notes: (
    <>
      <Title />
      <rect className="tint" x={36} y={42} width={88} height={20} rx={1} />
      <rect className="accent" x={36} y={42} width={2} height={20} />
      <Heading x={43} y={46} width={26} />
      <Text
        bars={[
          [43, 52, 74],
          [43, 57, 46],
        ]}
      />
      <Heading x={36} y={69} width={24} />
      <Text
        bars={[
          [64, 69.5, 60],
          [36, 75, 88],
          [36, 84, 88],
          [36, 89, 72],
        ]}
      />
      <rect className="ink" x={119} y={87} width={5} height={5} />
    </>
  ),
  letter: (
    <>
      <Text
        bars={[
          [90, 22, 34],
          [90, 27, 26],
          [90, 35, 22],
          [36, 44, 34],
          [36, 49, 28],
          [36, 61, 24],
          [36, 70, 88],
          [36, 75, 88],
          [36, 80, 88],
          [36, 85, 50],
          [84, 95, 24],
        ]}
      />
    </>
  ),
  response: (
    <>
      <Title />
      <Heading x={36} y={42} width={30} />
      {[50, 76].map((y) => (
        <g key={y}>
          <Text
            bars={[
              [36, y, 80],
              [36, y + 5, 56],
            ]}
          />
          <rect className="accent" x={44} y={y + 11} width={1.5} height={11} />
          <Text
            bars={[
              [49, y + 12, 75],
              [49, y + 17, 62],
            ]}
          />
        </g>
      ))}
    </>
  ),
  "business-proposal": report,
  "board-report": report,
  "policy-document": report,
  "technical-brief": report,
};

const slides = (
  <>
    <rect className="page" x={22} y={18} width={116} height={65} rx={2} />
    <path className="accent" d="M24 18h112a2 2 0 0 1 2 2v11H22V20a2 2 0 0 1 2-2Z" />
    <rect className="page" x={29} y={23} width={46} height={3.5} rx={1} />
    {[41, 51, 61].map((y, index) => (
      <g key={y}>
        <circle className="accent" cx={33} cy={y + 1.5} r={1.8} />
        <Text bars={[[39, y + 0.5, [70, 82, 54][index]!]]} />
      </g>
    ))}
    <rect className="tint" x={22} y={77} width={116} height={6} />
  </>
);

export function TemplateThumbnail({ templateId }: { templateId: string }) {
  return (
    <svg
      className="template-thumbnail"
      viewBox="0 0 160 100"
      preserveAspectRatio="xMidYMin slice"
      aria-hidden="true"
      focusable="false"
    >
      {templateId === "beamer" ? (
        slides
      ) : (
        <>
          <rect className="page" x={26} y={12} width={108} height={100} rx={1.5} />
          {drawings[templateId] ?? article}
        </>
      )}
    </svg>
  );
}
