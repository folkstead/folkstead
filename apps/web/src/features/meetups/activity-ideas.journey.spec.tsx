import { expect, it } from "vitest";
import type { ActivityIdea } from "@folkstead/contracts/activity-idea";
import { button, container, element, first, interact, meetupApi, meetupFixture, meetupId, mockApi, submit, visit, write } from "../../journey-harness";

const id = "32fefb6c-9f10-4216-ad72-e182c2e36d15";
const ideasPath = "/api/communities/" + first.id + "/activity-ideas";
const detailPath = ideasPath + "/" + id;
const ideasPage = "/c/" + first.slug + "/meetups/ideas";
const proposalPath = "/c/" + first.slug + "/meetups/new?idea=" + id;
const idea: ActivityIdea = {
  id, title: "Sketch by the river", description: "Bring a pencil.",
  authorName: "Riley", organizerName: "Jordan", hasOrganizer: true,
  expiresAt: "2040-05-01T13:00:00.000Z", state: "open", version: 1, interested: false,
  interestCount: 0, canClose: false, canOrganize: false, canConvert: true, meetupId: null,
};

async function fillProposal() {
  await visit(proposalPath);
  await interact(() => {
    write("[name=title]", "My proposal title");
    write("[name=description]", "Bring colored pencils.");
    write("[name=localStart]", "2040-04-19T09:00");
    write("[name=location]", "Riverside bench");
  });
}

it("refreshes a stale idea version and keeps the edited proposal ready to submit again", async () => {
  let current = idea;
  const writes: Array<BodyInit | null | undefined> = [];
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === detailPath) return Response.json(current);
    if (url === detailPath + "/proposal") {
      writes.push(options?.body);
      if (writes.length === 1) {
        current = { ...idea, version: 3 };
        return Response.json({ code: "MEETUP_IDEA_STALE" }, { status: 409 });
      }
      return Response.json({ id: meetupId });
    }
    if (url === meetupApi) return Response.json(meetupFixture);
    return new Response(null, { status: 404 });
  });
  await fillProposal();
  await interact(submit);
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("This idea changed. Review your draft and propose again.");
  expect(element("[name=title]", HTMLInputElement).value).toBe("My proposal title");
  expect(element("[name=description]", HTMLTextAreaElement).value).toBe("Bring colored pencils.");
  expect(element("[name=localStart]", HTMLInputElement).value).toBe("2040-04-19T09:00");
  expect(element("[name=location]", HTMLInputElement).value).toBe("Riverside bench");
  expect(button("Propose meetup")?.disabled).toBe(false);
  await interact(submit);
  expect(writes[0]).toContain('"expectedVersion":1');
  expect(writes[1]).toContain('"expectedVersion":3');
  expect(writes[1]).toContain('"location":"Riverside bench"');
});

it.each(["converted", "closed"] as const)("revalidates an unavailable proposal after the idea was %s", async (state) => {
  let current = idea;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === detailPath) return Response.json(current);
    if (url === detailPath + "/proposal") {
      current = { ...idea, state, version: 2, canConvert: false, meetupId: state === "converted" ? meetupId : null };
      return Response.json({ code: "MEETUP_IDEA_UNAVAILABLE" }, { status: 409 });
    }
    if (url === meetupApi) return Response.json(meetupFixture);
    return new Response(null, { status: 404 });
  });
  await fillProposal();
  await interact(submit);
  expect(container.querySelector("h1")?.textContent).toBe(state === "converted" ? meetupFixture.title : "This page is unavailable.");
  expect(button("Propose meetup")).toBeUndefined();
});

it.each([
  ["ACTIVITY_IDEA_ORGANIZER_TAKEN", "Another member has already offered to organize this idea."],
  ["MEETUP_IDEA_STALE", "This idea changed. Review the latest details before trying again."],
])("refreshes the card and explains %s", async (code, message) => {
  const open = { ...idea, hasOrganizer: false, organizerName: null, canConvert: false, canOrganize: true };
  let current = open;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ideasPath) return Response.json([current]);
    if (url === detailPath + "/volunteer") {
      current = { ...idea, version: 2, canConvert: false };
      return Response.json({ code }, { status: 409 });
    }
    return new Response(null, { status: 404 });
  });
  await visit(ideasPage);
  await interact(() => button("I can organize")?.click());
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(message);
  expect(container.textContent).toContain("Jordan offered to organize.");
  expect(button("I can organize")).toBeUndefined();
});

it("keeps the action error visible when a closed idea leaves the open list", async () => {
  let current = idea;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ideasPath) return Response.json([current]);
    if (url === detailPath + "/interest") {
      current = { ...idea, version: 2, state: "closed", canConvert: false };
      return Response.json({ code: "MEETUP_IDEA_UNAVAILABLE" }, { status: 409 });
    }
    return new Response(null, { status: 404 });
  });
  await visit(ideasPage);
  await interact(() => button("I’m interested")?.click());
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("This idea is closed. Look for it under Closed.");
  expect(container.textContent).toContain("No open ideas");
});
