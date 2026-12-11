import { useId, useState } from "react";
import type { Community } from "../../../../../libs/contracts/src/community";
import { Segmented } from "../../../../../libs/ui/src/controls";
import { displayModes, useResolvedDisplayMode } from "../../display-mode";
import type { ResolvedDisplayMode } from "../../display-mode";
import { CommunityMark, communityLogo } from "../../routes/communities";
import { themeNames } from "./community-appearance-controls";

const previewModes = [{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }] as const;

/** A sample of the chosen palette in either mode. It changes nothing but itself: not saved, not the viewer's mode. */
export function AppearancePreview({ community, theme }: { community: Community; theme: Community["theme"] }) {
  const viewerMode = useResolvedDisplayMode();
  const [chosenMode, setChosenMode] = useState<ResolvedDisplayMode>();
  const mode = chosenMode ?? viewerMode;
  const headingId = useId();
  return (
    <div className="appearance-preview">
      <div className="appearance-preview-head">
        <h2 id={headingId}>Preview</h2>
        <Segmented label="Preview mode" value={mode} options={previewModes} onChange={setChosenMode} />
      </div>
      <aside className="preview appearance-sample" aria-labelledby={headingId} data-theme={theme} data-mode={mode}>
        <div className="appearance-sample-identity">
          <CommunityMark name={community.name} logo={communityLogo(community)} />
          <div>
            <h3 className="preview-title">{community.name}</h3>
            <p className="reading-text">{community.purpose}</p>
          </div>
        </div>
        <div className="appearance-sample-body" aria-hidden="true">
          <div className="appearance-sample-tabs"><span data-current="">Home</span><span>Meetups</span><span>Chat</span></div>
          <div className="appearance-sample-featured">
            <span className="eyebrow">Highlight</span>
            <strong>The next thing to notice</strong>
            <span className="hint">Supporting text sits here.</span>
          </div>
          <div className="appearance-sample-card">
            <span>Body text with <span className="appearance-sample-link">a link</span>.</span>
            <div className="row"><span className="button button--primary">Main action</span><span className="button button--secondary">Other action</span></div>
          </div>
        </div>
        <p className="sr-only">Sample navigation, a highlighted panel, a link, and buttons in {themeNames[theme]}, {displayModes[mode]} mode.</p>
      </aside>
      <p className="hint">Switching the preview does not change your display mode.</p>
    </div>
  );
}
