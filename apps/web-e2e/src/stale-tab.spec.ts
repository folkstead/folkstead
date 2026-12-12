import { expect, test } from "@playwright/test";
import { z } from "zod";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { accountChangedCode, accountHeader } from "../../../libs/contracts/src/account.js";
import { createCommunity, invite, join, openAccountMenu, signOut, signUp } from "./fixtures.js";

const refusal = z.object({ code: z.literal(accountChangedCode) });

test("a tab left open by the first account cannot read or write as the second", async ({ page: stale, context }) => {
  const firstEmail = "first-stale-tab@example.test";
  const secondEmail = "second-stale-tab@example.test";
  await signUp(stale, firstEmail);
  await createCommunity(stale, "Stale Room", "First owner");
  const invitation = await invite(stale, secondEmail);
  await stale.getByRole("link", { name: "Discussions", exact: true }).click();
  await expect(stale.getByLabel("Topic", { exact: true })).toBeVisible();
  const staleUrl = stale.url();
  const firstId = await stale.evaluate(async (header) => (await fetch("/api/session")).headers.get(header), accountHeader);
  expect(firstId).toBeTruthy();

  // Tab B signs the first account out and the second in; the cookie is shared, so tab A's page now belongs to someone else.
  const current = await context.newPage();
  await current.goto("/communities");
  await signOut(current);
  await expect(current).toHaveURL(/\/sign-in/);
  await signUp(current, secondEmail, invitation);
  await join(current, "Stale Room", "Second member");
  const communities = communitiesSchema.parse(await (await current.request.get("/api/me/communities")).json());
  const community = communities.find((item) => item.name === "Stale Room");
  if (!community || !firstId) throw new Error("Expected the second account to belong to the community");
  const threads = "/api/communities/" + community.id + "/threads";

  // A read that names the first account is refused, and refusing it does not need the page to cooperate.
  const read = await stale.evaluate(async ({ header, id, path }) => {
    const response = await fetch(path, { headers: { [header]: id } });
    const body: unknown = await response.json();
    return { status: response.status, body };
  }, { header: accountHeader, id: firstId, path: threads });
  expect(read.status).toBe(409);
  expect(refusal.safeParse(read.body).success).toBe(true);

  // The stale form submits, is refused, and the tab reloads as the second account with nothing carried over.
  await stale.getByLabel("Topic", { exact: true }).fill("Written by a stale tab");
  await stale.getByLabel("Your message", { exact: true }).fill("This must not be written as anyone.");
  const reloaded = stale.waitForEvent("load");
  await stale.getByRole("button", { name: "Post discussion" }).click();
  await reloaded;
  await expect(stale).toHaveURL(staleUrl);
  await expect((await openAccountMenu(stale)).getByText(secondEmail, { exact: true })).toBeVisible();
  await expect(stale.getByLabel("Topic", { exact: true })).toHaveValue("");
  await expect(stale.getByText("Written by a stale tab")).toHaveCount(0);

  const listed = await (await current.request.get(threads)).text();
  expect(listed).not.toContain("Written by a stale tab");
  expect(z.array(z.unknown()).parse(z.object({ items: z.array(z.unknown()) }).parse(JSON.parse(listed)).items)).toHaveLength(0);
});
