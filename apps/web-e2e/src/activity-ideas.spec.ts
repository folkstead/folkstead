import { expect, test } from "@playwright/test";
import { createCommunityWithApi, expectStart, fillStart, inviteWithApi, joinWithApi, signUp } from "./fixtures.js";

test("a phone member organizes an activity idea and the desktop author sees the linked proposal", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const phone = await phoneContext.newPage();
    const email = "activity-ideas-volunteer@example.test";
    await signUp(page, "activity-ideas-author@example.test");
    const community = await createCommunityWithApi(page, "Park activity group", "Idea author");
    const invitation = await inviteWithApi(page, community.id, email);
    await signUp(phone, email);
    await joinWithApi(phone, invitation, "Idea organizer");
    const communityUrl = "/c/" + community.slug;
    const home = communityUrl + "/home";
    const title = "Sketch the river and share drawing supplies after a walk around the park";
    const description = "Bring a pencil. There are benches near the trail.";
    await page.goto(home);
    await expect(page.getByRole("heading", { name: "Next Meetup" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Ideas Gaining Interest" })).toHaveCount(0);
    await page.getByRole("link", { name: "Meetups", exact: true }).click();
    await page.getByRole("link", { name: "Activity Ideas", exact: true }).click();
    await expect(page.getByRole("heading", { name: "No open ideas" })).toBeVisible();
    await page.getByRole("region", { name: "Create an activity idea" }).getByRole("link", { name: "Suggest an activity" }).click();
    const tray = page.getByRole("region", { name: "Post this idea" });
    const submit = tray.getByRole("button", { name: "Post idea" });
    await expect(tray.getByText("Add a title to post", { exact: true })).toBeVisible();
    await submit.click();
    await expect(page.getByText("Enter a title.")).toBeVisible();
    await page.getByLabel("Title", { exact: true }).fill(title);
    await expect(tray.getByText(title, { exact: true })).toBeVisible();
    await page.getByLabel("Description (optional)").fill(description);
    await submit.click();
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    const ideaUrl = new URL(page.url()).pathname;

    await phone.goto(communityUrl + "/meetups");
    const ideas = phone.getByRole("link", { name: "Activity Ideas", exact: true });
    await ideas.focus();
    await phone.keyboard.press("Enter");
    const card = phone.getByRole("article", { name: title });
    await expect(card).toBeVisible();
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    const interested = card.getByRole("button", { name: "I’m interested" });
    const mark = interested.locator(".activity-idea-interest-mark");
    await expect(mark).toBeHidden();
    const before = await interested.boundingBox();
    await interested.focus();
    await phone.keyboard.press("Enter");
    await expect(interested).toHaveAttribute("aria-pressed", "true");
    await expect(mark).toBeVisible();
    const after = await interested.boundingBox();
    expect(before).not.toBeNull();
    expect(after).toMatchObject({ width: before?.width, height: before?.height });
    await expect(card.getByText("1 interested", { exact: true })).toBeVisible();
    await phone.keyboard.press("Tab");
    const organize = card.getByRole("button", { name: "I can organize" });
    await expect(organize).toBeFocused();
    await phone.keyboard.press("Enter");
    await expect(card.getByText("You offered to organize.")).toBeVisible();
    const plan = card.getByRole("link", { name: "Create Meetup from idea" });
    await plan.focus();
    await phone.keyboard.press("Enter");
    await expect(phone.getByText("From Activity Ideas", { exact: true })).toBeVisible();
    await expect(phone.getByLabel("Title", { exact: true })).toHaveValue(title);
    await expect(phone.getByLabel("Description (optional)", { exact: true })).toHaveValue(description);
    await expectStart(phone, "");

    await page.goto(home);
    const interest = page.getByRole("region", { name: "Ideas Gaining Interest" });
    await expect(interest.getByRole("link", { name: title + " 1 interested" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Next Meetup" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Needs Your Reply" })).toHaveCount(0);
    await interest.getByRole("link", { name: title + " 1 interested" }).click();
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(ideaUrl);

    await fillStart(phone, "2040-04-15T15:00");
    await phone.getByLabel("Location", { exact: true }).fill("Riverside benches");
    const propose = phone.getByRole("button", { name: "Propose meetup", exact: true });
    await propose.focus();
    await phone.keyboard.press("Enter");
    await expect(phone.getByRole("heading", { name: title, exact: true, level: 1 })).toBeVisible();
    const meetupUrl = new URL(phone.url()).pathname;
    await phone.getByRole("link", { name: title, exact: true }).click();
    await expect(phone.getByText("Meetup proposed", { exact: true })).toBeVisible();
    await expect(phone.getByRole("link", { name: "View meetup" })).toHaveAttribute("href", meetupUrl);

    await page.goto(home);
    await expect(page.getByRole("heading", { name: "Ideas Gaining Interest" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Needs Your Reply" }).getByRole("link", { name: new RegExp(title) })).toBeVisible();
    await page.goto(meetupUrl);
    await expect(page.getByRole("link", { name: title, exact: true })).toHaveAttribute("href", ideaUrl);
    await expect(page.getByRole("region", { name: "Your reply", exact: true })).toContainText("Awaiting your reply");

    await phone.setViewportSize({ width: 320, height: 750 });
    await phone.goto(ideaUrl);
    await expect(phone.getByRole("heading", { name: title, exact: true })).toBeVisible();
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  } finally {
    await phoneContext.close();
  }
});
