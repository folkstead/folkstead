CREATE TABLE `__new_meetup_series_rule` (
	`community_id` text NOT NULL,
	`series_id` text NOT NULL,
	`from_ordinal` integer NOT NULL,
	`local_start` text NOT NULL,
	`frequency` text NOT NULL,
	`monthly_weekday` integer,
	`monthly_position` integer,
	`duration_minutes` integer NOT NULL,
	`end_date` text,
	`template` text,
	PRIMARY KEY(`community_id`, `series_id`, `from_ordinal`),
	FOREIGN KEY (`community_id`,`series_id`) REFERENCES `meetup_series`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "meetup_series_rule_ordinal" CHECK("__new_meetup_series_rule"."from_ordinal" >= 0 and "__new_meetup_series_rule"."from_ordinal" = cast("__new_meetup_series_rule"."from_ordinal" as integer)),
	CONSTRAINT "meetup_series_rule_frequency" CHECK(
    ("__new_meetup_series_rule"."frequency" in ('daily', 'weekly') and "__new_meetup_series_rule"."monthly_weekday" is null and "__new_meetup_series_rule"."monthly_position" is null)
    or ("__new_meetup_series_rule"."frequency" = 'monthly'
      and "__new_meetup_series_rule"."monthly_weekday" is not null and "__new_meetup_series_rule"."monthly_weekday" in (0, 1, 2, 3, 4, 5, 6)
      and "__new_meetup_series_rule"."monthly_position" is not null and "__new_meetup_series_rule"."monthly_position" in (1, 2, 3, 4, -1))),
	CONSTRAINT "meetup_series_rule_duration" CHECK("__new_meetup_series_rule"."duration_minutes" between 1 and 1440 and "__new_meetup_series_rule"."duration_minutes" = cast("__new_meetup_series_rule"."duration_minutes" as integer))
);
--> statement-breakpoint
INSERT INTO `__new_meetup_series_rule`("community_id", "series_id", "from_ordinal", "local_start", "frequency", "duration_minutes", "end_date", "template") SELECT "community_id", "series_id", "from_ordinal", "local_start", "frequency", "duration_minutes", "end_date", "template" FROM `meetup_series_rule`;--> statement-breakpoint
DROP TABLE `meetup_series_rule`;--> statement-breakpoint
ALTER TABLE `__new_meetup_series_rule` RENAME TO `meetup_series_rule`;
