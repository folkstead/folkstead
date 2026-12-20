import { expect, type Locator, type Page } from "@playwright/test";

export async function expectSummaryLayout(page: Page, summary: Locator, phrases: string[]) {
  await expect(summary.locator(":scope > .summary-phrase")).toHaveText(phrases.map((phrase, index) => index === 0 ? phrase : "· " + phrase));
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    for (const enlarged of [false, true]) {
      const style = enlarged ? await page.addStyleTag({ content: ":root { font-size: 200%; }" }) : null;
      try {
        const layout = await summary.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          const parts = Array.from(element.children);
          return parts.map((part, index) => {
            const box = part.getBoundingClientRect();
            const divider = part.querySelector(".summary-divider")?.getBoundingClientRect();
            const previous = parts[index - 1]?.getBoundingClientRect();
            return {
              fits: part.scrollWidth <= part.clientWidth + 1 && box.right <= bounds.right + 1,
              dividerFits: previous && divider ? (
                box.left < previous.right - 1 ? divider.right <= bounds.left + 1
                  : divider.left >= previous.right - 1 && divider.right <= box.left + 1
              ) : previous === undefined && divider === undefined,
            };
          });
        });
        expect(layout, `${width}px, ${enlarged ? "200%" : "100%"} text`)
          .toEqual(phrases.map(() => ({ fits: true, dividerFits: true })));
      } finally {
        await style?.evaluate((element) => element.parentNode?.removeChild(element));
      }
    }
  }
}
