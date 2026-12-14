import { expect, test } from "bun:test";
import { cursorLimits } from "./agent-limits";

test("Cursor separates plan buckets, preserves zero and ignores unrelated accounts", () => {
  const groups = cursorLimits([{provider:"cursor",usage:{
    primary:{usedPercent:88}, secondary:{usedPercent:0},
    tertiary:{usedPercent:42.5,resetsAt:"2027-01-01T00:00:00Z"}
  }}]);
  expect(groups.map(g => g.limits[0].value)).toEqual(["0% terpakai","42,5% terpakai"]);
  expect(groups[1].limits[0].resetsAt).toBe("2027-01-01T00:00:00.000Z");
  expect(cursorLimits({provider:"other",usage:{primary:{usedPercent:8}}})).toEqual([]);
});

test("Cursor unified usage is displayed only once", () => {
  const groups = cursorLimits({provider:"cursor",usage:{primary:{usedPercent:12},secondary:{usedPercent:null}}},"en");
  expect(groups.map(g => g.name)).toEqual(["Combined quota"]);
  expect(groups[0].limits[0].value).toBe("12% used");
});
