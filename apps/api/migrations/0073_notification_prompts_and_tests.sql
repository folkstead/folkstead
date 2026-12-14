CREATE TABLE `notification_prompt` (
	`member_id` text PRIMARY KEY NOT NULL,
	`claimed_at` integer NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `membership`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `notification_test` (
	`recipient_id` text PRIMARY KEY NOT NULL,
	`id` text NOT NULL,
	`community_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`actor_version` integer NOT NULL,
	`recipient_version` integer NOT NULL,
	`device_id` text,
	`timing_revision` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`displayed_at` integer,
	FOREIGN KEY (`device_id`) REFERENCES `push_device`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`community_id`,`recipient_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`actor_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_test_id_unique` ON `notification_test` (`id`);--> statement-breakpoint
CREATE INDEX `notification_test_expiry` ON `notification_test` (`expires_at`);