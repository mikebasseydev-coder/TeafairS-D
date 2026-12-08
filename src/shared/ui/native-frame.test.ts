// B5a Redmi fixes (2026-12-04): the pure parts of the keyboard overlap, the
// queue button's words and the badge's frame. The rendered result at 360 dp
// is checked by tests/app/b5-queue.spec.ts.

import { keyboardOverlap, keyboardTopOf, queueWords, revealDelta, sheetListHeight } from "./native-frame";

describe("the keyboard overlap (edge-to-edge Android)", () => {
  it("is nothing while the keyboard is closed or the view is not measured yet", () => {
    expect(keyboardOverlap(800, null)).toBe(0);
    expect(keyboardOverlap(0, 500)).toBe(0);
  });
  it("is how far the keyboard's top reaches above the view's bottom", () => {
    // a full screen whose bottom is the screen's: the keyboard plus the navigation bar it covers
    expect(keyboardOverlap(800, 520)).toBe(280);
    // a pane that ends 56 dp above the screen's bottom (a tab bar): only the part it covers
    expect(keyboardOverlap(744, 520)).toBe(224);
    // a keyboard that stops below the view covers nothing
    expect(keyboardOverlap(500, 520)).toBe(0);
  });
  it("takes the keyboard's top from the event, or from its height when a platform gives none", () => {
    expect(keyboardTopOf({ endCoordinates: { screenY: 520, height: 280 } }, 800)).toBe(520);
    expect(keyboardTopOf({ endCoordinates: { screenY: 0, height: 280 } }, 800)).toBe(520);
  });
});

describe("the queue button's words", () => {
  it("names what waits and what needs attention, singular and plural", () => {
    expect(queueWords(1, 0)).toEqual({ pending: "1 waiting to send", attention: null });
    expect(queueWords(0, 1)).toEqual({ pending: null, attention: "1 needs attention" });
    expect(queueWords(3, 2)).toEqual({ pending: "3 waiting to send", attention: "2 need attention" });
  });
});

describe("keeping a focused field above the keyboard (B7, 2026-12-08)", () => {
  it("scrolls nothing while the field is clear or the keyboard is closed", () => {
    expect(revealDelta(400, null)).toBe(0);
    expect(revealDelta(400, 520)).toBe(0);
    expect(revealDelta(0, 520)).toBe(0);
  });
  it("scrolls the field to sit a margin above the keyboard's top", () => {
    expect(revealDelta(600, 520)).toBe(104);
    expect(revealDelta(600, 520, 8)).toBe(88);
  });
  it("shrinks a sheet's list so its search field stays above the keyboard", () => {
    // a 360 x 800 dp phone, keyboard 300 dp, status bar 24 dp: 800 - 300 - 24 - 200
    expect(sheetListHeight(800, 300, 24)).toBe(276);
    expect(sheetListHeight(800, 0, 24)).toBe(360);
    expect(sheetListHeight(560, 400, 24)).toBe(96);
  });
});
