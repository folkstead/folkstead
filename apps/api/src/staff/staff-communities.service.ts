import { randomUUID } from "node:crypto";
import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq } from "drizzle-orm";
import { featureIds, featureLock, featureRecords, parseFeatureAvailability } from "#contracts/features";
import type { FeatureAvailabilities, FeatureAvailability, FeatureId } from "#contracts/features";
import type { StaffCommunityDetail, StaffCommunityList, UpdateStaffCommunityAccess } from "#contracts/staff-communities";
import type { AppConfig } from "../config.js";
import type { Database } from "#platform/api";
import { APP_CONFIG, DATABASE, ScheduledPosts, storedFeatureAvailability } from "#platform/api";
import { community, user } from "#platform/api/schema";
import { staffCommunityChange } from "../db/schema.js";
import { requireStaff } from "./staff-account.js";

type Row = typeof community.$inferSelect;
const recentChanges = 50;

function conflict() {
  return new ConflictException({ code: "COMMUNITY_SETTINGS_CONFLICT" });
}

// "follow" is the absence of a key, so equal states always serialize the same way.
function normalize(availability: Partial<Record<FeatureId, FeatureAvailability>>): FeatureAvailabilities {
  return parseFeatureAvailability(availability);
}

function text(availability: FeatureAvailabilities) {
  return JSON.stringify(Object.fromEntries(featureIds.flatMap((id) => { const value = availability[id]; return value ? [[id, value]] : []; })));
}

// Platform staff set each community's plan and feature availability. They see nothing else about a community.
@Injectable()
export class StaffCommunitiesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(ScheduledPosts) private readonly scheduled: ScheduledPosts,
  ) {}

  list(accountId: string): StaffCommunityList {
    requireStaff(this.db, this.config, accountId);
    const rows = this.db.select().from(community).orderBy(asc(community.name), asc(community.id)).all();
    return {
      communities: rows.map((row) => ({
        id: row.id, name: row.name, slug: row.slug, plan: row.plan, overrides: Object.keys(storedFeatureAvailability(row)).length,
      })),
    };
  }

  detail(accountId: string, id: string): StaffCommunityDetail {
    return this.db.transaction((tx) => {
      requireStaff(tx, this.config, accountId);
      return this.project(tx, this.find(tx, id));
    });
  }

  // A saved change re-arms the scheduled-post timer, so what it makes available takes effect without waiting.
  update(accountId: string, id: string, input: UpdateStaffCommunityAccess): StaffCommunityDetail {
    const detail = this.save(accountId, id, input);
    this.scheduled.arm();
    return detail;
  }

  private save(accountId: string, id: string, { expected, ...next }: UpdateStaffCommunityAccess): StaffCommunityDetail {
    return this.db.transaction((tx) => {
      requireStaff(tx, this.config, accountId);
      const current = this.find(tx, id);
      const stored = storedFeatureAvailability(current);
      const target = normalize(next.availability);
      if (current.plan === next.plan && text(stored) === text(target)) return this.project(tx, current);
      if (current.plan !== expected.plan || text(stored) !== text(normalize(expected.availability))) throw conflict();
      // Conditional on the text just read, so a competing write is caught without relying on one writer at a time.
      const updated = tx.update(community).set({ plan: next.plan, featureAvailability: text(target) })
        .where(and(eq(community.id, id), eq(community.plan, current.plan), eq(community.featureAvailability, current.featureAvailability)))
        .returning().get();
      if (!updated) throw conflict();
      const now = new Date();
      const record = (kind: "plan" | "availability", featureId: string | null, from: string, to: string) =>
        tx.insert(staffCommunityChange).values({ id: randomUUID(), staffAccountId: accountId, communityId: id, kind, featureId, from, to, createdAt: now }).run();
      if (current.plan !== next.plan) record("plan", null, current.plan, next.plan);
      for (const feature of featureIds) {
        const from = stored[feature] ?? "follow";
        const to = target[feature] ?? "follow";
        if (from !== to) record("availability", feature, from, to);
      }
      return this.project(tx, updated);
    }, { behavior: "immediate" });
  }

  private find(tx: Pick<Database, "select">, id: string): Row {
    const found = tx.select().from(community).where(eq(community.id, id)).get();
    if (!found) throw new NotFoundException({ code: "NOT_FOUND" });
    return found;
  }

  private project(tx: Pick<Database, "select">, row: Row): StaffCommunityDetail {
    const availability = storedFeatureAvailability(row);
    const access = { plan: row.plan, availability };
    const changes = tx.select({ change: staffCommunityChange, by: user.name }).from(staffCommunityChange)
      .leftJoin(user, eq(user.id, staffCommunityChange.staffAccountId))
      .where(eq(staffCommunityChange.communityId, row.id))
      .orderBy(desc(staffCommunityChange.createdAt), desc(staffCommunityChange.id)).limit(recentChanges).all();
    return {
      id: row.id, name: row.name, slug: row.slug, plan: row.plan,
      features: featureRecords.map(({ id }) => {
        const locked = featureLock(id, access);
        return { id, availability: availability[id] ?? "follow", ...(locked ? { locked } : {}) };
      }),
      changes: changes.map(({ change, by }) => ({
        id: change.id, at: change.createdAt.toISOString(), by: by ?? "Deleted member", kind: change.kind, featureId: change.featureId, from: change.from, to: change.to,
      })),
    };
  }
}
