// B5a (Redmi 14C): the badge's words drew outside its rounded border. Its
// height now comes from padding round a fixed line, never from font metrics.

import { BADGE_FRAME } from "./native-frame";

describe("the badge frame", () => {
  it("has room for one fixed line and the 14 dp icon inside its padding and border", () => {
    const border = 1;
    expect(BADGE_FRAME.minHeight).toBeGreaterThanOrEqual(BADGE_FRAME.lineHeight + 2 * BADGE_FRAME.paddingVertical + 2 * border);
    expect(BADGE_FRAME.minHeight).toBeGreaterThanOrEqual(14 + 2 * BADGE_FRAME.paddingVertical + 2 * border);
  });
  it("is at least as wide as it is tall, so a short count is a circle, never squeezed", () => {
    expect(BADGE_FRAME.minWidth).toBeGreaterThanOrEqual(BADGE_FRAME.minHeight);
  });
  it("keeps the rounded ends clear of the words", () => {
    expect(BADGE_FRAME.paddingHorizontal).toBeGreaterThanOrEqual(BADGE_FRAME.minHeight / 2 - 4);
  });
});
