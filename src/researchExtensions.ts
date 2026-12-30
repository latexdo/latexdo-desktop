import type { LatexDoExtensionManifest, LatexDoExtensionSnippet } from "./extensions";

/*
 * What a researcher writes again and again beside the prose: statistics,
 * study designs, systematic reviews and proposals.
 */

/** Left out of the store: they have little to do with writing research. */
export const retiredExtensionIds: ReadonlySet<string> = new Set([
  "latexdo.academic-cv",
  "latexdo.code-listings",
  "latexdo.units-chemistry",
]);

/** Plain LaTeX with <<1:places to fill in>>, as an editor snippet. */
const snippet = (
  label: string,
  detail: string,
  documentation: string,
  latex: string,
): LatexDoExtensionSnippet => ({
  label,
  detail,
  documentation,
  insertText: latex
    .trim()
    .replace(/[\\$}]/g, "\\$&")
    .replace(/<<(\d+):(.*?)>>/g, "${$1:$2}"),
});

const pack = (
  about: Pick<
    LatexDoExtensionManifest,
    "id" | "name" | "description" | "category" | "tags" | "contributes"
  > &
    Partial<LatexDoExtensionManifest>,
): LatexDoExtensionManifest => ({
  schemaVersion: 1,
  kind: "extension",
  version: "1.0.0",
  author: "LatexDo",
  ...about,
});

export const researchExtensions: LatexDoExtensionManifest[] = [
  pack({
    id: "latexdo.statistics-reporting",
    name: "Statistics Reporting",
    description:
      "Test results written as journals ask for them: t-tests, ANOVA, correlations and regressions with effect sizes and confidence intervals.",
    category: "writing",
    tags: ["statistics", "apa", "effect-size"],
    contributes: {
      snippets: [
        snippet(
          "ttest",
          "t-test",
          "A t-test with its means, effect size and confidence interval.",
          String.raw`<<1:Group A>> ($M = <<2:4.21>>$, $SD = <<3:0.80>>$) differed from <<4:group B>> ($M = <<5:3.76>>$, $SD = <<6:0.91>>$), $t(<<7:58>>) = <<8:2.03>>$, $p = <<9:.047>>$, $d = <<10:0.53>>$, 95\% CI $[<<11:0.01>>, <<12:1.04>>]$.`,
        ),
        snippet(
          "mannwhitney",
          "Mann–Whitney U test",
          "For two groups that are not normally distributed.",
          String.raw`<<1:Group A>> ($Mdn = <<2:12>>$) scored higher than <<3:group B>> ($Mdn = <<4:9>>$), $U = <<5:312.5>>$, $n_1 = <<6:30>>$, $n_2 = <<7:30>>$, $p = <<8:.041>>$, rank-biserial $r = <<9:.31>>$.`,
        ),
        snippet(
          "anova",
          "ANOVA",
          "An analysis of variance with partial eta squared.",
          String.raw`There was an effect of <<1:condition>> on <<2:completion time>>, $F(<<3:2>>, <<4:87>>) = <<5:4.18>>$, $p = <<6:.018>>$, $\eta_p^2 = <<7:.09>>$.`,
        ),
        snippet(
          "correlation",
          "Correlation",
          "A correlation with its confidence interval.",
          String.raw`<<1:Experience>> correlated with <<2:accuracy>>, $r(<<3:98>>) = <<4:.34>>$, 95\% CI $[<<5:.15>>, <<6:.50>>]$, $p <<7:< .001>>$.`,
        ),
        snippet(
          "chisquare",
          "Chi-square test",
          "An association between two categories, with Cramér's V.",
          String.raw`<<1:Tool use>> depended on <<2:experience>>, $\chi^2(<<3:2>>, N = <<4:120>>) = <<5:7.90>>$, $p = <<6:.019>>$, Cram\'er's $V = <<7:.26>>$.`,
        ),
        snippet(
          "regressiontable",
          "Regression table",
          "Coefficients with standard errors and intervals. Needs booktabs.",
          String.raw`
\begin{table}[t]
  \centering
  \caption{<<1:Predictors of the outcome>>}
  \label{tab:<<2:regression>>}
  \begin{tabular}{lrrrr}
    \toprule
    Predictor & $b$ & $SE$ & 95\% CI & $p$ \\
    \midrule
    Intercept & <<3:1.20>> & <<4:0.31>> & $[<<5:0.59>>, <<6:1.81>>]$ & <<7:$<.001$>> \\
    <<8:Experience>> & <<9:0.42>> & <<10:0.12>> & $[<<11:0.18>>, <<12:0.66>>]$ & <<13:.001>> \\
    \bottomrule
  \end{tabular}

  \smallskip
  {\footnotesize $N = <<14:120>>$, $R^2 = <<15:.24>>$, adjusted $R^2 = <<16:.23>>$.}
\end{table}`,
        ),
        snippet(
          "samplesize",
          "Why this sample size",
          "The power analysis behind the number of participants.",
          String.raw`An a priori power analysis showed that $<<1:64>>$ participants per group are needed to detect an effect of $d = <<2:0.50>>$ with $<<3:80>>\%$ power at $\alpha = <<4:.05>>$ (two-sided). We expected this effect from <<5:earlier work>>.`,
        ),
      ],
    },
  }),
  pack({
    id: "latexdo.systematic-review",
    name: "Systematic Review",
    description:
      "Everything a systematic literature review must show: the PRISMA flow diagram, search strings, selection criteria and the table of studies.",
    category: "workflow",
    tags: ["prisma", "literature-review", "slr"],
    contributes: {
      snippets: [
        snippet(
          "prismaflow",
          "PRISMA flow diagram",
          "From the records found to the studies included. Needs tikz.",
          String.raw`
\begin{figure}[t]
  \centering
  \begin{tikzpicture}[
      box/.style={draw, rounded corners=2pt, text width=5.2cm, align=center, inner sep=6pt},
      gone/.style={box, text width=4.6cm}
    ]
    \node[box] (found) at (0, 0) {Records found\\($n = <<1:1240>>$)};
    \node[box] (screened) at (0, -2) {Records screened\\($n = <<2:980>>$)};
    \node[box] (read) at (0, -4) {Full texts read\\($n = <<3:112>>$)};
    \node[box] (kept) at (0, -6) {Studies included\\($n = <<4:38>>$)};
    \node[gone] (twice) at (6.6, 0) {Duplicates removed\\($n = <<5:260>>$)};
    \node[gone] (title) at (6.6, -2) {Excluded by title and abstract\\($n = <<6:868>>$)};
    \node[gone] (text) at (6.6, -4) {Excluded by full text\\($n = <<7:74>>$)};
    \draw[-stealth] (found) -- (screened);
    \draw[-stealth] (screened) -- (read);
    \draw[-stealth] (read) -- (kept);
    \draw[-stealth] (found) -- (twice);
    \draw[-stealth] (screened) -- (title);
    \draw[-stealth] (read) -- (text);
  \end{tikzpicture}
  \caption{How the studies were selected (PRISMA 2020).}
  \label{fig:<<8:prisma>>}
\end{figure}`,
        ),
        snippet(
          "searchstrings",
          "Search strings",
          "What was searched, where and when. Needs booktabs.",
          String.raw`
\begin{table}[t]
  \centering
  \caption{Databases, search strings and results}
  \label{tab:<<1:search>>}
  \begin{tabular}{lp{0.5\linewidth}lr}
    \toprule
    Database & Search string & Date & Results \\
    \midrule
    <<2:Scopus>> & <<3:("code review" OR "patch review") AND (quality OR defect)>> & <<4:2026-01-15>> & <<5:640>> \\
    <<6:OpenAlex>> & <<7:the same, in title and abstract>> & <<8:2026-01-15>> & <<9:600>> \\
    \bottomrule
  \end{tabular}
\end{table}`,
        ),
        snippet(
          "selectioncriteria",
          "Inclusion and exclusion criteria",
          "Numbered, so that every excluded study can name its reason.",
          String.raw`
\paragraph{Inclusion criteria.}
\begin{enumerate}
  \item[I1] <<1:The study reports empirical data.>>
  \item[I2] <<2:It was peer reviewed.>>
\end{enumerate}
\paragraph{Exclusion criteria.}
\begin{enumerate}
  \item[E1] <<3:The full text is not available.>>
  \item[E2] <<4:A later study reports the same data.>>
\end{enumerate}`,
        ),
        snippet(
          "studiestable",
          "Table of included studies",
          "One row for each study. Needs booktabs.",
          String.raw`
\begin{table*}[t]
  \centering
  \caption{Included studies}
  \label{tab:<<1:studies>>}
  \begin{tabular}{llrp{0.24\linewidth}p{0.3\linewidth}}
    \toprule
    Study & Method & $N$ & Measure & Main result \\
    \midrule
    <<2:Author (2025)>> & <<3:Experiment>> & <<4:64>> & <<5:Defects found>> & <<6:More defects with a checklist>> \\
    \bottomrule
  \end{tabular}
\end{table*}`,
        ),
        snippet(
          "agreement",
          "Agreement between reviewers",
          "How two people selected or coded the studies.",
          String.raw`Two authors independently assessed <<1:all>> <<2:112>> studies. They agreed on <<3:91>>\% (Cohen's $\kappa = <<4:.81>>$); disagreements were resolved by <<5:discussion>>.`,
        ),
      ],
    },
  }),
  pack({
    id: "latexdo.study-design",
    name: "Study Design",
    description:
      "The parts reviewers look for first: research questions, hypotheses, variables, participants and an honest threats to validity section.",
    category: "writing",
    tags: ["methods", "validity", "hypotheses"],
    contributes: {
      snippets: [
        snippet(
          "researchquestions",
          "Research questions",
          "Numbered questions, each with its reason.",
          String.raw`
\begin{description}
  \item[RQ1] \textbf{<<1:Does the tool help developers find defects?>>} <<2:We ask this because earlier studies measured only speed.>>
  \item[RQ2] \textbf{<<3:For whom does it help most?>>} <<4:The answer tells teams when to adopt it.>>
\end{description}`,
        ),
        snippet(
          "hypotheses",
          "Hypotheses",
          "A null hypothesis and its alternative.",
          String.raw`
\begin{description}
  \item[$H_0$] <<1:Developers find as many defects with the tool as without it.>>
  \item[$H_1$] <<2:Developers find more defects with the tool.>>
\end{description}`,
        ),
        snippet(
          "variables",
          "Table of variables",
          "What was changed, measured and held constant. Needs booktabs.",
          String.raw`
\begin{table}[t]
  \centering
  \caption{Variables of the study}
  \label{tab:<<1:variables>>}
  \begin{tabular}{llp{0.45\linewidth}}
    \toprule
    Variable & Role & How it was measured \\
    \midrule
    <<2:Tool>> & Independent & <<3:With or without the tool>> \\
    <<4:Defects found>> & Dependent & <<5:Share of the seeded defects>> \\
    <<6:Experience>> & Control & <<7:Years of professional work>> \\
    \bottomrule
  \end{tabular}
\end{table}`,
        ),
        snippet(
          "participants",
          "Participants",
          "Who took part, how they were found, and their consent.",
          String.raw`We recruited <<1:64>> participants through <<2:mailing lists>> (<<3:21>> women, <<4:41>> men, <<5:2>> non-binary; age $M = <<6:31.4>>$, $SD = <<7:6.2>>$). <<8:Two>> were excluded because <<9:they did not finish the task>>. All gave informed consent and received <<10:15 euros>>. The study was approved by <<11:the ethics board (no.\ 2026-14)>>.`,
        ),
        snippet(
          "threats",
          "Threats to validity",
          "The four kinds, each with what was done about it.",
          String.raw`
\section{Threats to Validity}
\paragraph{Construct validity.} <<1:Does the measure stand for what we claim? We used \ldots>>
\paragraph{Internal validity.} <<2:Could something else explain the result? We randomised \ldots>>
\paragraph{External validity.} <<3:For whom does it hold? Our participants were \ldots>>
\paragraph{Conclusion validity.} <<4:Is the statistical inference sound? We \ldots>>`,
        ),
      ],
    },
  }),
  pack({
    id: "latexdo.grant-proposal",
    kind: "template",
    name: "Grant Proposal",
    description:
      "A research proposal with its aims, state of the art, work packages, a timeline, the risks and the budget, ready to fill in.",
    category: "templates",
    tags: ["proposal", "funding", "project"],
    contributes: {
      templates: [
        {
          id: "grant-proposal",
          name: "Grant Proposal",
          summary: "Aims, work packages, timeline, risks and budget on a few pages.",
          files: "main.tex, references.bib",
          mainTex: String.raw`\documentclass[11pt,a4paper]{article}
\usepackage[T1]{fontenc}
\usepackage[margin=2.5cm]{geometry}
\usepackage{booktabs}
\usepackage{tikz}
\usepackage[hidelinks]{hyperref}

\title{Project Title}
\author{Principal Investigator\\Institution}
\date{\today}

\begin{document}
\maketitle

\begin{abstract}
The problem, why it matters now, what the project will do, and what will be
different afterwards. Write it last, for a reader from another field.
\end{abstract}

\section{Aims}
\begin{enumerate}
  \item First aim, with a result that can be checked.
  \item Second aim.
\end{enumerate}

\section{State of the Art}
What is known, what is missing, and why it can be answered now~\cite{example}.

\section{Work Plan}
\subsection*{WP1: First work package (months 1--12)}
\textbf{Task.} What is done. \textbf{Result.} What exists at the end.

\subsection*{WP2: Second work package (months 7--24)}
\textbf{Task.} What is done. \textbf{Result.} What exists at the end.

\begin{figure}[h]
  \centering
  \begin{tikzpicture}[x=0.45cm, y=0.8cm]
    \foreach \when in {0,6,...,24} {
      \draw[gray!50] (\when, 0.3) -- (\when, -2.3);
      \node[above] at (\when, 0.3) {\small \when};
    }
    \fill[gray!60, rounded corners=2pt] (0, -0.3) rectangle (12, -0.8);
    \fill[gray!60, rounded corners=2pt] (6, -1.4) rectangle (24, -1.9);
    \node[left] at (-0.3, -0.55) {WP1};
    \node[left] at (-0.3, -1.65) {WP2};
  \end{tikzpicture}
  \caption{Timeline in months}
\end{figure}

\section{Risks}
\begin{tabular}{p{0.4\linewidth}lp{0.4\linewidth}}
  \toprule
  Risk & Chance & What we do then \\
  \midrule
  Too few participants & Medium & A second site joins in month 6 \\
  \bottomrule
\end{tabular}

\section{Budget}
\begin{tabular}{lr}
  \toprule
  Item & Amount \\
  \midrule
  Doctoral researcher, 24 months & 0 \\
  Equipment & 0 \\
  Travel and open access & 0 \\
  \midrule
  Total & 0 \\
  \bottomrule
\end{tabular}

\bibliographystyle{plain}
\bibliography{references}
\end{document}
`,
          bibTex: String.raw`@article{example,
  author  = {Author, Anna},
  title   = {An Example to Replace},
  journal = {Journal},
  year    = {2026}
}
`,
        },
      ],
    },
  }),
];
