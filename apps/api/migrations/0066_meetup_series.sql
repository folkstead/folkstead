CREATE TABLE `meetup_series` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`organizer_id` text NOT NULL,
	`planning_zone` text NOT NULL,
	`next_ordinal` integer DEFAULT 0 NOT NULL,
	`stop_before_ordinal` integer,
	FOREIGN KEY (`community_id`,`organizer_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "meetup_series_next_ordinal" CHECK("meetup_series"."next_ordinal" >= 0 and "meetup_series"."next_ordinal" = cast("meetup_series"."next_ordinal" as integer)),
	CONSTRAINT "meetup_series_stop_ordinal" CHECK("meetup_series"."stop_before_ordinal" >= 0 and "meetup_series"."stop_before_ordinal" = cast("meetup_series"."stop_before_ordinal" as integer))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `meetup_series_community_id` ON `meetup_series` (`community_id`,`id`);--> statement-breakpoint
CREATE TABLE `meetup_series_cancellation` (
	`community_id` text NOT NULL,
	`series_id` text NOT NULL,
	`ordinal` integer NOT NULL,
	PRIMARY KEY(`community_id`, `series_id`, `ordinal`),
	FOREIGN KEY (`community_id`,`series_id`) REFERENCES `meetup_series`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "meetup_series_cancellation_ordinal" CHECK("meetup_series_cancellation"."ordinal" >= 0 and "meetup_series_cancellation"."ordinal" = cast("meetup_series_cancellation"."ordinal" as integer))
);
--> statement-breakpoint
CREATE TABLE `meetup_series_rule` (
	`community_id` text NOT NULL,
	`series_id` text NOT NULL,
	`from_ordinal` integer NOT NULL,
	`local_start` text NOT NULL,
	`frequency` text NOT NULL,
	`duration_minutes` integer NOT NULL,
	`end_date` text,
	PRIMARY KEY(`community_id`, `series_id`, `from_ordinal`),
	FOREIGN KEY (`community_id`,`series_id`) REFERENCES `meetup_series`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "meetup_series_rule_ordinal" CHECK("meetup_series_rule"."from_ordinal" >= 0 and "meetup_series_rule"."from_ordinal" = cast("meetup_series_rule"."from_ordinal" as integer)),
	CONSTRAINT "meetup_series_rule_frequency" CHECK("meetup_series_rule"."frequency" in ('daily', 'weekly')),
	CONSTRAINT "meetup_series_rule_duration" CHECK("meetup_series_rule"."duration_minutes" between 1 and 1440 and "meetup_series_rule"."duration_minutes" = cast("meetup_series_rule"."duration_minutes" as integer))
);
--> statement-breakpoint
-- Add columns in place so the existing Meetup rows, replies and feedback stay intact.
ALTER TABLE `meetup` ADD COLUMN `series_id` text REFERENCES `meetup_series`(`id`);--> statement-breakpoint
ALTER TABLE `meetup` ADD COLUMN `series_ordinal` integer CONSTRAINT `meetup_series_identity` CHECK(
  (`series_id` IS NULL AND `series_ordinal` IS NULL) OR
  (`series_id` IS NOT NULL AND `series_ordinal` IS NOT NULL AND
    `series_ordinal` >= 0 AND `series_ordinal` = CAST(`series_ordinal` AS integer))
);--> statement-breakpoint
CREATE UNIQUE INDEX `meetup_series_ordinal` ON `meetup` (`community_id`,`series_id`,`series_ordinal`) WHERE "meetup"."series_id" is not null;--> statement-breakpoint
-- SQLite can add a single-column reference in place. The triggers enforce its community scope.
CREATE TRIGGER `meetup_series_insert_scope`
BEFORE INSERT ON `meetup`
WHEN NEW.`series_id` IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM `meetup_series` WHERE `id` = NEW.`series_id` AND `community_id` = NEW.`community_id`
)
BEGIN
  SELECT RAISE(ABORT, 'Meetup series must belong to the same community');
END;
--> statement-breakpoint
CREATE TRIGGER `meetup_series_update_identity`
BEFORE UPDATE OF `community_id`, `series_id`, `series_ordinal` ON `meetup`
BEGIN
  SELECT CASE
    WHEN OLD.`series_id` IS NOT NULL AND (NEW.`community_id` IS NOT OLD.`community_id`
      OR NEW.`series_id` IS NOT OLD.`series_id` OR NEW.`series_ordinal` IS NOT OLD.`series_ordinal`)
      THEN RAISE(ABORT, 'Meetup series identity is immutable')
    WHEN OLD.`series_id` IS NULL AND NEW.`series_id` IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM `meetup_series` WHERE `id` = NEW.`series_id` AND `community_id` = NEW.`community_id`
    ) THEN RAISE(ABORT, 'Meetup series must belong to the same community')
  END;
END;
--> statement-breakpoint
CREATE TRIGGER `meetup_series_update_scope`
BEFORE UPDATE OF `community_id` ON `meetup_series`
WHEN NEW.`community_id` IS NOT OLD.`community_id`
BEGIN
  SELECT RAISE(ABORT, 'Meetup series community is immutable');
END;
