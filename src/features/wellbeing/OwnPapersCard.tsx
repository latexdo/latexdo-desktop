import { hIndex, ownPapers } from "./ownPapers";

/** What their own papers did; nothing without an ORCID iD. */
export function OwnPapersCard() {
  const own = ownPapers.use();
  if (!own?.papers.length) return null;
  const citations = own.papers.reduce((sum, paper) => sum + paper.citations, 0);
  const tiles: [string, string][] = [
    [own.papers.length.toLocaleString("en-US"), "papers"],
    [citations.toLocaleString("en-US"), "citations"],
    [String(hIndex(own.papers)), "h-index"],
    [own.gained ? `+${own.gained}` : "0", "new citations"],
  ];
  return (
    <>
      <h2>Your papers</h2>
      <div className="review-tiles">
        {tiles.map(([value, name]) => (
          <div key={name} className="review-tile">
            <strong>{value}</strong>
            <span>{name}</span>
          </div>
        ))}
      </div>
    </>
  );
}
