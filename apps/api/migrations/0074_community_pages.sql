CREATE TABLE `community_pages` (
	`community_id` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`pages` text NOT NULL,
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "community_pages_revision_positive" CHECK("community_pages"."revision" > 0)
);
