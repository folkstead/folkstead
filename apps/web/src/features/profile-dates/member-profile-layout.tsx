import type { ReactNode } from "react";
import { formatProfilePhone, isProfileDateValue } from "@folkstead/contracts/profile-dates";
import type { ProfileDateFormat, ProfileDateSettings } from "@folkstead/contracts/profile-dates";
import { PanelHeading } from "@folkstead/ui/icons";

const monthDay = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });

export function ProfileDateValue({ format, value }: { format: ProfileDateFormat; value: string }) {
  if (!isProfileDateValue(format, value)) return <span className="hint">Date unavailable</span>;
  const iso = format === "month-day" ? "2000-" + value : value;
  const label = (format === "month-day" ? monthDay : fullDate).format(new Date(iso + "T00:00:00Z"));
  return <time dateTime={value}>{label}</time>;
}

/** A shared phone number or email address, linked so a tap calls or writes. */
export function ProfileContactValue({ type, value }: { type: "phone" | "email"; value: string }) {
  return type === "phone" ? <a href={"tel:" + value}>{formatProfilePhone(value)}</a> : <a href={"mailto:" + value}>{value}</a>;
}

export function ProfileDateLayout({ layout, renderFields }: {
  layout: ProfileDateSettings["layout"];
  renderFields: (ids: string[]) => ReactNode;
}) {
  return <>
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
