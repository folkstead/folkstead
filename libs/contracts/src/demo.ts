import { z } from "zod";

/** The sandbox people who can be entered from the demo page, in the order the page lists them. */
export const demoPersonas = [
  { key: "dylan-h", name: "Dylan H", summary: "Belongs to all nine communities and owns none." },
  { key: "mary-b", name: "Mary B", summary: "Owns Rummycube and Samba 2, and belongs to every community." },
  { key: "kyle-g", name: "Kyle G", summary: "Owns Mahjong 1 and Samba 1." },
  { key: "jan-g", name: "Jan G", summary: "Owns Mahjong 2." },
  { key: "john-c", name: "John C", summary: "Owns Poker Night." },
  { key: "debbie-n", name: "Debbie N", summary: "Owns Social Group 1." },
  { key: "val-m", name: "Val M", summary: "Owns Social Group 2." },
  { key: "lisa-m", name: "Lisa M", summary: "Owns Social Group 3." },
] as const;

export const demoPersonaKeys = demoPersonas.map(({ key }) => key);
export const demoPersonaSchema = z.enum(["dylan-h", "mary-b", "kyle-g", "jan-g", "john-c", "debbie-n", "val-m", "lisa-m"]);
export type DemoPersona = z.infer<typeof demoPersonaSchema>;
