import { Inject, Injectable, Module } from "@nestjs/common";
import type { DynamicModule, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { AUTOMATIC_POSTS, quietAutomaticPosts } from "./automatic-posts.js";
import type { AutomaticPosts } from "./automatic-posts.js";
import { CommunityWakeups, CommunityWakeupsModule } from "./community-wakeups.js";
import { DATABASE } from "./database.js";
import type { Database } from "./database.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

const retryDelayMs = 5_000;
const maxTimerMs = 2 ** 31 - 1;

/** A kind of automatic post that comes due later, such as an attendance notice or a celebration. Each kind keeps its own record so one period posts once. */
export interface ScheduledPostSource {
  readonly name: string;
  /** The earliest time something is waiting to post, or undefined when nothing is. */
  nextDueAt(db: Pick<Database, "select">): Date | undefined;
  /**
   * Posts what is due at `now`, inside an immediate transaction. Re-read the community's switches
   * here, at the moment of posting (decision 19). Settle what came due even when nothing posts. Returns the communities it
   * posted to, so their feeds and open Home pages wake.
   */
  publishDue(tx: Transaction, now: Date): Iterable<string>;
}

/**
 * Owns the one timer behind every scheduled post. Sources register themselves; this publishes everything overdue when the
 * API starts, so a restart loses nothing, waits for the earliest due time across sources, and retries after a failure.
 */
@Injectable()
export class ScheduledPosts implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly sources: ScheduledPostSource[] = [];
  private timer: NodeJS.Timeout | undefined;
  private closed = false;

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(AUTOMATIC_POSTS) private readonly posts: AutomaticPosts,
    @Inject(CommunityWakeups) private readonly wakeups: CommunityWakeups,
  ) {}

  register(source: ScheduledPostSource) {
    this.sources.push(source);
  }

  onApplicationBootstrap() {
    this.closed = false;
    this.run();
  }

  onModuleDestroy() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  /**
   * Publishes what each source has due at `now` (each in its own immediate transaction, so one failing source never
   * blocks another), wakes the feeds that gained a post and Home, and re-arms the timer. Returns how many communities it posted to.
   */
  publishDue(now = new Date()) {
    const posted = new Set<string>();
    const failures: unknown[] = [];
    for (const source of this.sources) {
      try {
        const communities = [...this.db.transaction((tx) => [...source.publishDue(tx, now)], { behavior: "immediate" })];
        for (const communityId of communities) {
          posted.add(communityId);
          this.posts.wake(communityId);
          this.wakeups.notify(communityId, "home");
        }
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) throw new AggregateError(failures, "A scheduled post source failed.");
    this.arm();
    return posted.size;
  }

  /**
   * Waits for the earliest due time. One unref'd timer at most, so it never keeps the process alive. It never throws:
   * callers run it after a commit, and a scheduling failure must not turn a saved change into an error. It logs and retries.
   */
  arm() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (this.closed) return;
    try {
      let next: Date | undefined;
      for (const source of this.sources) {
        const due = source.nextDueAt(this.db);
        if (due && (!next || due < next)) next = due;
      }
      if (next) this.schedule(next.getTime() - Date.now());
    } catch {
      console.error("A Folkstead scheduled post could not be scheduled.");
      this.schedule(retryDelayMs);
    }
  }

  private schedule(delay: number) {
    this.timer = setTimeout(() => { this.run(); }, Math.min(Math.max(delay, 0), maxTimerMs));
    this.timer.unref();
  }

  private run() {
    this.timer = undefined;
    try {
      this.publishDue();
    } catch {
      console.error("A Folkstead scheduled post could not be published.");
      if (!this.closed) this.schedule(retryDelayMs);
    }
  }
}

@Module({})
export class ScheduledPostsModule {
  /**
   * The one `ScheduledPosts` for the app: register it once and pass the same module to every feature with a source. `posts`
   * provides `AUTOMATIC_POSTS` and is exported with it, so a source's module gets both from this import; by default nothing posts.
   */
  static register(db: Database, posts: DynamicModule = quietAutomaticPosts()): DynamicModule {
    return {
      module: ScheduledPostsModule,
      imports: [posts, CommunityWakeupsModule],
      providers: [{ provide: DATABASE, useValue: db }, ScheduledPosts],
      exports: [ScheduledPosts, posts],
    };
  }
}
