import { currentTimeZoneName, renamedTimeZones } from "@folkstead/contracts/community";
import { localZone } from "./time-zone";

function offsetAt(timeZone: string, now: number) {
  try {
    return new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" }).formatToParts(now)
      .find(({ type }) => type === "timeZoneName")?.value;
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

/** The zone's current IANA name, or the spelling given when this browser only understands that one. */
function usableName(timeZone: string) {
  const name = currentTimeZoneName(timeZone);
  return name === timeZone || offsetAt(name, 0) !== undefined ? name : timeZone;
}

/** Every IANA zone the browser knows, plus UTC and the saved value when the list lacks them, each once under its current name. */
export function timeZoneChoices(current: string) {
  const known = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return [...new Set([...known, "UTC", current].map(usableName))].sort((left, right) => left.localeCompare(right));
}

/** Whether two spellings name the same zone, such as Asia/Calcutta and Asia/Kolkata. */
export function sameTimeZone(left: string, right: string) {
  return currentTimeZoneName(left) === currentTimeZoneName(right);
}

/** The city and the region around it: "Buenos Aires" in "Argentina, America". A zone without a city is its own name. */
function placeOf(timeZone: string) {
  const [city = "", ...region] = currentTimeZoneName(timeZone).replaceAll("_", " ").split("/").reverse();
  return { city, region: region.join(", ") };
}

/** What a member calls the zone: its city, under the current name. */
export function timeZoneCity(timeZone: string) {
  return placeOf(timeZone).city;
}

/** Why a zone is likely the one wanted: it is the community's, this device's, or both. */
export function timeZoneNote(timeZone: string, communityZone: string) {
  const device = sameTimeZone(timeZone, localZone());
  if (sameTimeZone(timeZone, communityZone)) return device ? "the community’s zone and this device’s" : "the community’s zone";
  return device ? "this device’s zone" : undefined;
}

/** "UTC−05:00", the zone's difference from UTC at `now`. Undefined for a zone this browser does not know. */
export function timeZoneOffset(timeZone: string, now: number) {
  const offset = offsetAt(timeZone, now);
  return offset && (offset === "GMT" ? "UTC+00:00" : offset.replace("GMT", "UTC").replace("-", "−"));
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[\s_/,]+/g, " ").trim();

const oldNames = new Map<string, string[]>();
for (const [old, current] of renamedTimeZones) oldNames.set(current, [...oldNames.get(current) ?? [], old]);

export interface TimeZonePlace {
  zone: string;
  city: string;
  region: string;
  /** What a search reads: the city, the region, and any earlier name, in lower case and without accents. */
  words: string;
}

/** The zones to choose from as places, in order of their city. */
export function timeZonePlaces(current: string): TimeZonePlace[] {
  return timeZoneChoices(current).map((zone) => {
    const place = placeOf(zone);
    return { zone, ...place, words: plain([place.city, place.region, zone, ...oldNames.get(zone) ?? []].join(" ")) };
  }).sort((left, right) => left.city.localeCompare(right.city) || left.region.localeCompare(right.region));
}

/** The places that hold every word typed, in any order. */
export function findTimeZones(places: readonly TimeZonePlace[], search: string) {
  const typed = plain(search).split(" ");
  return places.filter(({ words }) => typed.every((word) => words.includes(word)));
}
