import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { communitiesSchema } from "../../../libs/contracts/src/community.js";
import { communitiesOverviewSchema } from "#communities/contracts";
import { createCommunity, invite, join, post, signUp } from "./fixtures.js";

test("two memberships use independent names and an unrelated account gets no community access", async ({ page, browser }) => {
  const memberContext = await browser.newContext();
  const outsiderContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    const outsider = await outsiderContext.newPage();
    const memberEmail = "member-isolation@example.test";
    await signUp(page, "owner-isolation@example.test");
    await signUp(member, memberEmail);
    await signUp(outsider, "outsider-isolation@example.test");

    const first = "North Room";
    const second = "South Room";
    await createCommunity(page, first, "North owner");
    const firstLink = await invite(page, memberEmail);
    await outsider.goto(firstLink);
    await expect(outsider.getByRole("heading", { name: "This invitation is unavailable." })).toBeVisible();
    await expect(outsider.getByText(first, { exact: true })).toHaveCount(0);
    await member.goto(firstLink);
    await join(member, first, "North member");
    await post(member, "North private topic", "Only this room can read this.");
    const firstThread = new URL(member.url()).pathname;

    await page.goto("/communities");
    await createCommunity(page, second, "South owner");
    await member.goto(await invite(page, memberEmail));
    await join(member, second, "South member");
    await post(member, "South private topic", "A separate conversation.");
    await expect(member.getByText("South member", { exact: true })).toBeVisible();
    await expect(member.getByText("North member", { exact: true })).toHaveCount(0);
    await expect(member.getByText("North private topic", { exact: true })).toHaveCount(0);

    const accountCommunities = await member.request.get("/api/me/communities");
    expect(accountCommunities.status()).toBe(200);
    const rows = communitiesSchema.parse(await accountCommunities.json());
    const north = rows.find((item) => item.name === first);
    const south = rows.find((item) => item.name === second);
    if (!north || !south) throw new Error("Expected two independently authorized memberships");
    expect(north.membership.displayName).toBe("North member");
    expect(south.membership.displayName).toBe("South member");
    // Their names differ, so each row says its own. The overview names only these two communities.
    const overview = communitiesOverviewSchema.parse(await (await member.request.get("/api/me/communities/overview")).json());
    expect(overview.map(({ communityId }) => communityId).sort()).toEqual([north.id, south.id].sort());
    await member.goto("/communities");
    await expect(member.getByRole("link", { name: `Open ${first}`, exact: true })).toHaveAccessibleDescription(/Your name here is North member\.$/);
    await expect(member.getByRole("link", { name: `Open ${second}`, exact: true })).toHaveAccessibleDescription(/Your name here is South member\.$/);
    expect(communitiesOverviewSchema.parse(await (await outsider.request.get("/api/me/communities/overview")).json())).toEqual([]);
    const threadId = firstThread.split("/").at(-1);
    if (!threadId) throw new Error("Expected a private thread ID");

    expect((await member.request.get("/api/communities/" + south.id + "/threads/" + threadId)).status()).toBe(404);
    expect((await member.request.get("/api/communities/" + north.id + "/invitations")).status()).toBe(404);
    for (const id of [north.id, south.id]) {
      expect((await outsider.request.get("/api/communities/" + id + "/threads")).status()).toBe(404);
      const rejected = await outsider.request.post("/api/communities/" + id + "/threads", {
        headers: { origin: new URL(outsider.url()).origin, "idempotency-key": randomUUID() },
        data: { title: "Unauthorized topic", body: "This must not persist." },
      });
      expect(rejected.status()).toBe(404);
    }
    await outsider.goto(firstThread);
    await expect(outsider.getByRole("heading", { name: "This page is unavailable." })).toBeVisible();
    await expect(outsider.getByText("Only this room can read this.", { exact: true })).toHaveCount(0);
    await outsider.goto("/communities");
    await expect(outsider.getByRole("heading", { name: "No communities yet" })).toBeVisible();
  } finally {
    await memberContext.close();
    await outsiderContext.close();
  }
});
