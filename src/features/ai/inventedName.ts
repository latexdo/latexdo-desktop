/*
 * A name for someone who wants to stay anonymous: it can be read and told apart,
 * but people are not called that. Real names are not built from these pieces, and
 * there are hundreds of millions of them, so that none is likely to be anyone's.
 */
const starts = "Zv Kv Vr Xl Qu Zr Vl Kz Tr Dr Gl Pl Skr Br".split(" ");
const middles = "zv kv xt lx rq zm nq vl gz kn xv zd".split(" ");
const ends = "x q zk xt rq lx nq".split(" ");
const vowels = "a e i o u".split(" ");

function pick<T>(from: readonly T[]): T {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return from[value[0] % from.length];
}

const word = () =>
  [starts, vowels, middles, vowels, ends].map((pieces) => pick(pieces)).join("");

export const inventName = () => ({ firstName: word(), lastName: word() });
