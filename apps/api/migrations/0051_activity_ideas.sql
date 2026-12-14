CREATE TABLE `activity_idea` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`author_id` text NOT NULL,
	`organizer_id` text,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`closed_at` integer,
	`meetup_id` text,
	`create_operation_key` text NOT NULL,
	`create_fingerprint` text NOT NULL,
	FOREIGN KEY (`community_id`,`author_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`organizer_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`meetup_id`) REFERENCES `meetup`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `activity_idea_create_operation` ON `activity_idea` (`community_id`,`author_id`,`create_operation_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `activity_idea_meetup` ON `activity_idea` (`community_id`,`meetup_id`);--> statement-breakpoint
CREATE INDEX `activity_idea_expiry` ON `activity_idea` (`community_id`,`closed_at`,`expires_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `activity_idea_community_id` ON `activity_idea` (`community_id`,`id`);--> statement-breakpoint
CREATE TABLE `activity_idea_interest` (
	`community_id` text NOT NULL,
	`idea_id` text NOT NULL,
	`member_id` text NOT NULL,
	PRIMARY KEY(`community_id`, `idea_id`, `member_id`),
	FOREIGN KEY (`community_id`,`idea_id`) REFERENCES `activity_idea`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `activity_idea_interest_member` ON `activity_idea_interest` (`community_id`,`member_id`);