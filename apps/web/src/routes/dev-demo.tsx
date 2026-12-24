import { useContext, useEffect, useState } from "react";
import { z } from "zod";
import { demoPersonas } from "@folkstead/contracts/demo";
import { Button, Field, InlineError, PageHeader } from "@folkstead/ui/controls";
import { api, apiAction, flushSession, forgetAccount, NoticeContext, useAction } from "#platform/web";
import { hostedBuild } from "../hosted-demo";


const statusSchema = z.object({ seeded: z.boolean() });

export function DevDemoPage() {
  const [seeded, setSeeded] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [persona, setPersona] = useState<string>(demoPersonas[0].key);
  const selected = demoPersonas.find(({ key }) => key === persona) ?? demoPersonas[0];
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
      forgetAccount();
      // Reload clears all client state belonging to the previous demo session. Like any sign-in without a destination, it is a launch.
      window.location.assign("/");
    });
  }
  return <>
    <PageHeader plain title="Local Demo">Explore nine example communities as eight different people.</PageHeader>
    <section className="panel form-stack" aria-busy={pending}>
      <p>{hostedBuild
        ? "This is a public demo. Anyone can reset it, so don’t enter real personal information."
        : "This .folkstead-demo sandbox belongs only to this checkout. It is separate from ordinary local data and other worktrees."}</p>
      <InlineError>{status.message}</InlineError>
      {!loaded && <Button variant="secondary" disabled={pending} onClick={() => void refresh()}>Retry loading demo</Button>}
      <div className="row">
        <Button disabled={pending || !loaded} onClick={() => void seed(false)}>Seed examples</Button>
        <Button variant="secondary" disabled={pending || !loaded} onClick={() => void seed(true)}>Reset and reseed</Button>
      </div>
      <p className="hint">Seed keeps your edits. Reset permanently removes all users, communities, sessions, invitations, content, uploads, and inbox messages in {hostedBuild ? "this demo" : "this checkout’s demo sandbox"}, then recreates the examples.</p>
      <div className="form-stack">
        <Field as="select" label="Person" hint={selected.summary}
          controlProps={{ value: persona, onChange: (event) => setPersona(event.target.value), disabled: pending || !loaded || !seeded,
            children: demoPersonas.map(({ key, name }) => <option key={key} value={key}>{name}</option>) }} />
        <Button disabled={pending || !loaded || !seeded} onClick={() => void enter(selected.key)}>Enter as {selected.name}</Button>
      </div>
    </section>
  </>;
}
