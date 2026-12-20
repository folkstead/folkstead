import { useId, useState } from "react";
import type { Community } from "@folkstead/contracts/community";
import { SectionHeading, Segmented } from "@folkstead/ui/controls";
import { communityLogo, CommunityMark, displayModes, useDisplayMode } from "#platform/web";
import type { DisplayMode } from "#platform/web";
import { themeNames } from "#communities/web";

const previewModes = [{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }] as const;

/** A sample of the chosen palette in either mode. It changes nothing but itself: not saved, not the viewer's mode. */
export function AppearancePreview({ community, theme }: { community: Community; theme: Community["theme"] }) {
  const viewerMode = useDisplayMode();
  const [chosenMode, setChosenMode] = useState<DisplayMode>();
  const mode = chosenMode ?? viewerMode;
  const headingId = useId();
  return (
    <div className="appearance-preview">
      <div className="appearance-preview-head">
        <SectionHeading><h2 id={headingId}>Preview</h2></SectionHeading>
        <Segmented label="Preview mode" value={mode} options={previewModes} onChange={setChosenMode} />
      </div>
      <aside className="preview appearance-sample" aria-labelledby={headingId} data-theme={theme} data-mode={mode}>
        <div className="masthead appearance-sample-identity">
          <CommunityMark name={community.name} logo={communityLogo(community)} />
          <div>
            <h3 className="display">{community.name}</h3>
            <p className="reading-text">{community.purpose}</p>
          </div>
        </div>
        <div className="appearance-sample-body" aria-hidden="true">
          <div className="appearance-sample-tabs"><span data-current="">Home</span><span>Meetups</span><span>Chat</span></div>
          <div className="featured-surface appearance-sample-featured stack-tight">
            <SectionHeading><h3>Highlight</h3></SectionHeading>
            <div className="appearance-sample-event">
              <span className="calendar-tile">
                <span className="calendar-tile-month">Jan</span>
                <span className="calendar-tile-day">9</span>
              </span>
              <div className="stack-tight">
                <strong className="item-title">Saturday Meetup</strong>
                <span className="hint">2:00 PM · In person</span>
              </div>
            </div>
          </div>
          <div className="appearance-sample-card">
            <span>Body text with <span className="appearance-sample-link">a link</span>.</span>
            <div className="row"><span className="button button--primary">Main action</span><span className="button button--secondary">Other action</span></div>
          </div>
        </div>
        <p className="sr-only">Sample masthead, navigation, a highlighted meetup, a link, and buttons in {themeNames[theme]}, {displayModes[mode]} mode.</p>
      </aside>
      <p className="hint">Switching the preview does not change your display mode.</p>
    </div>
  );
}
