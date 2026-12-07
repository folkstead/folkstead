CREATE TABLE `meetup` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`organizer_id` text NOT NULL,
	`create_operation_key` text NOT NULL,
	`create_fingerprint` text NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`start_at` integer NOT NULL,
	`planning_zone` text NOT NULL,
	`duration_minutes` integer NOT NULL,
	`mode` text NOT NULL,
	`location` text NOT NULL,
	`meeting_url` text NOT NULL,
	`status` text DEFAULT 'proposed' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`proposal_revision` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`community_id`,`organizer_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `meetup_create_operation` ON `meetup` (`community_id`,`organizer_id`,`create_operation_key`);--> statement-breakpoint
CREATE INDEX `meetup_page` ON `meetup` (`community_id`,`start_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `meetup_community_id` ON `meetup` (`community_id`,`id`);--> statement-breakpoint
CREATE TABLE `meetup_mutation` (
	`community_id` text NOT NULL,
	`meetup_id` text NOT NULL,
	`member_id` text NOT NULL,
	`operation_key` text NOT NULL,
	`fingerprint` text NOT NULL,
	PRIMARY KEY(`community_id`, `meetup_id`, `member_id`, `operation_key`),
	FOREIGN KEY (`community_id`,`meetup_id`) REFERENCES `meetup`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `meetup_rsvp` (
	`community_id` text NOT NULL,
	`meetup_id` text NOT NULL,
	`member_id` text NOT NULL,
	`proposal_revision` integer NOT NULL,
	`answer` text,
	`participation_mode` text,
	`share_attendance` integer NOT NULL,
	`version` integer NOT NULL,
	PRIMARY KEY(`community_id`, `meetup_id`, `proposal_revision`, `member_id`),
	FOREIGN KEY (`community_id`,`meetup_id`) REFERENCES `meetup`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
