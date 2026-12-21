import { Link } from "@tanstack/react-router";
import { communitySetupSchema } from "@folkstead/contracts/setup";
import type { CommunitySetup } from "@folkstead/contracts/setup";
import { Button, InlineError, SectionHeading } from "@folkstead/ui/controls";
import { accessDenied, api, jsonPost, useAction } from "#platform/web";
import { communitySetupPath } from "./setup-state";

/** Home's one prompt while setup is open, or while an admin has asked for it again. Dismissing it finishes setup. */
export function SetupCard({ communityId, slug, setup, onFinished, onDenied }: {
  communityId: string;
  slug: string;
  setup: CommunitySetup;
  onFinished: (setup: CommunitySetup) => void;
  onDenied: () => void;
}) {
  const action = useAction();
  function dismiss() {
    void action.run(async (isCurrent) => {
      try {
        const finished = await api(communitySetupPath(communityId) + "/complete", communitySetupSchema,
          setup.sequence ? jsonPost({ sequence: setup.sequence }) : { method: "POST" });
        if (isCurrent()) onFinished(finished);
      } catch (error) {
        if (isCurrent() && accessDenied(error)) onDenied();
        throw error;
      }
    }, "We couldn’t dismiss setup. Try again.");
  }
  return <section className="panel stack-tight" aria-labelledby="community-home-setup" aria-busy={action.pending}>
    <SectionHeading><h2 id="community-home-setup">{setup.repeat ? "Repeat Setup" : "Finish Setup"}</h2></SectionHeading>
    <p>{setup.repeat
      ? "An admin asked you to go through setup again. You can skip anything that’s still right."
      : "Add your profile details and choose how this community reaches you."}</p>
    <InlineError>{action.status.message}</InlineError>
    <div className="row">
      <Button asChild><Link to="/c/$slug/setup" params={{ slug }}>{setup.repeat ? "Repeat setup" : "Finish setup"}</Link></Button>
      <Button type="button" variant="quiet" pending={action.pending} onClick={dismiss}>Dismiss</Button>
    </div>
  </section>;
}
