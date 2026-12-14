CREATE TABLE `virtue_crew_import_meetup` (
	`community_id` text NOT NULL,
	`source_id` integer NOT NULL,
	`meetup_id` text NOT NULL,
	PRIMARY KEY(`community_id`, `source_id`),
	FOREIGN KEY (`community_id`,`meetup_id`) REFERENCES `meetup`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "virtue_crew_import_meetup_source" CHECK("virtue_crew_import_meetup"."source_id" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `virtue_crew_import_meetup_meetup_id_unique` ON `virtue_crew_import_meetup` (`meetup_id`);