import { useContext, useEffect, useState } from "react";
import { z } from "zod";
import { Button, PageHeader } from "../../../../libs/ui/src/controls";
import { api, apiAction } from "../api";
import { hostedBuild } from "../hosted-demo";
import { flushSession } from "../native";
import { NoticeContext, useAction } from "../state";


const statusSchema = z.object({ seeded: z.boolean() });

export function DevDemoPage() {
  const [seeded, setSeeded] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const { pending, status, run } = useAction();
  const notice = useContext(NoticeContext);
  function refresh() {
    return run(async () => {
      setSeeded((await api("/api/dev/demo", statusSchema)).seeded);
      setLoaded(true);
    }, "We couldn't load the demo. Please try again.");
  }
  useEffect(() => { void refresh(); }, []);
  function seed(reset: boolean) {
    return run(async () => {
      const result = await api("/api/dev/demo/" + (reset ? "reset" : "seed"), statusSchema, { method: "POST" });
      setSeeded(result.seeded);
      notice(reset ? "Demo reset and reseeded." : "Examples are ready.");
    });
  }
  function enter(persona: string) {
    return run(async () => {
      await apiAction("/api/dev/demo/enter/" + persona, { method: "POST" });
      // The native app saves the new session cookie to disk before the page reloads.
      await flushSession();
      // Reload clears all client state belonging to the previous demo session.
      window.location.assign("/communities");
    });
  }
  return <section className="panel form-stack" aria-busy={pending}>
    <PageHeader title="Local Demo">Explore two example communities with separate member profiles.</PageHeader>
    <p>{hostedBuild
      ? "This is a public demo. Anyone can reset it, so don’t enter real personal information."
      : "This .folkstead-demo sandbox belongs only to this checkout. It is separate from ordinary local data and other worktrees."}</p>
    {status.message && <p className="error" role="alert">{status.message}</p>}
    {!loaded && <Button variant="secondary" disabled={pending} onClick={() => void refresh()}>Retry loading demo</Button>}
    <div className="row">
      <Button disabled={pending || !loaded} onClick={() => void seed(false)}>Seed examples</Button>
      <Button variant="secondary" disabled={pending || !loaded} onClick={() => void seed(true)}>Reset and reseed</Button>
    </div>
    <p className="hint">Seed keeps your edits. Reset permanently removes all users, communities, sessions, invitations, content, uploads, and inbox messages in {hostedBuild ? "this demo" : "this checkout’s demo sandbox"}, then recreates the examples.</p>
    <div className="stack">
      <div><h2>Alex</h2><p>Owns The Sunday Table. Joins Trail Companions as A. Rivers.</p>
        <Button disabled={pending || !loaded || !seeded} onClick={() => void enter("alex")}>Enter as Alex</Button></div>
      <div><h2>Blair</h2><p>Owns Trail Companions.</p>
        <Button disabled={pending || !loaded || !seeded} onClick={() => void enter("blair")}>Enter as Blair</Button></div>
      <div><h2>Casey</h2><p>Belongs only to The Sunday Table.</p>
        <Button disabled={pending || !loaded || !seeded} onClick={() => void enter("casey")}>Enter as Casey</Button></div>
    </div>
  </section>;
}
