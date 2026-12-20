import { usualDays, usualParts } from "#usual-times/contracts";
import type { UsualTimeSlot } from "#usual-times/contracts";
import type { ProfileDateFormat, ProfileDateSharing } from "#profile-dates/contracts";
import type * as schema from "../db/schema.js";
import type * as platformSchema from "#platform/api/schema";
import type { CommunityContent, DateSeed } from "./demo-content.js";

type DateExample = { name: string; format: ProfileDateFormat; sharing?: ProfileDateSharing };

export type ChoiceExample = {
  name: string;
  helpText: string;
  selection: "single" | "multiple";
  options: string[];
  /** Picks by member display name; `shared: false` is a draft only that member can see. */
  picks: Record<string, { options: string[]; shared: boolean }>;
};

/** Picks by member display name; `shared: false` is a draft only that member can see. */
type ValueExample = Record<string, { value: string; shared: boolean }>;
type TextExample = { name: string; helpText: string; format: "short" | "multiline"; values: ValueExample };
type LinkExample = { name: string; helpText: string; values: ValueExample };

export type DemoCommunity = {
  community: Pick<typeof platformSchema.community.$inferInsert, "slug" | "name" | "purpose" | "guidelines" | "theme">;
  /** Active members by display name. The owner comes first. */
  members: string[];
  hideMemberSince?: string[];
  /** A member whose access is suspended, so Community Admin has someone to restore. */
  suspended?: string;
  /** Members who show the Available to call badge here, by display name. */
  availableToCall?: string[];
  mainDates: DateExample[];
  /** Community Visible Choice fields, placed after the dates in the first section. */
  choices?: ChoiceExample[];
  /** Community Visible Text, Link, and Choice fields in their own "About" section after the dates. */
  about?: { texts: TextExample[]; links: LinkExample[]; choices: ChoiceExample[] };
  /** Turns Community Chat celebrations on for a full-date field, and has one member consent with a date whose first week ends today. */
  celebration?: { field: string; member: string };
  nestedDate?: { section: string; icon: typeof schema.profileDateSection.$inferInsert["icon"]; subsection: string; field: DateExample };
  content: CommunityContent;
};

/** Every user has the same display name in each community. The first eight can sign in from the demo page. */
export const people = [
  "Mary B", "Kyle G", "Jan G", "John C", "Debbie N", "Val M", "Lisa M", "Dylan H",
  "Marisa B", "Debbie S", "Amber A", "Leeanne K", "Suzy P", "Carol S", "Tina H", "Traci G", "Kamila P", "Caitlyn S",
  "Denise S", "Diane J", "Cheryl A", "Gloria C", "Julie W", "Sue G", "Yuki S",
] as const;

const slot = (day: UsualTimeSlot["day"], part: UsualTimeSlot["part"]): UsualTimeSlot => ({ day, part });
const fullWeek = usualDays.flatMap((day) => usualParts.map((part) => slot(day, part)));
/** Free at every time, so this person's Available to call badge shows whenever the demo is opened. */
const demoAlwaysFree = "Yuki S";
const usualTimePatterns = [
  [slot("thu", "evening"), slot("sat", "afternoon"), slot("sun", "morning")],
  [slot("fri", "evening"), slot("sat", "afternoon"), slot("sun", "afternoon")],
  [slot("tue", "evening"), slot("thu", "evening"), slot("sat", "morning"), slot("sat", "afternoon")],
  [slot("wed", "evening"), slot("fri", "evening"), slot("sun", "morning")],
  [slot("mon", "morning"), slot("sat", "afternoon"), slot("sun", "morning")],
];

/**
 * Usual times by person position, in canonical order: about two in three share a grid and the grids overlap, so a
 * community shows varied counts. One person dismissed the reminder (an empty grid, `[]`); the rest have no row.
 */
export function demoUsualTimes(index: number): UsualTimeSlot[] | undefined {
  if (people[index] === demoAlwaysFree) return fullWeek;
  if (index % 3 === 2) return index === 5 ? [] : undefined;
  return usualTimePatterns[index % usualTimePatterns.length];
}

const birthday: DateExample = { name: "Birthday", format: "month-day", sharing: "selected-or-community" };
const firstGame: DateExample = { name: "First Game", format: "full-date" };
const pad = (value: number) => String(value).padStart(2, "0");

/**
 * Fixed pattern of Profile Dates by member position: about three in four have each date, most share with the
 * community, some keep it private, and `selected` members share their Birthday with the listed people only.
 */
function dates(members: string[], selected: Record<string, string[]> = {}, extra: DateSeed[] = []): DateSeed[] {
  const rows = members.flatMap((name, index): DateSeed[] => {
    const recipients = selected[name];
    const own: DateSeed[] = [];
    if (recipients || index % 4 !== 3) {
      own.push([name, "Birthday", `${pad((index * 5 + 2) % 12 + 1)}-${pad((index * 7 + 3) % 28 + 1)}`, recipients ?? (index % 5 === 2 ? "only-me" : "community")]);
    }
    return own;
  });
  return [...rows, ...extra];
}

const rummikubMembers = ["Mary B", "John C", "Dylan H", "Marisa B", "Debbie S", "Carol S", "Traci G", "Kamila P", "Diane J", "Cheryl A", "Julie W", "Sue G"];
const mahjong1Members = ["Kyle G", "Mary B", "Jan G", "Marisa B", "Carol S", "Denise S", "Diane J", "Yuki S", "Julie W", "Dylan H"];
const mahjong2Members = ["Jan G", "Mary B", "Kyle G", "Marisa B", "Carol S", "Denise S", "Diane J", "Dylan H"];
const samba1Members = ["Kyle G", "Mary B", "Debbie N", "Dylan H", "Debbie S", "Amber A", "Leeanne K", "Suzy P", "Tina H", "Traci G", "Caitlyn S", "Gloria C",
  "Julie W", "Yuki S", "Jan G", "Diane J", "Sue G", "Lisa M"];
const samba2Members = ["Mary B", "Debbie S", "Amber A", "Leeanne K", "Suzy P", "Tina H", "Caitlyn S", "Kamila P", "Denise S", "Gloria C", "Yuki S", "Dylan H",
  "Val M", "Cheryl A"];
const pokerMembers = ["John C", "Mary B", "Dylan H", "Kyle G", "Traci G", "Sue G"];
const social1Members = ["Debbie N", "Debbie S", "Mary B", "Dylan H", "Val M", "Lisa M", "Amber A", "Leeanne K", "Suzy P", "Carol S", "Tina H", "Traci G",
  "Kamila P", "Caitlyn S", "Denise S", "Diane J", "Gloria C", "Julie W", "Sue G", "Yuki S"];
const social2Members = ["Val M", "Mary B", "Debbie S", "Amber A", "Leeanne K", "Dylan H", "Tina H", "Caitlyn S", "Gloria C", "Sue G", "Yuki S"];
const social3Members = ["Lisa M", "Mary B", "Tina H", "Gloria C", "Dylan H"];

const rummikub: CommunityContent = {
  threads: [
    { key: "rules", author: "Mary B", daysAgo: 22, title: "House rules we play by",
      body: "Jokers are wild, the first meld needs 30 points, and no one touches the tiles until the table agrees on the rules. Anything to add?",
      replies: [["Marisa B", 3, "Please add: a two-minute turn timer."], ["Carol S", 8, "Seconded. It keeps the evening moving."], ["Dylan H", 20, "As a beginner, I appreciate having the rules written down."]] },
    { key: "racks", author: "Debbie S", daysAgo: 11, title: "Who has the extra racks?",
      body: "We were short two racks last week. Can anyone bring a spare set?", replies: [["John C", 4, "I have four in my garage."], ["Traci G", 9, "I can pick them up from John."]], outcome: 0 },
    { key: "scoring", author: "Diane J", daysAgo: 5, title: "Scoring sheet ideas",
      body: "I made a scoring sheet with a column for each player and a running total. Does it work for everyone?",
      replies: [["Kamila P", 6, "Love it. Could it have space for a joker count?"], ["Mary B", 12, "I will print twenty copies."], ["Sue G", 30, "Perfect for Monday."]] },
  ],
  meetups: [
    { key: "past", state: "confirmed", title: "Rummikub Monday", organizer: "Mary B", inDays: -12, at: "13:00", durationMinutes: 150,
      description: "Three tables of rummikub and tea. Beginners are welcome.", mode: "in-person", location: "Community hall, table 3", meetingUrl: "",
      rsvps: [["John C", "yes"], ["Dylan H", "yes"], ["Marisa B", "yes"], ["Debbie S", "yes"], ["Carol S", "yes"], ["Traci G", "yes"],
        ["Kamila P", "yes"], ["Diane J", "yes"], ["Cheryl A", "yes"], ["Julie W", "maybe"], ["Sue G", "no"]] },
    { key: "monday", state: "confirmed", title: "Rummikub Monday", organizer: "Mary B", inDays: 4, at: "13:00", durationMinutes: 150,
      description: "Our usual tables. Table assignments are posted in Chat the night before.", mode: "in-person", location: "Community hall, table 3", meetingUrl: "",
      rsvps: [["Marisa B", "yes"], ["Carol S", "yes"], ["Traci G", "yes"], ["Kamila P", "maybe"], ["Diane J", "yes"], ["Sue G", "no", "time"]] },
    { key: "tournament", state: "proposed", title: "Winter rummikub tournament", organizer: "Marisa B", inDays: 16, at: "11:00", durationMinutes: 240,
      description: "A friendly tournament with a prize for the best sportsmanship. Tell us if you can play.", mode: "in-person", location: "Community hall", meetingUrl: "",
      rsvps: [["Carol S", "yes"], ["Debbie S", "yes"], ["Cheryl A", "maybe"]] },
    { key: "lesson", state: "rescheduled", title: "Beginner lesson", organizer: "Kamila P", inDays: 10, at: "18:30", durationMinutes: 75,
      description: "A gentle walk through the rules, online, for anyone who wants a refresher.", mode: "online", location: "", meetingUrl: "https://meet.example.test/rummikub-lesson",
      before: { inDays: 10, at: "14:00" },
      rsvps: [["Mary B", "yes"], ["Dylan H", "maybe"], ["John C", "yes"], ["Debbie S", "yes"], ["Traci G", "no", "time"]],
      laterRsvps: [["Debbie S", "yes"]] },
    { key: "outdoor", state: "cancelled", title: "Outdoor rummikub day", organizer: "Julie W", inDays: 7, at: "12:00", durationMinutes: 180,
      description: "Cancelled because rain is forecast. We will try again in spring.", mode: "in-person", location: "Riverside pavilion", meetingUrl: "",
      rsvps: [["Mary B", "yes"], ["Carol S", "yes"], ["Sue G", "maybe"]] },
  ],
  attendanceHidden: ["Traci G", "Kamila P"],
  ballots: [
    { title: "Winter tournament date", description: "Pick each day that works for you.", organizer: "Mary B", durationMinutes: 240, mode: "in-person",
      options: [{ inDays: 18, at: "11:00" }, { inDays: 19, at: "11:00" }, { inDays: 25, at: "11:00" }],
      responses: [["Marisa B", [0, 1]], ["Carol S", [1]], ["Debbie S", [0, 1, 2]], ["Traci G", [2]]] },
  ],
  chat: {
    messages: [
      { author: "Kamila P", hoursAgo: 840, body: "", notice: { kind: "member-joined" } },
      { author: "Marisa B", hoursAgo: 230, body: "What a great Monday. Carol, your sequence of runs was unreal.", reactions: { celebrate: ["Carol S", "Mary B"] } },
      { author: "Carol S", hoursAgo: 228, body: "Pure luck. I drew three jokers." },
      { author: "Mary B", hoursAgo: 200, body: "Reminder: the table assignments go up the night before each Monday.", pinned: true, reactions: { like: ["John C", "Dylan H", "Marisa B", "Debbie S"] } },
      { author: "Carol S", hoursAgo: 176, body: "", notice: { kind: "meetup-attendance", meetup: "monday", shared: true } },
      { author: "Traci G", hoursAgo: 174, body: "", notice: { kind: "meetup-attendance", meetup: "monday", shared: false } },
      { key: "racks", author: "Debbie S", hoursAgo: 170, body: "Does anyone have a spare set of racks?" },
      { author: "John C", hoursAgo: 168, quote: "racks", body: "I will bring four from the garage." },
      { author: "Traci G", hoursAgo: 150, thread: "racks", body: "Started a thread about the racks so we can keep track." },
      { author: "Kamila P", hoursAgo: 130, body: "Learned a new trick for counting points quickly. Happy to share." },
      { author: "Dylan H", hoursAgo: 128, body: "Please do! I am still counting on my fingers.", reactions: { like: ["Kamila P", "Mary B"], laugh: ["Marisa B", "Carol S"] } },
      { author: "Diane J", hoursAgo: 96, body: "Scoring sheets are ready. I left a stack in the hall cupboard." },
      { author: "Mary B", hoursAgo: 72, meetup: "monday", body: "Monday is confirmed. Please RSVP so I can plan the tables.", reactions: { like: ["Marisa B", "Carol S", "Diane J"] } },
      { key: "time", author: "Cheryl A", hoursAgo: 60, body: "Can we start at 12:30 instead?" },
      { author: "Marisa B", hoursAgo: 58, quote: "time", body: "The hall is only free from 1, sorry." },
      { author: "Julie W", hoursAgo: 30, body: "Making lemon cake for Monday." },
      { author: "Sue G", hoursAgo: 12, body: "Yes please. I will bring the tea.", reactions: { love: ["Julie W"] } },
      { author: "Carol S", hoursAgo: 6, body: "Does anyone have a ride from the north side?" },
      { author: "Traci G", hoursAgo: 2, body: "I can pick you up, Carol." },
    ],
    readBehind: { "Mary B": 3, "John C": 5, "Dylan H": 6, "Debbie S": 2, "Kamila P": 4, "Cheryl A": 8 },
  },
  announcements: {
    messages: [
      { author: "Mary B", hoursAgo: 220, body: "Welcome to Rummikub! Check Meetups for the next table and say hello in Chat.", reactions: { love: ["Dylan H", "John C", "Marisa B"] } },
      { author: "Mary B", hoursAgo: 40, body: "A winter tournament is being planned. Vote for dates in Meetups.", pinned: true },
    ],
    readBehind: { "John C": 1, "Dylan H": 2, "Marisa B": 1, "Carol S": 1, "Cheryl A": 2 },
  },
  dates: dates(rummikubMembers, { "Marisa B": ["John C", "Dylan H", "Mary B"] }),
};

const mahjong1: CommunityContent = {
  threads: [
    { key: "tiles", author: "Kyle G", daysAgo: 16, title: "Tile sets: bamboo or acrylic?",
      body: "Our bamboo set is chipping. Should we buy a new acrylic set or keep playing with what we have?",
      replies: [["Carol S", 5, "Acrylic is easier to clean."], ["Denise S", 12, "I love the sound of bamboo, but I will go along with the group."]] },
    { key: "tables", author: "Denise S", daysAgo: 6, title: "Table assignments for Thursdays",
      body: "I would like to rotate the tables so everyone plays with everyone. Here is a draft schedule.",
      replies: [["Kyle G", 3, "Thank you for doing this."], ["Jan G", 7, "Please keep me away from Diane's winning streak."], ["Diane J", 10, "No promises!"]] },
  ],
  meetups: [
    { key: "past", state: "confirmed", title: "Thursday mahjong", organizer: "Kyle G", inDays: -10, at: "14:00", durationMinutes: 180,
      description: "Two tables, tea and cookies.", mode: "in-person", location: "Library game room", meetingUrl: "",
      rsvps: [["Mary B", "yes"], ["Jan G", "yes"], ["Marisa B", "yes"], ["Carol S", "yes"], ["Denise S", "yes"], ["Diane J", "yes"],
        ["Yuki S", "maybe"]] },
    { key: "thursday", state: "confirmed", title: "Thursday mahjong", organizer: "Kyle G", inDays: 2, at: "14:00", durationMinutes: 180,
      description: "Table assignments will be posted the night before.", mode: "in-person", location: "Library game room", meetingUrl: "",
      rsvps: [["Mary B", "yes"], ["Marisa B", "yes"], ["Denise S", "yes"], ["Diane J", "maybe"], ["Yuki S", "yes"], ["Julie W", "no", "time"]] },
    { key: "lesson", state: "cancelled", title: "Beginner lesson", organizer: "Carol S", inDays: 8, at: "10:30", durationMinutes: 120,
      description: "Cancelled because the room is booked. We will find a new date.", mode: "in-person", location: "Library game room", meetingUrl: "",
      rsvps: [["Jan G", "yes"], ["Mary B", "yes"], ["Denise S", "maybe"], ["Yuki S", "no", "not-this-time"]] },
    { key: "tryout", state: "proposed", title: "New tile set tryout", organizer: "Carol S", inDays: 14, at: "14:00", durationMinutes: 150,
      description: "We are borrowing an acrylic set to compare. Let us know if you can come.", mode: "in-person", location: "Library game room", meetingUrl: "",
      rsvps: [["Denise S", "yes"], ["Diane J", "maybe"]] },
  ],
  attendanceHidden: ["Denise S"],
  ballots: [],
  chat: {
    messages: [
      { author: "Denise S", hoursAgo: 200, body: "Thank you for hosting, Kyle. The jasmine tea was perfect.", reactions: { love: ["Kyle G"] } },
      { author: "Kyle G", hoursAgo: 198, body: "My pleasure. The bamboo set is on its last legs though." },
      { author: "Carol S", hoursAgo: 150, thread: "tiles", body: "Opened a thread about replacing the tile set.", reactions: { like: ["Kyle G", "Jan G"] } },
      { author: "Marisa B", hoursAgo: 120, body: "Table 2 tips: bring a cushion. Those chairs are hard." },
      { author: "Kyle G", hoursAgo: 96, body: "Table assignments are in the thread. Please check yours.", pinned: true },
      { author: "Yuki S", hoursAgo: 60, body: "Can someone remind me what a kong scores?" },
      { author: "Diane J", hoursAgo: 58, body: "Four of a kind. I will bring the scoring card." },
      { author: "Denise S", hoursAgo: 20, body: "See you all Thursday!" },
      { author: "Julie W", hoursAgo: 5, body: "I cannot come this week, but I will see you at the next one." },
    ],
    readBehind: { "Kyle G": 3, "Mary B": 4, "Jan G": 4, "Diane J": 2 },
  },
  announcements: {
    messages: [{ author: "Kyle G", hoursAgo: 60, body: "Thursday tables are set. Check the thread for your table and bring a snack to share.", reactions: { like: ["Mary B", "Jan G"] } }],
    readBehind: { "Jan G": 1, "Marisa B": 1 },
  },
  dates: dates(mahjong1Members, { "Denise S": ["Jan G", "Kyle G"] }),
};

const mahjong2: CommunityContent = {
  threads: [
    { key: "sets", author: "Jan G", daysAgo: 14, title: "Whose tile set do we use?",
      body: "We have two sets between us. Let us decide who brings which so the tables stay balanced.",
      replies: [["Kyle G", 4, "I can bring the acrylic set."], ["Marisa B", 9, "I have a travel set for a third table."]] },
    { key: "etiquette", author: "Carol S", daysAgo: 7, title: "Table etiquette reminders",
      body: "Gentle reminders: no phones at the table, and let a player finish their discard before you pick it up.",
      replies: [["Jan G", 2, "Thank you for saying this kindly."]] },
  ],
  meetups: [
    { key: "past", state: "confirmed", title: "Mahjong night", organizer: "Jan G", inDays: -9, at: "18:30", durationMinutes: 150,
      description: "Two tables, dessert, and a lot of laughing.", mode: "in-person", location: "Jan's dining room", meetingUrl: "",
      rsvps: [["Mary B", "yes"], ["Kyle G", "yes"], ["Marisa B", "yes"], ["Carol S", "yes"], ["Denise S", "yes"], ["Diane J", "maybe"]] },
    { key: "night", state: "confirmed", title: "Mahjong night", organizer: "Jan G", inDays: 5, at: "18:30", durationMinutes: 150,
      description: "Same tables as last time. Bring a dessert if you can.", mode: "in-person", location: "Jan's dining room", meetingUrl: "",
      rsvps: [["Mary B", "yes"], ["Kyle G", "yes"], ["Carol S", "yes"], ["Denise S", "maybe"], ["Dylan H", "yes"]] },
    { key: "swap", state: "proposed", title: "Tile swap and table assignments", organizer: "Marisa B", inDays: 12, at: "18:00", durationMinutes: 120,
      description: "Try a new rotation so each player meets everyone.", mode: "in-person", location: "Community room", meetingUrl: "",
      rsvps: [["Carol S", "yes"], ["Diane J", "maybe"]] },
  ],
  attendanceHidden: ["Carol S"],
  ballots: [],
  chat: {
    messages: [
      { author: "Jan G", hoursAgo: 190, body: "Thank you all for coming. The lemon bars disappeared quickly.", reactions: { like: ["Mary B", "Kyle G"], "folded-hands": ["Dylan H"] } },
      { author: "Dylan H", hoursAgo: 150, body: "I would love the recipe, Diane." },
      { author: "Diane J", hoursAgo: 148, body: "Posting it tonight." },
      { author: "Jan G", hoursAgo: 100, body: "Table assignments for Saturday: I will post them here the night before.", pinned: true },
      { author: "Marisa B", hoursAgo: 70, body: "Can I request a table with Carol? She teaches the best strategy." },
      { author: "Carol S", hoursAgo: 50, body: "You are too kind.", reactions: { love: ["Marisa B"] } },
      { author: "Denise S", hoursAgo: 24, body: "Running ten minutes late next time. Please start without me." },
      { author: "Diane J", hoursAgo: 4, body: "Anyone want to carpool?" },
    ],
    readBehind: { "Jan G": 3, "Mary B": 3, "Kyle G": 4, "Dylan H": 2 },
  },
  announcements: {
    messages: [{ author: "Jan G", hoursAgo: 60, body: "Mahjong night is confirmed. Please RSVP so I know how many tables to set.", reactions: { like: ["Kyle G", "Mary B", "Carol S"] } }],
    readBehind: { "Kyle G": 1, "Marisa B": 1, "Denise S": 1 },
  },
  dates: dates(mahjong2Members, { "Carol S": ["Kyle G", "Jan G"] }),
};

const samba1: CommunityContent = {
  threads: [
    { key: "schedule", author: "Kyle G", daysAgo: 21, title: "Rehearsal schedule and what to bring",
      body: "Saturdays at 10, in the studio. Bring water, comfortable shoes, and your instrument or a pair of sticks.",
      replies: [["Mary B", 4, "Is there a place to leave bags?"], ["Kyle G", 6, "Yes, lockers in the hallway."], ["Dylan H", 30, "Thank you. I will bring my own sticks."]], outcome: 1 },
    { key: "costumes", author: "Amber A", daysAgo: 9, title: "Costume fittings: sizes and colors",
      body: "Please reply with your size and your preferred color. Headpieces are one size and adjustable.",
      replies: [["Debbie S", 3, "Medium, teal please."], ["Tina H", 5, "Large, orange."], ["Gloria C", 8, "Small, any color. Surprise me."], ["Lisa M", 20, "Medium, gold."]] },
    { key: "drums", author: "Tina H", daysAgo: 6, title: "Drum section: borrow or buy?",
      body: "Several of us are thinking about buying our own surdos. Does the group share instruments or should we each buy?",
      replies: [["Kyle G", 2, "We have six to lend. Ask me after rehearsal."], ["Traci G", 12, "Borrowing is fine for now."]] },
    { key: "route", author: "Gloria C", daysAgo: 3, title: "Parade route thoughts",
      body: "The north route has more shade. Could we practice it once before the day?", replies: [["Suzy P", 4, "Yes please. My feet agree."]] },
  ],
  meetups: [
    { key: "past", state: "confirmed", title: "Saturday rehearsal", organizer: "Kyle G", inDays: -12, at: "10:00", durationMinutes: 150,
      description: "Full band run-through of the opening and the finale.", mode: "in-person", location: "Studio on Pine", meetingUrl: "",
      rsvps: [["Mary B", "yes"], ["Debbie N", "yes"], ["Dylan H", "yes"], ["Debbie S", "yes"], ["Amber A", "yes"], ["Leeanne K", "yes"],
        ["Suzy P", "yes"], ["Tina H", "yes"], ["Traci G", "yes"], ["Caitlyn S", "yes"], ["Gloria C", "maybe"], ["Julie W", "no"]] },
    { key: "rehearsal", state: "confirmed", title: "Saturday rehearsal", organizer: "Kyle G", inDays: 3, at: "10:00", durationMinutes: 150,
      description: "We will work on the break pattern. Bring water and arrive ten minutes early.", mode: "in-person", location: "Studio on Pine", meetingUrl: "",
      rsvps: [["Mary B", "yes"], ["Debbie N", "yes"], ["Amber A", "yes"], ["Leeanne K", "yes"], ["Suzy P", "yes"], ["Tina H", "yes"],
        ["Traci G", "yes"], ["Caitlyn S", "yes"], ["Gloria C", "maybe"], ["Julie W", "no"], ["Yuki S", "yes"]] },
    { key: "fitting", state: "proposed", title: "Costume fitting", organizer: "Debbie S", inDays: 9, at: "14:00", durationMinutes: 120,
      description: "Try on your costume and let us know about any changes.", mode: "in-person", location: "Studio on Pine, back room", meetingUrl: "",
      rsvps: [["Amber A", "yes"], ["Tina H", "yes"], ["Gloria C", "maybe"]] },
    { key: "dress", state: "rescheduled", title: "Dress rehearsal", organizer: "Amber A", inDays: 14, at: "18:00", durationMinutes: 150,
      description: "Full costumes and a full run-through with the drum section.", mode: "in-person", location: "Studio on Pine", meetingUrl: "",
      before: { inDays: 14, at: "16:00" },
      rsvps: [["Kyle G", "yes"], ["Debbie N", "yes"], ["Lisa M", "maybe"], ["Dylan H", "maybe"], ["Mary B", "yes"], ["Jan G", "yes"],
        ["Suzy P", "yes"], ["Tina H", "yes"]],
      laterRsvps: [["Suzy P", "yes"], ["Tina H", "yes"]] },
    { key: "beach", state: "cancelled", title: "Beach drumming", organizer: "Caitlyn S", inDays: 6, at: "11:00", durationMinutes: 180,
      description: "Cancelled because of high winds. We will pick a new day.", mode: "in-person", location: "North beach", meetingUrl: "",
      rsvps: [["Mary B", "yes"], ["Yuki S", "yes"], ["Sue G", "maybe"], ["Dylan H", "yes"]] },
  ],
  attendanceHidden: ["Traci G", "Yuki S"],
  ballots: [
    { title: "Parade after-party", description: "Choose every evening that works for you.", organizer: "Suzy P", durationMinutes: 180, mode: "in-person",
      options: [{ inDays: 10, at: "19:00" }, { inDays: 11, at: "19:00" }, { inDays: 13, at: "18:30" }],
      responses: [["Debbie S", [0, 1]], ["Amber A", [1]], ["Tina H", [0, 1, 2]], ["Gloria C", [2]], ["Traci G", [1]], ["Leeanne K", [0]]] },
  ],
  chat: {
    messages: [
      { author: "Kyle G", hoursAgo: 228, body: "Great rehearsal on Saturday. The surdo section sounded fantastic.", reactions: { celebrate: ["Debbie N", "Amber A", "Tina H"] } },
      { author: "Tina H", hoursAgo: 226, body: "Thank you! I practiced the break pattern all week." },
      { key: "fit", author: "Amber A", hoursAgo: 220, body: "Costume fittings are coming up. Please send me your sizes." },
      { author: "Debbie S", hoursAgo: 218, quote: "fit", body: "Medium for me. Do the headpieces come in one size?" },
      { author: "Amber A", hoursAgo: 216, body: "One size, adjustable." },
      { author: "Suzy P", hoursAgo: 200, body: "Does anyone need a ride to rehearsal on Saturday?" },
      { author: "Caitlyn S", hoursAgo: 199, body: "I can take two. Leaving from the library at 9:30." },
      { author: "Gloria C", hoursAgo: 196, thread: "costumes", body: "Posted the costume colors in Discussions.", reactions: { like: ["Amber A", "Debbie S"] } },
      { key: "finale", author: "Yuki S", hoursAgo: 190, body: "Can we run the finale twice this week?" },
      { author: "Kyle G", hoursAgo: 188, quote: "finale", body: "Yes, twice. Then we rest." },
      { key: "whistle", author: "Leeanne K", hoursAgo: 170, body: "I lost my whistle. Does anyone have a spare?" },
      { author: "Traci G", hoursAgo: 168, quote: "whistle", body: "I have two. Bring a dollar for the club fund.", reactions: { like: ["Leeanne K"] } },
      { author: "Debbie N", hoursAgo: 150, body: "Debbie S and I are on snack duty this week.", reactions: { love: ["Debbie S"] } },
      { author: "Kyle G", hoursAgo: 120, body: "Rehearsal rules: arrive ten minutes early, mark your spot, and drink water.", pinned: true,
        reactions: { like: ["Mary B", "Debbie N", "Dylan H", "Amber A", "Tina H", "Suzy P"], love: ["Gloria C"] } },
      { author: "Julie W", hoursAgo: 100, body: "Is the dress rehearsal still on the calendar?" },
      { author: "Amber A", hoursAgo: 98, body: "Yes, though I may move the time. Watch Meetups." },
      { author: "Kyle G", hoursAgo: 72, meetup: "rehearsal", body: "Saturday rehearsal is confirmed. Please RSVP.", reactions: { like: ["Amber A", "Tina H", "Suzy P", "Caitlyn S"] } },
      { author: "Diane J", hoursAgo: 60, body: "Where do we park?" },
      { author: "Tina H", hoursAgo: 58, body: "The lot behind the studio is free on weekends." },
      { author: "Lisa M", hoursAgo: 40, body: "Looking forward to Saturday!" },
      { author: "Caitlyn S", hoursAgo: 30, body: "The new drum skins arrived." },
      { author: "Gloria C", hoursAgo: 20, body: "Photos from the last parade are in the shared album." },
      { author: "Suzy P", hoursAgo: 10, body: "Please vote on the after-party date in Meetups!" },
      { author: "Yuki S", hoursAgo: 4, body: "See you all Saturday." },
    ],
    readBehind: { "Kyle G": 4, "Mary B": 5, "Debbie N": 3, "Dylan H": 6, "Jan G": 4, "Lisa M": 3, "Amber A": 2, "Traci G": 8, "Sue G": 12 },
  },
  announcements: {
    messages: [
      { author: "Kyle G", hoursAgo: 216, body: "Welcome to Samba 1! Rehearsals are Saturdays at 10. Start with the rehearsal rules in Chat.", reactions: { love: ["Mary B", "Debbie N", "Dylan H"] } },
      { author: "Kyle G", hoursAgo: 100, body: "Costume fittings are coming up. Please answer the costume thread in Discussions." },
      { author: "Kyle G", hoursAgo: 30, body: "We are choosing a date for the after-party. Vote in Meetups.", pinned: true, reactions: { celebrate: ["Amber A", "Tina H"] } },
    ],
    readBehind: { "Mary B": 2, "Debbie N": 1, "Dylan H": 2, "Jan G": 1, "Lisa M": 3, "Amber A": 1 },
  },
  dates: dates(samba1Members, { "Tina H": ["Kyle G", "Jan G", "Debbie N"], "Gloria C": ["Lisa M", "Mary B"] }, [
    ["Kyle G", "First Parade", "2022-11-12", "community"], ["Amber A", "First Parade", "2023-02-18", ["Kyle G", "Mary B"]], ["Tina H", "First Parade", "2023-02-18", "community"],
    ["Suzy P", "First Parade", "2024-03-09", "only-me"],
  ]),
};

const samba2: CommunityContent = {
  threads: [
    { key: "times", author: "Mary B", daysAgo: 20, title: "Rehearsal times for the second group",
      body: "We rehearse Tuesday evenings at 6:30. If that clashes with work, tell me and we will look at another time.",
      replies: [["Debbie S", 4, "Tuesdays are perfect for me."], ["Yuki S", 10, "I may be late some weeks, is that okay?"], ["Mary B", 12, "Of course."]] },
    { key: "repairs", author: "Amber A", daysAgo: 10, title: "Costume repair tips",
      body: "Sequins keep falling off. Does anyone know a glue that survives a parade?", replies: [["Tina H", 5, "Fabric glue and a quick stitch."], ["Gloria C", 14, "I will bring my sewing kit."]] },
    { key: "borrow", author: "Denise S", daysAgo: 4, title: "Borrowing instruments",
      body: "Can we sign out instruments overnight if we practice at home?", replies: [["Mary B", 3, "Yes, write it on the clipboard by the door."]] },
  ],
  meetups: [
    { key: "past", state: "confirmed", title: "Tuesday rehearsal", organizer: "Mary B", inDays: -11, at: "18:30", durationMinutes: 120,
      description: "Warm up, then the second half of the parade set.", mode: "in-person", location: "Studio on Pine", meetingUrl: "",
      rsvps: [["Debbie S", "yes"], ["Amber A", "yes"], ["Leeanne K", "yes"], ["Suzy P", "yes"], ["Tina H", "yes"], ["Caitlyn S", "yes"],
        ["Kamila P", "yes"], ["Denise S", "yes"], ["Gloria C", "maybe"], ["Yuki S", "no"]] },
    { key: "rehearsal", state: "confirmed", title: "Tuesday rehearsal", organizer: "Mary B", inDays: 4, at: "18:30", durationMinutes: 120,
      description: "We will run the full set twice.", mode: "in-person", location: "Studio on Pine", meetingUrl: "",
      rsvps: [["Debbie S", "yes"], ["Amber A", "yes"], ["Leeanne K", "maybe"], ["Suzy P", "yes"], ["Tina H", "yes"], ["Caitlyn S", "yes"], ["Yuki S", "no"]] },
    { key: "swap", state: "proposed", title: "Costume swap", organizer: "Tina H", inDays: 10, at: "15:00", durationMinutes: 120,
      description: "Bring costumes you have outgrown and take home something that fits.", mode: "in-person", location: "Studio on Pine, back room", meetingUrl: "",
      rsvps: [["Amber A", "yes"], ["Gloria C", "yes"], ["Denise S", "maybe"]] },
    { key: "street", state: "cancelled", title: "Street parade practice", organizer: "Caitlyn S", inDays: 8, at: "17:30", durationMinutes: 120,
      description: "Cancelled because the street closure was not approved.", mode: "in-person", location: "Elm Street", meetingUrl: "",
      rsvps: [["Val M", "yes"], ["Debbie S", "yes"], ["Suzy P", "maybe"]] },
  ],
  attendanceHidden: ["Kamila P"],
  ballots: [],
  chat: {
    messages: [
      { author: "Mary B", hoursAgo: 220, body: "Thank you for a lovely rehearsal. The second half is coming together.", reactions: { celebrate: ["Debbie S", "Amber A", "Tina H"] } },
      { author: "Amber A", hoursAgo: 218, body: "I think the whistle breaks are sharper already." },
      { key: "ride", author: "Suzy P", hoursAgo: 190, body: "Anyone want to carpool on Tuesday?" },
      { author: "Yuki S", hoursAgo: 188, quote: "ride", body: "Yes please, I can meet you at the library." },
      { author: "Mary B", hoursAgo: 150, body: "Rehearsal rules: be on time, mark your spot, and bring water.", pinned: true, reactions: { like: ["Debbie S", "Leeanne K", "Caitlyn S"] } },
      { author: "Tina H", hoursAgo: 130, thread: "repairs", body: "More tips in the costume repair thread.", reactions: { like: ["Amber A"] } },
      { author: "Gloria C", hoursAgo: 110, body: "I will bring extra safety pins." },
      { author: "Denise S", hoursAgo: 90, body: "Is the studio open early on Tuesdays?" },
      { author: "Mary B", hoursAgo: 80, body: "Doors open at 6.", reactions: { like: ["Denise S"] } },
      { author: "Mary B", hoursAgo: 70, meetup: "rehearsal", body: "Tuesday rehearsal is confirmed. Please RSVP." },
      { author: "Leeanne K", hoursAgo: 50, body: "Is there a dress code?" },
      { author: "Kamila P", hoursAgo: 48, body: "Comfy shoes and anything you can move in." },
      { author: "Caitlyn S", hoursAgo: 20, body: "New drum skins are in." },
      { author: "Amber A", hoursAgo: 8, body: "Costume swap is on the calendar. Please RSVP." },
      { author: "Debbie S", hoursAgo: 3, body: "Count me in.", reactions: { love: ["Amber A"] } },
    ],
    readBehind: { "Mary B": 4, "Val M": 4, "Debbie S": 2, "Cheryl A": 6 },
  },
  announcements: {
    messages: [
      { author: "Mary B", hoursAgo: 200, body: "Welcome to Samba 2! We meet Tuesdays at 6:30. Say hello in Chat.", reactions: { love: ["Debbie S", "Amber A", "Val M"] } },
      { author: "Mary B", hoursAgo: 48, body: "The costume swap is next week. Bring what you do not need.", pinned: true },
    ],
    readBehind: { "Val M": 1, "Debbie S": 1, "Amber A": 2, "Dylan H": 2 },
  },
  dates: dates(samba2Members, { "Amber A": ["Val M", "Mary B"] }),
};

const poker: CommunityContent = {
  threads: [
    { key: "rules", author: "John C", daysAgo: 18, title: "Buy-in and house rules",
      body: "Ten dollars buy-in, one re-buy, and everything goes back in the pot for the next game. Fair?",
      replies: [["Kyle G", 3, "Fair."], ["Traci G", 10, "Can we add a rule about phones at the table?"], ["Mary B", 20, "Yes please."]] },
  ],
  meetups: [
    { key: "past", state: "confirmed", title: "Friday poker, hosted by John", organizer: "John C", inDays: -7, at: "19:30", durationMinutes: 210,
      description: "Texas hold'em, ten dollar buy-in, snacks provided.", mode: "in-person", location: "John's kitchen table", meetingUrl: "",
      rsvps: [["Mary B", "yes"], ["Dylan H", "yes"], ["Kyle G", "yes"], ["Traci G", "yes"], ["Sue G", "maybe"]] },
    { key: "friday", state: "confirmed", title: "Friday poker, hosted by Traci", organizer: "Traci G", inDays: 4, at: "19:30", durationMinutes: 210,
      description: "Host rotation continues. Ten dollar buy-in.", mode: "in-person", location: "Traci's den", meetingUrl: "",
      rsvps: [["John C", "yes"], ["Mary B", "maybe"], ["Kyle G", "yes"], ["Sue G", "yes"]] },
  ],
  attendanceHidden: ["Sue G"],
  ballots: [],
  chat: {
    messages: [
      { author: "John C", hoursAgo: 150, body: "Thanks for coming. Sue, you play a very patient game.", reactions: { like: ["Sue G"] } },
      { author: "Sue G", hoursAgo: 148, body: "I just never fold." },
      { author: "Traci G", hoursAgo: 40, body: "I am hosting this Friday. Parking is on the left.", reactions: { like: ["John C", "Kyle G"] } },
      { author: "Sue G", hoursAgo: 6, body: "I will bring chips and a deck of cards." },
    ],
    readBehind: { "John C": 2, "Mary B": 2, "Dylan H": 3, "Kyle G": 2 },
  },
  announcements: {
    messages: [{ author: "John C", hoursAgo: 120, body: "Host rotation: John, Traci, Sue, Kyle, then back to John. Swap with someone if you cannot host." }],
    readBehind: { "Mary B": 1, "Kyle G": 1, "Dylan H": 1 },
  },
  dates: dates(pokerMembers, { "Traci G": ["John C", "Dylan H"] }),
};

const social1: CommunityContent = {
  threads: [
    { key: "welcome", author: "Debbie N", daysAgo: 21, title: "Welcome and how this group works",
      body: "We meet for coffee, dinners, and day trips. Everyone is welcome and every plan is optional. Introduce yourself here!",
      replies: [["Debbie S", 3, "Hello from the other Debbie!"], ["Dylan H", 8, "Glad to be here."], ["Val M", 20, "Looking forward to the outings."]] },
    { key: "restaurants", author: "Debbie S", daysAgo: 9, title: "Restaurant ideas for the next outing",
      body: "Add your suggestions. I would like to try the new Thai place and the old diner.",
      replies: [["Amber A", 2, "The Thai place has gluten-free options."], ["Caitlyn S", 5, "I vote for the diner."], ["Tina H", 12, "Either works for me."]], outcome: 0 },
    { key: "swap", author: "Julie W", daysAgo: 6, title: "Book swap shelf",
      body: "I am putting a shelf of paperbacks in the community room. Take one, leave one.", replies: [["Yuki S", 4, "Wonderful idea."], ["Sue G", 9, "I will bring my mysteries."]] },
    { key: "walk", author: "Yuki S", daysAgo: 3, title: "Walking group?",
      body: "Would anyone join a short morning walk before our coffee meetups?", replies: [["Kamila P", 5, "Count me in."], ["Lisa M", 8, "I can do Wednesdays."]] },
  ],
  meetups: [
    { key: "past", state: "confirmed", title: "Coffee morning", organizer: "Debbie S", inDays: -9, at: "10:00", durationMinutes: 120,
      description: "Coffee, pastries, and conversation.", mode: "in-person", location: "Corner Cafe", meetingUrl: "",
      rsvps: [["Debbie N", "yes"], ["Mary B", "yes"], ["Dylan H", "yes"], ["Val M", "yes"], ["Lisa M", "yes"], ["Amber A", "yes"],
        ["Leeanne K", "yes"], ["Suzy P", "yes"], ["Carol S", "yes"], ["Tina H", "yes"], ["Julie W", "maybe"], ["Sue G", "no"]] },
    { key: "dinner", state: "confirmed", title: "Dinner at the new Thai place", organizer: "Debbie N", inDays: 5, at: "18:30", durationMinutes: 120,
      description: "A table for twenty is reserved. Tell us about any allergies.", mode: "in-person", location: "Bangkok Garden, Main Street", meetingUrl: "",
      rsvps: [["Debbie S", "yes"], ["Mary B", "yes"], ["Amber A", "yes"], ["Leeanne K", "yes"], ["Suzy P", "yes"], ["Carol S", "maybe"],
        ["Tina H", "yes"], ["Traci G", "yes"], ["Caitlyn S", "yes"], ["Denise S", "no"], ["Yuki S", "yes"]] },
    { key: "craft", state: "proposed", title: "Game and craft afternoon", organizer: "Julie W", inDays: 11, at: "14:00", durationMinutes: 180,
      description: "Cards, puzzles, and knitting. Join in the community room or online for the first hour.", mode: "hybrid", location: "Community room",
      meetingUrl: "https://meet.example.test/social-group-1",
      rsvps: [["Debbie S", "yes", "in-person"], ["Amber A", "yes", "online"], ["Tina H", "maybe", "in-person"]] },
    { key: "gallery", state: "rescheduled", title: "Gallery visit", organizer: "Tina H", inDays: 13, at: "11:00", durationMinutes: 120,
      description: "A guided tour of the new gallery, followed by lunch.", mode: "in-person", location: "City Gallery",  meetingUrl: "",
      before: { inDays: 12, at: "15:00" },
      rsvps: [["Mary B", "yes"], ["Dylan H", "yes"], ["Val M", "maybe"], ["Lisa M", "yes"], ["Debbie N", "yes"], ["Amber A", "yes"]],
      laterRsvps: [["Amber A", "yes"]] },
    { key: "potluck", state: "cancelled", title: "Potluck in the park", organizer: "Suzy P", inDays: 7, at: "12:30", durationMinutes: 180,
      description: "Cancelled because of the forecast. We will find a rain date.", mode: "in-person", location: "Willow Park",  meetingUrl: "",
      rsvps: [["Val M", "yes"], ["Debbie N", "yes"], ["Lisa M", "maybe"], ["Mary B", "yes"], ["Dylan H", "yes"]] },
    { key: "river-walk", state: "proposed", title: "River walk and coffee", organizer: "Kamila P", inDays: 8, at: "09:00", durationMinutes: 90,
      description: "An easy two miles along the river, then coffee.", mode: "in-person", location: "Boathouse steps", meetingUrl: "",
      rsvps: [["Yuki S", "yes"], ["Lisa M", "maybe"]] },
    { key: "soup", state: "proposed", title: "Soup swap", organizer: "Dylan H", inDays: 14, at: "17:30", durationMinutes: 90,
      description: "Bring a pot to share and take home three others.", mode: "in-person", location: "Community room", meetingUrl: "",
      rsvps: [["Debbie N", "yes"], ["Suzy P", "maybe"], ["Carol S", "no", "time"]] },
    { key: "bowling", state: "rescheduled", title: "Bowling night", organizer: "Leeanne K", inDays: 18, at: "19:00", durationMinutes: 120,
      description: "Two lanes are booked. Shoes are included.", mode: "in-person", location: "Maple Lanes", meetingUrl: "",
      before: { inDays: 17, at: "18:00" },
      rsvps: [["Dylan H", "yes"], ["Caitlyn S", "yes"], ["Traci G", "maybe"]],
      laterRsvps: [["Caitlyn S", "yes"]] },
    { key: "museum", state: "cancelled", title: "Museum morning", organizer: "Yuki S", inDays: 10, at: "10:30", durationMinutes: 120,
      description: "Cancelled because the museum is closed for repairs.", mode: "in-person", location: "Harbor Museum", meetingUrl: "",
      rsvps: [["Dylan H", "maybe"], ["Julie W", "yes"]] },
  ],
  attendanceHidden: ["Amber A"],
  ballots: [
    { title: "Winter outing", description: "Pick every day that suits you for the winter outing.", organizer: "Debbie S", durationMinutes: 240, mode: "in-person",
      options: [{ inDays: 16, at: "10:00" }, { inDays: 17, at: "10:00" }, { inDays: 20, at: "14:00" }],
      responses: [["Amber A", [0, 1]], ["Leeanne K", [1]], ["Suzy P", [0, 1, 2]], ["Carol S", [2]], ["Tina H", [1]], ["Yuki S", [0]], ["Julie W", [1, 2]]] },
  ],
  chat: {
    messages: [
      { author: "Debbie S", hoursAgo: 230, body: "Thanks everyone for coffee. The croissants were gone in minutes.", reactions: { like: ["Debbie N", "Amber A"] } },
      { author: "Debbie N", hoursAgo: 228, body: "For the record, I am Debbie N and she is Debbie S. Please do not mix us up!", reactions: { celebrate: ["Debbie S", "Val M"] } },
      { author: "Leeanne K", hoursAgo: 220, body: "Impossible. You are both lovely." },
      { author: "Julie W", hoursAgo: 200, thread: "swap", body: "The book swap shelf is open, details in Discussions.", reactions: { love: ["Yuki S", "Sue G"] } },
      { key: "walk", author: "Yuki S", hoursAgo: 180, body: "Anyone up for a short walk before coffee?" },
      { author: "Kamila P", hoursAgo: 178, quote: "walk", body: "Yes, I will meet you at the fountain." },
      { author: "Suzy P", hoursAgo: 150, body: "Please post any dietary needs for the dinner so we can tell the restaurant.", pinned: true, reactions: { like: ["Debbie N", "Mary B", "Dylan H", "Val M", "Lisa M"] } },
      { author: "Denise S", hoursAgo: 140, body: "I am gluten-free." },
      { author: "Tina H", hoursAgo: 138, body: "Vegetarian here." },
      { author: "Debbie N", hoursAgo: 100, meetup: "dinner", body: "The dinner is confirmed. Please RSVP so the restaurant knows how many.", reactions: { like: ["Debbie S", "Amber A", "Suzy P", "Tina H"] } },
      { author: "Carol S", hoursAgo: 90, body: "Can I bring a guest?" },
      { author: "Debbie N", hoursAgo: 88, body: "Yes, please note it in your reply." },
      { author: "Caitlyn S", hoursAgo: 70, body: "Anyone want to carpool from the east side?" },
      { author: "Traci G", hoursAgo: 68, body: "I have two seats." },
      { author: "Gloria C", hoursAgo: 60, body: "I just joined the book swap. The mystery section is great." },
      { author: "Amber A", hoursAgo: 48, body: "The Thai place has a vegan menu, Tina." },
      { author: "Tina H", hoursAgo: 46, body: "Wonderful news!", reactions: { love: ["Amber A"] } },
      { author: "Lisa M", hoursAgo: 40, body: "I will bring my knitting to the craft afternoon." },
      { author: "Julie W", hoursAgo: 30, body: "Please vote on the winter outing date in Meetups." },
      { author: "Sue G", hoursAgo: 20, body: "Done. Thank you for organizing, Debbie S." },
      { author: "Yuki S", hoursAgo: 10, body: "Walking group meets at 9 on Wednesday." },
      { author: "Kamila P", hoursAgo: 4, body: "See you there." },
    ],
    readBehind: { "Debbie N": 4, "Mary B": 5, "Dylan H": 6, "Val M": 3, "Lisa M": 4, "Amber A": 2, "Traci G": 9, "Sue G": 1 },
  },
  announcements: {
    messages: [
      { author: "Debbie N", hoursAgo: 220, body: "Welcome to Social Group 1! Introduce yourself in Discussions and check Meetups for the next gathering.", reactions: { love: ["Debbie S", "Val M", "Lisa M"] } },
      { author: "Debbie N", hoursAgo: 100, body: "The Thai dinner is on the calendar. Please RSVP by Friday." },
      { author: "Debbie N", hoursAgo: 30, body: "We are picking a winter outing date. Vote in Meetups.", pinned: true, reactions: { celebrate: ["Debbie S", "Amber A"] } },
    ],
    readBehind: { "Mary B": 2, "Dylan H": 1, "Val M": 2, "Lisa M": 3, "Debbie S": 1, "Amber A": 1, "Suzy P": 2 },
  },
  dates: dates(social1Members, { "Amber A": ["Val M", "Lisa M", "Debbie N", "Dylan H"], "Suzy P": ["Mary B", "Dylan H"] }),
};

const social2: CommunityContent = {
  threads: [
    { key: "welcome", author: "Val M", daysAgo: 17, title: "Welcome to Social Group 2",
      body: "We are a relaxed group that meets for brunch and movie nights. Share your favorite local spots here.",
      replies: [["Debbie S", 3, "The bakery on Elm does a great brunch."], ["Gloria C", 9, "Adding the little cafe by the river."]] },
    { key: "movies", author: "Sue G", daysAgo: 7, title: "Movie night picks",
      body: "Which films should we watch this winter? I am happy with classics and comedies.",
      replies: [["Yuki S", 2, "Something with subtitles, please."], ["Leeanne K", 6, "Any musical."], ["Mary B", 10, "I would watch anything with popcorn."]] },
  ],
  meetups: [
    { key: "past", state: "confirmed", title: "Sunday brunch", organizer: "Val M", inDays: -8, at: "11:00", durationMinutes: 120,
      description: "Brunch at the bakery, a table for twelve.", mode: "in-person", location: "Elm Street Bakery", meetingUrl: "",
      rsvps: [["Mary B", "yes"], ["Debbie S", "yes"], ["Amber A", "yes"], ["Leeanne K", "yes"], ["Dylan H", "yes"], ["Tina H", "yes"],
        ["Gloria C", "maybe"], ["Sue G", "no"]] },
    { key: "movie", state: "confirmed", title: "Movie night", organizer: "Gloria C", inDays: 6, at: "19:00", durationMinutes: 150,
      description: "A classic comedy and popcorn in the community room.", mode: "in-person", location: "Community room", meetingUrl: "",
      rsvps: [["Val M", "yes"], ["Mary B", "maybe"], ["Debbie S", "yes"], ["Sue G", "yes"], ["Yuki S", "yes"]] },
    { key: "garden", state: "proposed", title: "Garden tour", organizer: "Leeanne K", inDays: 15, at: "10:00", durationMinutes: 150,
      description: "A tour of three local gardens. Tell us if you can come.", mode: "in-person", location: "Meet at the library steps", meetingUrl: "",
      rsvps: [["Amber A", "yes"], ["Tina H", "maybe"]] },
  ],
  attendanceHidden: ["Debbie S"],
  ballots: [],
  chat: {
    messages: [
      { author: "Val M", hoursAgo: 190, body: "Thank you for a fun brunch! Same time next month?", reactions: { like: ["Mary B", "Debbie S"] } },
      { author: "Debbie S", hoursAgo: 188, body: "Absolutely." },
      { author: "Dylan H", hoursAgo: 140, body: "I found a recipe for the muffins. Posting it tonight." },
      { author: "Val M", hoursAgo: 100, body: "Group tip: reply to a plan in Meetups so we can book the right table.", pinned: true },
      { author: "Gloria C", hoursAgo: 72, meetup: "movie", body: "Movie night is set. Please RSVP.", reactions: { like: ["Val M", "Sue G"] } },
      { author: "Yuki S", hoursAgo: 48, body: "Can I bring a friend?" },
      { author: "Gloria C", hoursAgo: 46, body: "Of course." },
      { author: "Tina H", hoursAgo: 20, body: "I will bring the popcorn." },
      { author: "Amber A", hoursAgo: 5, body: "Love that.", reactions: { love: ["Tina H"] } },
    ],
    readBehind: { "Val M": 3, "Mary B": 4, "Debbie S": 2 },
  },
  announcements: {
    messages: [{ author: "Val M", hoursAgo: 80, body: "Movie night is on the calendar. Please RSVP so we can plan the snacks.", reactions: { like: ["Mary B", "Gloria C"] } }],
    readBehind: { "Mary B": 1, "Debbie S": 1, "Tina H": 1 },
  },
  dates: dates(social2Members, { "Tina H": ["Val M", "Mary B"] }),
};

const social3: CommunityContent = {
  threads: [
    { key: "place", author: "Lisa M", daysAgo: 12, title: "Where should we meet?",
      body: "Our group is small, so we can meet nearly anywhere. Cafe, living room, or the park?",
      replies: [["Mary B", 3, "The cafe, so no one has to clean."], ["Tina H", 8, "Seconded."]] },
  ],
  meetups: [
    { key: "past", state: "confirmed", title: "Tea and chat", organizer: "Lisa M", inDays: -6, at: "15:00", durationMinutes: 90,
      description: "Tea and cake, no agenda.", mode: "in-person", location: "Lisa's living room", meetingUrl: "",
      rsvps: [["Mary B", "yes"], ["Tina H", "yes"], ["Gloria C", "yes"], ["Dylan H", "maybe"]] },
    { key: "craft", state: "confirmed", title: "Craft afternoon", organizer: "Lisa M", inDays: 7, at: "14:00", durationMinutes: 150,
      description: "Bring a project, or borrow some yarn.", mode: "in-person", location: "Lisa's living room", meetingUrl: "",
      rsvps: [["Tina H", "yes"], ["Gloria C", "yes"], ["Dylan H", "no"]] },
  ],
  attendanceHidden: ["Gloria C"],
  ballots: [],
  chat: {
    messages: [
      { author: "Lisa M", hoursAgo: 120, body: "Thank you for coming to tea. Same group next week?", reactions: { like: ["Tina H", "Gloria C"] } },
      { author: "Gloria C", hoursAgo: 90, body: "Count me in." },
      { author: "Dylan H", hoursAgo: 40, body: "I will bring a cake." },
      { author: "Tina H", hoursAgo: 8, body: "Looking forward to it." },
    ],
    readBehind: { "Lisa M": 2, "Mary B": 3 },
  },
  announcements: {
    messages: [{ author: "Lisa M", hoursAgo: 60, body: "Craft afternoon is on the calendar. Please RSVP so I know how much tea to make." }],
    readBehind: { "Mary B": 1, "Gloria C": 1 },
  },
  dates: dates(social3Members, { "Gloria C": ["Lisa M"] }),
};

const communityExamples: DemoCommunity[] = [
  { community: { slug: "rummikub", name: "Rummikub", purpose: "Friendly tables of rummikub and tea.", guidelines: "Be kind, play fair, and help newcomers learn.", theme: "clay" },
    members: rummikubMembers, hideMemberSince: ["John C", "Carol S"], mainDates: [birthday, firstGame], content: rummikub, celebration: { field: "First Game", member: "Dylan H" } },
  { community: { slug: "mahjong-1", name: "Mahjong 1", purpose: "Thursday mahjong with rotating tables.", guidelines: "Respect each table and let every player finish a turn.", theme: "ink" },
    members: mahjong1Members, hideMemberSince: ["Dylan H"], mainDates: [birthday], content: mahjong1 },
  { community: { slug: "mahjong-2", name: "Mahjong 2", purpose: "A smaller mahjong group that meets on weekends.", guidelines: "Arrive on time and bring a dessert when you can.", theme: "tide" },
    members: mahjong2Members, mainDates: [birthday], content: mahjong2 },
  { community: { slug: "samba-1", name: "Samba 1", purpose: "Rehearsals and parades for our first samba band.", guidelines: "Show up on time, look after each other, and keep the rhythm fun.", theme: "berry" },
    members: samba1Members, suspended: "Cheryl A", availableToCall: [demoAlwaysFree, "Kyle G", "Debbie S", "Traci G"], mainDates: [birthday],
    nestedDate: { section: "Samba journey", icon: "star", subsection: "Milestones", field: { name: "First Parade", format: "full-date", sharing: "selected-or-community" } },
    content: samba1 },
  { community: { slug: "samba-2", name: "Samba 2", purpose: "Our second samba band, rehearsing on Tuesday evenings.", guidelines: "Be on time, share instruments, and cheer each other on.", theme: "ochre" },
    members: samba2Members, mainDates: [birthday], content: samba2 },
  { community: { slug: "poker-night", name: "Poker Night", purpose: "A friendly game with a rotating host.", guidelines: "Keep stakes small and the mood light.", theme: "slate" },
    members: pokerMembers, mainDates: [birthday], content: poker },
  { community: { slug: "social-group-1", name: "Social Group 1", purpose: "Coffee, dinners, and day trips for neighbors.", guidelines: "Everyone is welcome and every plan is optional.", theme: "grove" },
    members: social1Members, mainDates: [birthday], content: social1,
    about: {
      choices: [{
      name: "Volunteer interests", helpText: "Tick anything you’re happy to help with.", selection: "multiple",
      options: ["Can host", "Can drive", "Can set up", "Can bring food"],
      picks: {
        "Val M": { options: ["Can host", "Can set up"], shared: true },
        "Lisa M": { options: ["Can drive"], shared: true },
        "Dylan H": { options: ["Can set up"], shared: false },
      },
    }, {
      name: "Preferred contact", helpText: "How should neighbors reach you?", selection: "single", options: ["Chat", "Phone", "Email"],
      picks: { "Val M": { options: ["Chat"], shared: true }, "Lisa M": { options: ["Email"], shared: true }, "Dylan H": { options: ["Phone"], shared: false } },
    }],
      texts: [
        { name: "Town or Region", helpText: "A few words.", format: "short", values: {
          "Val M": { value: "Exampleville", shared: true }, "Lisa M": { value: "Sample Springs", shared: true },
          "Dylan H": { value: "Testburg", shared: false },
        } },
        { name: "About Me", helpText: "Share as much or as little as you like.", format: "multiline", values: {
          "Val M": { value: "I like tea and long walks.\nCome say hello at the next coffee morning.", shared: true },
          "Lisa M": { value: "New here and happy to meet everyone.", shared: true },
        } },
      ],
      links: [
        { name: "Website", helpText: "A page you would like to share.", values: {
          "Val M": { value: "https://example.com/val", shared: true }, "Lisa M": { value: "https://www.example.org/", shared: true },
        } },
      ],

    } },
  { community: { slug: "social-group-2", name: "Social Group 2", purpose: "Brunches and movie nights.", guidelines: "Be welcoming and reply to plans so we can book.", theme: "plum" },
    members: social2Members, mainDates: [birthday], content: social2 },
  { community: { slug: "social-group-3", name: "Social Group 3", purpose: "A small group for tea and crafts.", guidelines: "Keep it cozy and kind.", theme: "olive" },
    members: social3Members, mainDates: [birthday], content: social3 },
];

/** Familiar optional fields for every fresh demo, with values scoped to each community. */
export const communities: DemoCommunity[] = communityExamples.map((example) => {
  const [first, second, third] = example.members;
  if (!first || !second || !third) throw new Error("Demo community needs three members");
  const existing = example.about;
  const text = (name: string, fallback: TextExample): TextExample => existing?.texts.find((field) => field.name === name) ?? fallback;
  return { ...example, about: {
    texts: [
      text("About Me", { name: "About Me", helpText: "Share as much or as little as you like.", format: "multiline", values: { [first]: { value: "I enjoy meeting neighbors and trying new things.", shared: true }, [third]: { value: "I prefer a quiet introduction.", shared: false } } }),
      text("Interests", { name: "Interests", helpText: "What do you enjoy?", format: "short", values: { [first]: { value: "Walking and music", shared: true }, [second]: { value: "Cooking", shared: false } } }),
      text("Town or Region", { name: "Town or Region", helpText: "A few words.", format: "short", values: { [first]: { value: "Exampleville", shared: true }, [second]: { value: "Sample Springs", shared: false } } }),
    ],
    links: existing?.links ?? [{ name: "Website", helpText: "A page you would like to share.", values: { [first]: { value: "https://example.com/hello", shared: true }, [second]: { value: "https://example.org/private", shared: false } } }],
    choices: existing?.choices ?? [],
  } };
});
