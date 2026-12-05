// Layout checks for small phones (Redmi 14C, 360 dp; user, 2026-12-03): no
// text inside a region is cut, whether by an ellipsis, a line clamp, or a
// box that clips what it holds. Runs in the page against the web export,
// where React Native Web draws numberOfLines as text-overflow / line-clamp.
import { expect, type Locator } from "@playwright/test";

export const SMALL_PHONE = { width: 360, height: 800 };

/** Every element in `region` (itself included) whose content is cut, named for the failure message. */
export async function cutElements(region: Locator): Promise<string[]> {
  return region.evaluate((root) => {
    const bad: string[] = [];
    const name = (el: Element) => {
      const id = el.closest("[data-testid]")?.getAttribute("data-testid") ?? "?";
      return `${id}: "${(el.textContent ?? "").trim().slice(0, 60)}"`;
    };
    for (const el of [root, ...Array.from(root.querySelectorAll("*"))] as HTMLElement[]) {
      const cs = getComputedStyle(el);
      if (cs.display === "inline" || cs.display === "none") continue;
      if (!el.clientWidth && !el.clientHeight) continue;
      const wide = el.scrollWidth > el.clientWidth + 1;
      const tall = el.scrollHeight > el.clientHeight + 1;
      const clipsX = cs.overflowX !== "visible";
      // a list that scrolls down is not cut (every line can be reached); one that hides its overflow is.
      // Sideways stays strict: on a phone, content off to the side is as good as cut.
      const clipsY = cs.overflowY === "hidden" || cs.overflowY === "clip";
      // a pill strip (a preview's states, user 2026-12-04) scrolls sideways on purpose:
      // every pill is whole and reachable; a pill that ellipsises is still caught below
      const strip = el.getAttribute("role") === "radiogroup" && (el.getAttribute("data-testid") ?? "").endsWith("-strip");
      const clamped = (cs as unknown as { webkitLineClamp?: string }).webkitLineClamp;
      if (cs.textOverflow === "ellipsis" && wide) bad.push(`ellipsis ${name(el)}`);
      else if (clamped && clamped !== "none" && tall) bad.push(`line clamp ${name(el)}`);
      else if (clipsX && wide && !strip) bad.push(`clipped across ${name(el)}`);
      else if (clipsY && tall) bad.push(`clipped below ${name(el)}`);
    }
    return bad;
  });
}

/** Nothing in `region` is cut, and the region itself sits inside the window. */
export async function expectNothingCut(region: Locator) {
  await expect(region).toBeVisible();
  expect(await cutElements(region)).toEqual([]);
  const box = (await region.boundingBox())!;
  const vw = await region.page().evaluate(() => window.innerWidth);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vw + 1);
}
