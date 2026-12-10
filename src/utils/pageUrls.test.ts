import { describe, it, expect } from "vitest";
import { riverPagePath, listPagePath, encodeIdSegment } from "./pageUrls";
import { getRiverShareUrl, getListShareUrl } from "./url";
import { buildRiverCanonical } from "./seo";
import type { RiverData } from "../types/River";

describe("riverPagePath", () => {
  it("builds a gauge path with the section in the slug and a readable id", () => {
    expect(riverPagePath({ id: "USGS:03081500", name: "Youghiogheny River", section: "At Ohiopyle, PA", isGauge: true }))
      .toBe("/gauge/USGS:03081500/youghiogheny-river-at-ohiopyle-pa");
  });

  it("builds a river path", () => {
    expect(riverPagePath({ id: "abc_123-X", name: "Cheat", section: "Canyon" })).toBe("/river/abc_123-X/cheat-canyon");
  });

  it("omits empty sections and empty slugs", () => {
    expect(riverPagePath({ id: "r1", name: "Gauley", section: "" })).toBe("/river/r1/gauley");
    expect(riverPagePath({ id: "r1", name: "", section: "Upper" })).toBe("/river/r1/upper");
    expect(riverPagePath({ id: "r1", name: "!!!" })).toBe("/river/r1");
  });

  it("escapes characters that would break the path", () => {
    expect(encodeIdSegment("USACE:NWP.FRN.Lake")).toBe("USACE:NWP.FRN.Lake");
    expect(encodeIdSegment("a/b c")).toBe("a%2Fb%20c");
  });
});

describe("canonical, share and in-app URLs agree", () => {
  it("uses the same address for a gauge everywhere", () => {
    const gauge = { id: "EC:02KF005", name: "Ottawa River", section: "At Britannia", isGauge: true } as unknown as RiverData;
    const expected = "https://rivers.run/gauge/EC:02KF005/ottawa-river-at-britannia";
    expect(buildRiverCanonical(gauge)).toBe(expected);
    expect(getRiverShareUrl(gauge)).toBe(expected);
  });

  it("builds list URLs the same way with or without a slug", () => {
    expect(listPagePath({ id: "l1", title: "My Favorites" })).toBe("/lists/l1/my-favorites");
    expect(getListShareUrl({ id: "l1", title: "" })).toBe("https://rivers.run/lists/l1");
  });
});
