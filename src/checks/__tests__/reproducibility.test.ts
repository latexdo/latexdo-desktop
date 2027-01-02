import { describe, expect, it } from "vitest";
import { messages, paper, words } from "./paperFixture";

const link = "The code is available at \\url{https://github.com/example/sprout}.";
const unlinked = (body = "") => paper({ body }).replace(link, "");

describe("code and data", () => {
  it("asks for a link only when experiments are reported", () => {
    expect(messages(unlinked())).toEqual([
      "No link to code or a replication package found",
    ]);
    expect(messages(unlinked().replace("{Evaluation}", "{Outlook}"))).toEqual([]);
  });

  it.each([
    "\\url{https://zenodo.org/records/1}",
    "\\footnote{\\url{https://anonymous.4open.science/r/x}}",
    "A replication package accompanies this paper.",
    "The materials are publicly available.",
    "Data are available upon request.",
  ])("accepts %s", (sentence) => {
    expect(messages(unlinked(sentence))).toEqual([]);
  });

  it("does not take the words source code for a link", () => {
    expect(messages(unlinked("We read source code in a codebase."))).toEqual([
      "No link to code or a replication package found",
    ]);
  });

  it("asks where an uncited dataset comes from", () => {
    const text = "The dataset is large. The dataset is old. The dataset is clean.";
    expect(messages(unlinked(text))).toContain(
      "The paper uses a dataset but gives no citation or link for it",
    );
    expect(messages(unlinked(`${text} It comes from Green~\\cite{g}.`))).toEqual([
      "No link to code or a replication package found",
    ]);
  });

  it("asks for a license only when something is released", () => {
    expect(messages(paper({ body: "We release the planner." }))).toEqual([
      "The paper releases something but names no license",
    ]);
    expect(
      messages(paper({ body: "We release the planner under the MIT licence." })),
    ).toEqual([]);
  });
});

describe("model training", () => {
  const training = "We train a model with a neural network and gradient descent.";
  it("asks for details only in papers that train a model", () => {
    expect(messages(paper({ body: training }))).toEqual([
      "No hyperparameters mentioned",
      "No hardware mentioned",
      "No random seeds or repeated runs mentioned",
      "No evaluation metric mentioned",
    ]);
  });
  it("is satisfied when they are given", () => {
    const details =
      "Learning rates were tuned on two GPUs with fixed random seeds, and accuracy is reported.";
    expect(messages(paper({ body: `${training} ${details}` }))).toEqual([]);
  });
  it("can be switched off one by one", () => {
    expect(
      messages(paper({ body: training }), {
        checkHyperparameters: false,
        checkRandomSeeds: false,
        checkEvaluationMetrics: false,
      }),
    ).toEqual(["No hardware mentioned"]);
  });
});

it("waits until a draft has some text", () => {
  expect(
    messages(
      `\\documentclass{article}\\begin{document}\\begin{abstract}x\\end{abstract}\\section{Evaluation}${words(50)}\\end{document}`,
    ),
  ).toEqual([]);
});
