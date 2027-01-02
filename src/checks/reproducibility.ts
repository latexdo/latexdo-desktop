import type { Diagnostic, ReproducibilitySettings } from "../types";
import { countWords, finding, viewPaper, type PaperView } from "./paperView";

const repositoryLink =
  /(?:github\.com|gitlab\.|bitbucket\.org|codeberg\.org|zenodo|figshare|osf\.io|dryad|dataverse|huggingface\.co|kaggle\.com|softwareheritage|archive\.org|anonymous\.4open\.science|sourceforge\.net|\\github\b)/i;
const availability =
  /\b(?:(?:replication|reproduction|reproducibility|artifact|supplementary|companion) (?:package|material\w*|artifact|repository|website)|(?:code|data|artifact|software|materials?) (?:and \w+ )?availability|(?:are|is|made|be) (?:\w+ )?(?:publicly |freely |openly )?available|available (?:at|on|from|online|upon|under|as)|open[- ]sourced?|upon request)\b/i;

/** Where the paper talks about its experiments, or null when it has none. */
function evaluationLine(view: PaperView): number | null {
  const section = view.sections.find((item) =>
    /\b(?:evaluation|experiment\w*|results?|empirical|case stud(?:y|ies)|benchmark\w*)\b/i.test(
      item.title,
    ),
  );
  return section ? view.lineAt(section.start) : null;
}

const report = (line: number, message: string, detail: string, suggestion: string) =>
  finding(undefined, line, message, detail, suggestion);

// Hyperparameters, hardware, seeds and metrics only matter for papers that
// train or benchmark models; asking a user study for its GPU is noise.
export function looksLikeMachineLearning(content: string): boolean {
  const signals = content.match(
    /\b(?:train(?:ing|ed)?\s+(?:a|the|our)?\s*model|epochs?|learning\s+rate|batch\s+size|neural\s+network|fine-?tun(?:e|ed|ing)|optimizer|gradient\s+descent|loss\s+function)\b/gi,
  );
  return (signals?.length ?? 0) >= 3;
}

const trainingDetails: {
  setting: keyof ReproducibilitySettings;
  pattern: RegExp;
  message: string;
  suggestion: string;
}[] = [
  {
    setting: "checkHyperparameters",
    pattern:
      /\b(?:hyper-?param\w*|learning\s+rates?|batch\s+(?:sizes?|number)|epochs?|optimizers?|momentum|weight\s+decay|dropout|temperature|embedding\s+dim\w*|hidden\s+(?:size|dimension|units?)|number\s+of\s+(?:layers|heads)|parameter\s+settings?|configurations?|adamw?|sgd)\b/i,
    message: "No hyperparameters mentioned",
    suggestion: "List the learning rate, batch size, epochs and optimizer you used.",
  },
  {
    setting: "checkHardwareDetails",
    pattern:
      /\b(?:gpus?|cpus?|tpus?|nvidia|amd|intel|apple|tesla|a100|v100|h100|rtx|quadro|titan|xeon|epyc|\d+\s*(?:gb|tb)|ram|memory|processors?|clusters?|servers?|workstations?|laptops?|cloud|aws|azure|colab|kaggle|run-?time|(?:training|wall[- ]clock)\s+(?:time|duration)|hardware)\b/i,
    message: "No hardware mentioned",
    suggestion:
      "Say what the experiments ran on: GPU or CPU model, memory, running time.",
  },
  {
    setting: "checkRandomSeeds",
    pattern: /\b(?:seeds?|seeded|deterministic\w*|repetitions?|runs|repeated)\b/i,
    message: "No random seeds or repeated runs mentioned",
    suggestion: "Say which seeds you used, or how many runs each result averages.",
  },
  {
    setting: "checkEvaluationMetrics",
    pattern:
      /\b(?:metrics?|accurac\w*|f1|f-?score|f-?measure|precision|recall|auc|auroc|auprc|mse|rmse|mae|bleu|rouge|perplexity|loss|error\s+rates?|mean\s+average\s+precision|map|iou|speed-?up|throughput|latency|significan\w*|confidence\s+intervals?|standard\s+deviations?|pass\s+rate|success\s+rate)\b/i,
    message: "No evaluation metric mentioned",
    suggestion: "Name the metrics you report and say how each is computed.",
  },
];

export function runReproducibilityChecks(
  content: string,
  settings: ReproducibilitySettings,
): Diagnostic[] {
  if (!settings.enabled || !content) return [];
  const view = viewPaper(content);
  if (view.kind !== "paper" || !view.english) return [];
  const machineLearning = looksLikeMachineLearning(view.prose);
  const evaluation = evaluationLine(view);
  // Only a paper that reports experiments has something to reproduce, and a
  // first draft has not got to this yet.
  if ((evaluation === null && !machineLearning) || countWords(view.prose) < 800)
    return [];

  const line = evaluation ?? view.abstract?.line ?? 1;
  const diagnostics: Diagnostic[] = [];
  const linked = repositoryLink.test(view.body);
  const available = linked || availability.test(view.prose);

  if (settings.checkCodeLink && !available) {
    diagnostics.push(
      report(
        line,
        "No link to code or a replication package found",
        "The paper reports experiments, but LatexDo found no repository link (GitHub, Zenodo, Figshare, OSF …) and no sentence saying what is available.",
        "Link the code and data, or say why they cannot be shared.",
      ),
    );
  }

  if (settings.checkDatasetLink && !available) {
    const mentions = [...view.prose.matchAll(/\bdata-?\s?sets?\b/gi)];
    const cited = mentions.some((mention) =>
      view.citations.some(
        (citation) =>
          citation.start > mention.index - 200 && citation.start < mention.index + 200,
      ),
    );
    if (mentions.length >= 3 && !cited)
      diagnostics.push(
        report(
          view.lineAt(mentions[0]!.index),
          "The paper uses a dataset but gives no citation or link for it",
          "None of the places that mention a dataset cite it or link to it.",
          "Cite the dataset, or give the address where it can be downloaded.",
        ),
      );
  }

  if (settings.checkLicenseMentioned) {
    const release =
      /\b(?:we|our)\b[^.]{0,80}\b(?:releas\w+|open-?\s?sourc\w+|publicly available)\b/i.exec(
        view.prose,
      );
    if (
      release &&
      !/\b(?:licen[sc]\w*|mit|apache|bsd|a?gpl\w*|lgpl|cc[- ]by\w*|cc0|creative commons)\b/i.test(
        view.prose,
      )
    )
      diagnostics.push(
        report(
          view.lineAt(release.index),
          "The paper releases something but names no license",
          "Without a license, others may not know if they can reuse it. The repository may already state one.",
          'Name it here, e.g. "released under the MIT License".',
        ),
      );
  }

  if (!machineLearning) return diagnostics;
  for (const detail of trainingDetails) {
    if (!settings[detail.setting] || detail.pattern.test(view.prose)) continue;
    diagnostics.push(
      report(
        line,
        detail.message,
        "The paper appears to train a model, and others need this to repeat it. LatexDo looks for usual terms and may miss other wording.",
        detail.suggestion,
      ),
    );
  }
  return diagnostics;
}
