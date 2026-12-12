import { Link } from "@tanstack/react-router";
import { Button } from "../../../../../libs/ui/src/controls";

/** The profile page's way into the usual times page. */
export function UsualTimesEntry({ slug }: { slug: string }) {
  return (
    <section className="panel stack" aria-labelledby="usual-times-entry-heading">
      <h2 id="usual-times-entry-heading">Usual Times</h2>
      <p>Mark when you are usually free, so organizers can pick times that suit more people.</p>
      <div><Button asChild variant="secondary"><Link to="/c/$slug/profile/usual-times" params={{ slug }}>Edit usual times</Link></Button></div>
    </section>
  );
}
