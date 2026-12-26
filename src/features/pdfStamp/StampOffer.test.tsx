import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearNotifications, getNotifications } from "../notifications/notifications";
import { hasPublisherTemplate } from "./publisherTemplate";
import { StampOffer, stampOffers } from "./StampOffer";

const paper = (top: string) => `${top}\n\\begin{document}\nHello\n\\end{document}\n`;

describe("the template of a paper", () => {
  it.each([
    "\\documentclass[sigconf]{acmart}",
    "\\documentclass{IEEEtran}",
    "\\documentclass{llncs}",
    "\\documentclass[12pt]{elsarticle}",
    "\\documentclass{Definitions/mdpi}",
    "\\documentclass{some-journal}",
    "\\documentclass{article}\n\\usepackage[final]{neurips_2026}",
    "\\documentclass{article}\n\\usepackage{times,acl}",
    "\\documentclass{article}\n\\usepackage{iclr2027_conference,times}",
    "\\documentclass{article}\n\\usepackage{usenix-2020-09}",
    "\\documentclass[letterpaper]{article}\n\\usepackage{aaai27}",
    "% nothing yet",
  ])("is a publisher's, or may be: %s", (top) => {
    expect(hasPublisherTemplate(paper(top))).toBe(true);
  });

  it.each([
    "\\documentclass[11pt]{article}\n\\usepackage[margin=1in]{geometry}\n\\usepackage{times,amsmath,hyperref}",
    "\\documentclass{report}",
    "\\documentclass{scrartcl}",
    "\\documentclass{beamer}\n\\usepackage{placeins,oracle,siunitx,pgfplots}",
    "% \\documentclass{acmart}\n\\documentclass{article}",
  ])("is no publisher's: %s", (top) => {
    expect(hasPublisherTemplate(paper(top))).toBe(false);
  });
});

describe("the offer", () => {
  const own = paper("\\documentclass{article}");
  const turnOn = vi.fn();
  const open = (projectId: string, tex = own, isOn = false) => {
    const { unmount } = render(
      <StampOffer ready projectId={projectId} tex={tex} isOn={isOn} turnOn={turnOn} />,
    );
    act(() => void vi.advanceTimersByTime(26_000));
    unmount();
    return getNotifications().length;
  };
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    stampOffers.forget();
    clearNotifications();
    turnOn.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it("comes once for a paper of one's own, and turns the stamp on", () => {
    expect(open("a")).toBe(1);
    expect(getNotifications()[0]).toMatchObject({
      message: "Add “Done in LatexDo”?",
      popup: true,
    });
    getNotifications()[0]!.action!.run();
    expect(turnOn).toHaveBeenCalledOnce();
    expect(open("a")).toBe(1);
  });

  it("stays away from templates, and when the stamp is on", () => {
    expect(open("a", paper("\\documentclass{acmart}"))).toBe(0);
    expect(open("b", own, true)).toBe(0);
  });

  it("gives up after three papers", () => {
    for (const id of ["a", "b", "c", "d", "e"]) open(id);
    expect(stampOffers.get()).toEqual(["a", "b", "c"]);
  });
});
