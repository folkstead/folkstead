CREATE TABLE `virtue_crew_import_meetup_series` (
	`community_id` text NOT NULL,
	`source_id` integer NOT NULL,
	`series_id` text NOT NULL,
	PRIMARY KEY(`community_id`, `source_id`),
	FOREIGN KEY (`community_id`,`series_id`) REFERENCES `meetup_series`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "virtue_crew_import_meetup_series_source" CHECK("virtue_crew_import_meetup_series"."source_id" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `virtue_crew_import_meetup_series_series_id_unique` ON `virtue_crew_import_meetup_series` (`series_id`);--> statement-breakpoint
ALTER TABLE `meetup_series` ADD `first_date` text;--> statement-breakpoint
ALTER TABLE `virtue_crew_import_meetup` ADD `series_adjusted` integer;