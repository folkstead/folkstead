CREATE TABLE `daily_check_in` (
	`community_id` text PRIMARY KEY NOT NULL,
	`enabled_since` integer,
	`title` text NOT NULL,
	`message` text NOT NULL,
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `daily_check_in_occurrence` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`community_id` text NOT NULL,
	`recipient_id` text NOT NULL,
	`device_id` text NOT NULL,
	`local_date` text NOT NULL,
	`slot` integer NOT NULL,
	`due_at` integer NOT NULL,
	`time_zone` text NOT NULL,
	`timing_revision` integer NOT NULL,
	`issued` integer DEFAULT false NOT NULL,
	`displayed` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`recipient_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `daily_check_in_occurrence_slot` ON `daily_check_in_occurrence` (`session_id`,`community_id`,`local_date`,`slot`);--> statement-breakpoint
CREATE INDEX `daily_check_in_occurrence_age` ON `daily_check_in_occurrence` (`due_at`);--> statement-breakpoint
CREATE INDEX `daily_check_in_occurrence_recipient` ON `daily_check_in_occurrence` (`community_id`,`recipient_id`);--> statement-breakpoint
ALTER TABLE `push_device` ADD `check_in_first` text;--> statement-breakpoint
ALTER TABLE `push_device` ADD `check_in_second` text;--> statement-breakpoint
ALTER TABLE `push_device` ADD `check_in_since` integer;