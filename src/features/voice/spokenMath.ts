/**
 * A formula as it is read aloud, in LaTeX: "x squared over two" is
 * \frac{x^{2}}{2}. "Over" takes what stands beside it up to the next plus,
 * minus or equals; "all over" takes everything before it.
 */
const greek =
  "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega".split(
    " ",
  );
const capitalGreek = "gamma delta theta lambda xi pi sigma upsilon phi psi omega".split(
  " ",
);
const numbers =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(
    " ",
  );
const functions =
  "log ln exp max min sin cos tan det dim sinh cosh tanh arcsin arccos arctan".split(
    " ",
  );
const spokenFunctions: Record<string, string> = {
  sine: "sin",
  cosine: "cos",
  tangent: "tan",
  logarithm: "log",
  maximum: "max",
  minimum: "min",
};
const shortWords = /^(is|of|if|or|as|at|by|to|in|an|we|be)$/;
/** Between two sides, the longest first. */
const between: [string, string][] = [
  ["is less than or equal to", "\\le"],
  ["less than or equal to", "\\le"],
  ["is greater than or equal to", "\\ge"],
  ["greater than or equal to", "\\ge"],
  ["is approximately equal to", "\\approx"],
  ["is not equal to", "\\ne"],
  ["not equal to", "\\ne"],
  ["is approximately", "\\approx"],
  ["approximately", "\\approx"],
  ["is proportional to", "\\propto"],
  ["is less than", "<"],
  ["less than", "<"],
  ["is greater than", ">"],
  ["greater than", ">"],
  ["is equal to", "="],
  ["equal to", "="],
  ["plus or minus", "\\pm"],
  ["is an element of", "\\in"],
  ["element of", "\\in"],
  ["is in", "\\in"],
  ["subset of", "\\subseteq"],
  ["goes to", "\\to"],
  ["equals", "="],
  ["equal", "="],
  ["plus", "+"],
  ["minus", "-"],
  ["times", "\\times"],
  ["cross", "\\times"],
  ["dot", "\\cdot"],
  ["union", "\\cup"],
  ["intersection", "\\cap"],
  ["implies", "\\Rightarrow"],
  ["comma", ","],
  ["in", "\\in"],
];
const accents: Record<string, string> = { hat: "hat", bar: "bar", tilde: "tilde" };
/** What speech recognition writes as signs is read as words. */
const signs: [RegExp, string][] = [
  [/²/g, " squared "],
  [/³/g, " cubed "],
  [/\^/g, " to the "],
  [/_/g, " sub "],
  [/√/g, " root "],
  [/∞/g, " infinity "],
  [/≤|<=/g, " less than or equal to "],
  [/≥|>=/g, " greater than or equal to "],
  [/≠/g, " not equal to "],
  [/≈/g, " approximately "],
  [/±/g, " plus or minus "],
  [/=/g, " equals "],
  [/\+/g, " plus "],
  [/[−–]|(?<=\s|\d|^)-(?=\s|\d|$)/g, " minus "],
  [/[×*]/g, " times "],
  [/[÷/]/g, " over "],
  [/</g, " less than "],
  [/>/g, " greater than "],
  [/\(/g, " open paren "],
  [/\)/g, " close paren "],
  [/,(?!\d)/g, " "],
];

export function spokenMath(said: string): string {
  let text = ` ${said} `;
  for (const [sign, words] of signs) text = text.replace(sign, words);
  const tokens = text.match(/\d+(?:[.,]\d+)*|[\p{L}]+/gu) ?? [];
  // Letters said one by one are often heard as capitals. They are meant when
  // some are and some are not, or after the word "capital".
  const letters = tokens.filter((token) => /^\p{L}$/u.test(token));
  const together = tokens.some(
    (token) => /^\p{Ll}{2}$/u.test(token) && !shortWords.test(token),
  );
  if (!together && letters.every((letter) => letter === letter.toUpperCase()))
    tokens.forEach((token, i) => {
      if (token.length === 1) tokens[i] = token.toLowerCase();
    });
  let at = 0;

  const next = () => tokens[at]?.toLowerCase();
  /** Goes past these words, if they come next. */
  const take = (...phrases: string[]) => {
    for (const phrase of phrases) {
      const words = phrase.split(" ");
      if (words.every((word, i) => tokens[at + i]?.toLowerCase() === word)) {
        at += words.length;
        return true;
      }
    }
    return false;
  };
  const isNext = (...phrases: string[]) => {
    const here = at;
    const found = take(...phrases);
    at = here;
    return found;
  };
  const operator = () => between.find(([words]) => take(words))?.[1];

  const closes = () =>
    isNext(
      "close paren",
      "close parenthesis",
      "close bracket",
      "end root",
      "end fraction",
      "end power",
      "end sub",
      "all over",
      "over",
      "divided by",
    );

  /** One thing, without what is raised or lowered on it. */
  const thing = (): string => {
    if (take("open paren", "open parenthesis", "open bracket")) {
      const inside = all();
      take("close paren", "close parenthesis", "close bracket");
      return `(${inside})`;
    }
    if (
      take("the square root of", "square root of", "the root of", "root of", "root")
    ) {
      const inside = take("all") ? all() : factor();
      take("end root");
      return `\\sqrt{${inside}}`;
    }
    for (const [name, sign] of [
      ["sum", "\\sum"],
      ["product", "\\prod"],
      ["integral", "\\int"],
    ] as const)
      if (take(`the ${name}`, name)) {
        let limits = "";
        if (take("from")) limits = `_{${until("to")}}^{${bound()}}`;
        else if (take("over")) limits = `_{${bound()}}`;
        take("of");
        return sign + limits;
      }
    if (take("the limit as", "limit as")) return `\\lim_{${until("of")}}`;
    if (take("minus", "negative")) return `-${factor()}`;
    if (take("one half", "a half")) return "\\frac{1}{2}";
    if (take("infinity")) return "\\infty";
    if (take("partial")) return "\\partial ";
    if (take("nabla", "gradient of")) return "\\nabla ";
    const capital = take("capital", "big", "uppercase");
    const word = tokens[at++];
    if (word === undefined) return "";
    const low = word.toLowerCase();
    if (/^\d/.test(word)) return word;
    if (capital && capitalGreek.includes(low))
      return `\\${low[0]!.toUpperCase()}${low.slice(1)}`;
    if (greek.includes(low)) return `\\${low}`;
    if (numbers.includes(low)) return String(numbers.indexOf(low));
    const name = spokenFunctions[low] ?? low;
    if (functions.includes(name)) {
      take("of");
      return `\\${name} ${at < tokens.length ? factor() : ""}`.trimEnd();
    }
    if (word.length === 1) return capital ? word.toUpperCase() : word;
    // "mc" is m times c; a word is a word.
    return word.length === 2 && !shortWords.test(low) ? word : `\\mathrm{${word}}`;
  };

  /** All up to a word that ends it. */
  const until = (word: string): string => {
    const parts: string[] = [];
    while (at < tokens.length && !take(word)) parts.push(operator() ?? factor());
    return join(parts);
  };

  /** The upper end of a sum: "n" in "to n of x", which is no function of x. */
  const bound = (): string => {
    const parts = [factor(false)];
    for (let sign = operator(); sign; sign = operator())
      parts.push(sign, factor(false));
    return join(parts);
  };

  /** What is small: "n", or "n plus one" when it says where it ends. */
  const small = (end: string): string => {
    const here = at;
    const parts: string[] = [];
    while (at < tokens.length && !isNext(end)) parts.push(operator() ?? factor());
    if (take(end)) return join(parts);
    at = here;
    return take("minus", "negative") ? `-${thing()}` : thing();
  };

  /** One thing with its powers and indices. */
  const factor = (mayTake = true): string => {
    let value = thing();
    for (;;) {
      if (take("squared")) value = raised(value, "2");
      else if (take("cubed")) value = raised(value, "3");
      else if (take("to the power of", "to the power", "to the"))
        value = raised(value, small("end power"));
      else if (take("sub", "subscript"))
        value = `${one(value, "_")}_{${small("end sub")}}`;
      else if (take("prime")) value = value.includes("^") ? `{${value}}'` : `${value}'`;
      else if (take("factorial")) value += "!";
      else if (next() && next()! in accents)
        value = `\\${accents[tokens[at++]!.toLowerCase()]}{${value}}`;
      // "f of x"
      else if (mayTake && /^[a-zA-Z](_\{.*\})?'*$/.test(value) && take("of")) {
        const inside = factor();
        value += /^\(.*\)$/.test(inside) ? inside : `(${inside})`;
      } else return value;
    }
  };

  /** Everything, up to what closes it. */
  const all = (top = false): string => {
    let parts: string[] = [];
    /** Where the run of factors began that "over" divides. */
    let run = 0;
    const factors = () => {
      const from = parts.length;
      while (
        at < tokens.length &&
        !closes() &&
        !between.some(([words]) => isNext(words))
      )
        parts.push(factor());
      return parts.splice(from);
    };
    while (at < tokens.length) {
      const before = at;
      if (take("the fraction")) {
        const above = all(true);
        take("over", "divided by");
        const bottom = all();
        take("end fraction");
        parts.push(`\\frac{${above}}{${bottom}}`);
        continue;
      }
      if (top && isNext("over", "divided by")) break;
      if (take("all over")) parts = [`\\frac{${join(parts)}}{${join(factors())}}`];
      else if (take("over", "divided by")) {
        const above = parts.splice(run);
        parts.push(`\\frac{${join(above)}}{${join(factors())}}`);
      } else if (closes()) break;
      else {
        const sign = parts.length > run || !isNext("minus") ? operator() : undefined;
        if (sign) {
          parts.push(sign);
          run = parts.length;
        } else parts.push(factor());
      }
      if (at === before) at += 1;
    }
    return join(parts);
  };

  let result = all();
  // A bracket was closed that was never opened.
  while (at < tokens.length) {
    at += 1;
    result = join([result, all()]);
  }
  return result;
}

/** TeX takes one power and one index; for more, what has one is put together. */
const one = (value: string, sign: "^" | "_") =>
  value.includes(sign) || (sign === "^" && value.includes("'")) ? `{${value}}` : value;

const raised = (value: string, power: string) =>
  /^\frac/.test(value)
    ? `\left(${value}\right)^{${power}}`
    : `${one(value, "^")}^{${power}}`;

/** Signs have room around them; letters stand together. */
function join(parts: string[]): string {
  let text = "";
  for (const part of parts) {
    if (!part) continue;
    const sign =
      /^([=<>+,-]|\\(le|ge|ne|approx|propto|pm|in|subseteq|to|times|cdot|cup|cap|Rightarrow))$/;
    if (!text) text = part;
    else if (part === ",") text += ",";
    else if (sign.test(part) || / $/.test(text)) text = `${text.trimEnd()} ${part}`;
    else if (sign.test(text.split(" ").at(-1)!) || /,$/.test(text)) text += ` ${part}`;
    // \alpha x, not \alphax.
    else if (/\\[a-zA-Z]+$/.test(text) && /^[a-zA-Z]/.test(part)) text += ` ${part}`;
    else if (
      /^\\(sin|cos|tan|log|ln|exp|max|min)\b/.test(part) ||
      /^\\(sum|prod|int|lim)/.test(text)
    )
      text += ` ${part}`;
    else text += part;
  }
  return text.trim();
}
