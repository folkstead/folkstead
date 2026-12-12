import type { ReactNode } from "react";
import { isProfileDateValue } from "../../../../../libs/contracts/src/profile-dates";
import type { ProfileDateFormat, ProfileDateSettings } from "../../../../../libs/contracts/src/profile-dates";
import { PanelHeading } from "../../../../../libs/ui/src/icons";

const monthDay = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });

export function ProfileDateValue({ format, value }: { format: ProfileDateFormat; value: string }) {
  if (!isProfileDateValue(format, value)) return <span className="hint">Date unavailable</span>;
  const iso = format === "month-day" ? "2000-" + value : value;
  const label = (format === "month-day" ? monthDay : fullDate).format(new Date(iso + "T00:00:00Z"));
  return <time dateTime={value}>{label}</time>;
}

export function ProfileDateLayout({ layout, renderFields }: {
  layout: ProfileDateSettings["layout"];
  renderFields: (ids: string[]) => ReactNode;
}) {
  return <>
    {layout.fieldIds.length > 0 && <div className="panel stack">{renderFields(layout.fieldIds)}</div>}
    {layout.sections.map((section) => (
      <section className="panel stack" key={section.id}>
        <PanelHeading icon={section.icon ?? "calendar"}><h2 className="reading-text">{section.name}</h2></PanelHeading>
        {renderFields(section.fieldIds)}
        {section.subsections.map((subsection) => (
          <section className="stack" key={subsection.id}>
            <h3 className="reading-text font-semibold">{subsection.name}</h3>
            {renderFields(subsection.fieldIds)}
          </section>
        ))}
      </section>
    ))}
  </>;
}
