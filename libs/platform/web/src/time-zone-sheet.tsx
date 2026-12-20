import { useMemo, useState } from "react";
import type { RefObject } from "react";
import { Field } from "@folkstead/ui/controls";
import { Sheet } from "@folkstead/ui/sheet";
import { localZone } from "./time-zone";
import { findTimeZones, sameTimeZone, timeZoneNote, timeZoneOffset, timeZonePlaces } from "./time-zones";
import type { TimeZonePlace } from "./time-zones";

/**
 * Chooses a time zone by its city. The community's zone, this device's, the saved one, and the one in use come first, and the
 * rest follow by city. Render it outside any form, so Enter in its search does not submit one, and only while it is open.
 */
export function TimeZoneSheet({ value, communityZone, savedZone = value, id, opener, onChoose, onClose }: {
  value: string;
  communityZone: string;
  /** The zone the form started with, so a member can go back to it. */
  savedZone?: string | undefined;
  id?: string | undefined;
  opener?: RefObject<HTMLElement> | undefined;
  /** Called with the zone's current IANA name, or an older one when the browser only knows that. Close the sheet in response. */
  onChoose: (timeZone: string) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  // The offsets hold for as long as the sheet is open. Reading several hundred zones again on each letter would lag.
  const places = useMemo(() => {
    const now = Date.now();
    return timeZonePlaces(value, communityZone, savedZone, localZone()).map((place) => ({ ...place, offset: timeZoneOffset(place.zone, now) }));
  }, [value, communityZone, savedZone]);
  const likely = useMemo(() => [...new Set([communityZone, localZone(), savedZone, value].map((zone) =>
    places.find((place) => sameTimeZone(place.zone, zone))))].filter((place) => place !== undefined), [places, communityZone, savedZone, value]);
  const searching = search.trim() !== "";
  const matches = new Set(searching ? findTimeZones(places, search).map(({ zone }) => zone) : []);
  const found = places.filter(({ zone }) => matches.has(zone));

  const rows = (shown: readonly (TimeZonePlace & { offset: string | undefined })[], label: string) => <ul className="sheet-rows" aria-label={label}>
    {shown.map(({ zone, city, region, offset }) => {
      const note = timeZoneNote(zone, communityZone);
      return <li key={zone}>
        <button type="button" aria-pressed={sameTimeZone(zone, value)} onClick={() => onChoose(zone)}>
          <span className="time-zone-place">
            <span>{city}</span>{" "}
            {(note || region) && <span className="hint">{note ? note.charAt(0).toUpperCase() + note.slice(1) : region}</span>}
          </span>{" "}
          <span className="meta">{offset}</span>
        </button>
      </li>;
    })}
  </ul>;

  return <Sheet title="Time Zone" id={id} opener={opener} onClose={onClose}>
    <div className="time-zone-sheet">
      <div className="time-zone-search">
        <Field label="Search by city or region" controlProps={{ type: "search", value: search, autoComplete: "off", spellCheck: false,
          onChange: (event) => setSearch(event.target.value) }} />
      </div>
      {searching ? rows(found, "Matching time zones") : <>
        {rows(likely, "Likely time zones")}
        <hr />
        {rows(places.filter((place) => !likely.includes(place)), "All other time zones")}
      </>}
      <p role="status" className={searching && !found.length ? "hint" : "sr-only"}>{!searching ? ""
        : !found.length ? "No time zones match. Try a large city nearby." : found.length === 1 ? "1 time zone" : `${found.length} time zones`}</p>
    </div>
  </Sheet>;
}
