CREATE TABLE `meetup_ballot` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`organizer_id` text NOT NULL,
	`create_operation_key` text NOT NULL,
	`create_fingerprint` text NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`planning_zone` text NOT NULL,
	`duration_minutes` integer NOT NULL,
	`mode` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`meetup_id` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`community_id`,`organizer_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`meetup_id`) REFERENCES `meetup`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "meetup_ballot_conversion" CHECK(("meetup_ballot"."status" = 'converted') = ("meetup_ballot"."meetup_id" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `meetup_ballot_create_operation` ON `meetup_ballot` (`community_id`,`organizer_id`,`create_operation_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `meetup_ballot_meetup` ON `meetup_ballot` (`community_id`,`meetup_id`);--> statement-breakpoint
CREATE INDEX `meetup_ballot_open` ON `meetup_ballot` (`community_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `meetup_ballot_community_id` ON `meetup_ballot` (`community_id`,`id`);--> statement-breakpoint
CREATE TABLE `meetup_ballot_mutation` (
	`community_id` text NOT NULL,
	`ballot_id` text NOT NULL,
	`member_id` text NOT NULL,
	`operation_key` text NOT NULL,
	`fingerprint` text NOT NULL,
	PRIMARY KEY(`community_id`, `ballot_id`, `member_id`, `operation_key`),
	FOREIGN KEY (`community_id`,`ballot_id`) REFERENCES `meetup_ballot`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `meetup_ballot_option` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`ballot_id` text NOT NULL,
	`start_at` integer NOT NULL,
	FOREIGN KEY (`community_id`,`ballot_id`) REFERENCES `meetup_ballot`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `meetup_ballot_option_scope` ON `meetup_ballot_option` (`community_id`,`ballot_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `meetup_ballot_option_start` ON `meetup_ballot_option` (`community_id`,`ballot_id`,`start_at`);--> statement-breakpoint
CREATE TABLE `meetup_ballot_response` (
	`community_id` text NOT NULL,
	`ballot_id` text NOT NULL,
	`member_id` text NOT NULL,
	`version` integer NOT NULL,
	PRIMARY KEY(`community_id`, `ballot_id`, `member_id`),
	FOREIGN KEY (`community_id`,`ballot_id`) REFERENCES `meetup_ballot`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `meetup_ballot_selection` (
	`community_id` text NOT NULL,
	`ballot_id` text NOT NULL,
	`member_id` text NOT NULL,
	`option_id` text NOT NULL,
	PRIMARY KEY(`community_id`, `ballot_id`, `member_id`, `option_id`),
	FOREIGN KEY (`community_id`,`ballot_id`,`member_id`) REFERENCES `meetup_ballot_response`(`community_id`,`ballot_id`,`member_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`ballot_id`,`option_id`) REFERENCES `meetup_ballot_option`(`community_id`,`ballot_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `meetup_ballot_selection_option` ON `meetup_ballot_selection` (`community_id`,`ballot_id`,`option_id`);