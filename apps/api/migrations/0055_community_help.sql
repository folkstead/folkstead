CREATE TABLE `community_help` (
	`community_id` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`questions` text NOT NULL,
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "community_help_revision_positive" CHECK("community_help"."revision" > 0)
);
