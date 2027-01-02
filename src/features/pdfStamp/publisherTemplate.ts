/* Whether a paper is written for a conference or a journal. */
import { viewPaper } from "../../checks/paperView";

/** Classes anyone writes anything with. Every other class may be a publisher's. */
const plainClass =
  /^(?:ext|mini)?(?:article|report|book|letter)$|^(?:scr(?:artcl|reprt|book|lttr2)|ctex(?:art|rep|book)|ltjs?(?:article|report|book)|jl?req|jsarticle|jsbook|memoir|beamer|tufte-(?:handout|book)|tikzposter|standalone|amsbook|proc|slides|paper|artikel\d|rapport\d|boek|moderncv|exam|homework|octavo)$/i;

/** Style files a conference or a journal puts on top of a plain class. */
const publisherStyle =
  /(?:^|[/_-])(?:neurips|nips|icml|iclr|cvpr|iccv|eccv|wacv|bmvc|accv|miccai|midl|acl|emnlp|naacl|eacl|aacl|coling|lrec|tacl|colm|aaai|ijcai|aistats|uai|colt|corl|rss|tmlr|jmlr|pmlr|usenix|ndss|interspeech|spconf|ismir|kdd|vldb|sigmod|jheppub|jcappub|eptcs|ceur|mlsys|automl|log|aamas|ecai|siam)(?=$|[^a-z])|(?:19|20)\d\d/i;

export function hasPublisherTemplate(tex: string): boolean {
  const { documentClass, body } = viewPaper(tex);
  if (!documentClass) return true;
  const name = documentClass.name.split("/").at(-1)!;
  if (!plainClass.test(name)) return true;
  const start = body.search(/\\begin\s*\{document\}/);
  const preamble = start >= 0 ? body.slice(0, start) : body;
  return [
    ...preamble.matchAll(
      /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g,
    ),
  ].some((match) =>
    match[1]!.split(",").some((one) => {
      const style = one.trim();
      return publisherStyle.test(style);
    }),
  );
}
