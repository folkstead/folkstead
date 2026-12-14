CREATE TABLE `virtue_crew_import_identity` (
	`community_id` text NOT NULL,
	`source_kind` text NOT NULL,
	`source_id` integer NOT NULL,
	`membership_id` text NOT NULL,
	`email_key` text,
	`google_subject` text,
	PRIMARY KEY(`community_id`, `source_kind`, `source_id`),
	FOREIGN KEY (`community_id`,`membership_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "virtue_crew_import_member_source" CHECK("virtue_crew_import_identity"."source_kind" = 'member' and "virtue_crew_import_identity"."source_id" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `virtue_crew_import_identity_membership_id_unique` ON `virtue_crew_import_identity` (`membership_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `virtue_crew_import_identity_email_key_unique` ON `virtue_crew_import_identity` (`email_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `virtue_crew_import_identity_google_subject_unique` ON `virtue_crew_import_identity` (`google_subject`);