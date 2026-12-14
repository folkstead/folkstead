import sharp from "sharp";
import { crewHistoryFixture } from "./chat-history-fixture.js";

export const legacyMeetupAreas = ["Northwest", "Southwest", "Eastside", "Henderson", "Summerlin", "Virtual"] as const;
export const legacyProfilePhotoSide = 160;
export const legacyProfilePhotoMaxBytes = 48 * 1024;

export type ContactField = "phone" | "email";
export interface SyntheticContact {
  value: string;
  audience: "onlyMe" | "selected" | "everyone";
}

interface SyntheticProfile {
  memberId: number;
  bio?: string;
  areas?: readonly string[];
  phone?: SyntheticContact;
  email?: SyntheticContact;
  sobriety?: { date: string; show: boolean; celebrate: boolean };
}

interface SyntheticPair {
  ownerId: number;
  memberId: number;
}

export interface SyntheticProfiles {
  profiles: readonly SyntheticProfile[];
  grants: readonly (SyntheticPair & { field: ContactField })[];
  blocks: readonly SyntheticPair[];
  photos: readonly { memberId: number; jpeg: Buffer }[];
}

export async function profileHistoryFixture() {
  const photo = (background: string) => sharp({
    create: { width: legacyProfilePhotoSide, height: legacyProfilePhotoSide, channels: 3, background },
  }).jpeg().toBuffer();
  const profiles: SyntheticProfiles = {
    profiles: [
      { memberId: 1, bio: " Synthetic bio\r\nSecond line. ", areas: ["Northwest", "Virtual", "Unknown fixture area"],
        phone: { value: "(415) 555-0101", audience: "everyone" }, email: { value: " Fixture@EXAMPLE.TEST ", audience: "onlyMe" },
        sobriety: { date: "2020-02-29", show: true, celebrate: false } },
      { memberId: 7, bio: "Synthetic bio".repeat(100), phone: { value: "+14155550107", audience: "selected" },
        email: { value: "blocked@example.test", audience: "everyone" }, sobriety: { date: "2021-02-28", show: false, celebrate: true } },
      { memberId: 10, phone: { value: "+14155550110", audience: "selected" },
        sobriety: { date: "2021-02-29", show: true, celebrate: true } },
    ],
    grants: [
      { ownerId: 7, memberId: 10, field: "phone" },
      { ownerId: 10, memberId: 7, field: "phone" },
      { ownerId: 7, memberId: 1, field: "phone" },
      { ownerId: 10, memberId: 4, field: "phone" },
      { ownerId: 10, memberId: 999, field: "phone" },
      { ownerId: 1, memberId: 10, field: "phone" },
    ],
    blocks: [{ ownerId: 7, memberId: 10 }, { ownerId: 7, memberId: 4 }],
    photos: [
      { memberId: 1, jpeg: await photo("#dfa761") },
      { memberId: 4, jpeg: await photo("#788b61") },
    ],
  };
  return { source: { ...crewHistoryFixture(), slug: "synthetic-crew-profiles", name: "Synthetic crew profiles" }, profiles };
}
