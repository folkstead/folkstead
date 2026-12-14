CREATE TABLE `meetup_photo` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`meetup_id` text NOT NULL,
	`uploader_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`removed_at` integer,
	FOREIGN KEY (`community_id`,`meetup_id`) REFERENCES `meetup`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`uploader_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `meetup_photo_gallery` ON `meetup_photo` (`community_id`,`meetup_id`,`created_at`,`id`);--> statement-breakpoint
CREATE TABLE `meetup_photo_report` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`photo_id` text NOT NULL,
	`reporter_id` text NOT NULL,
	`reported_id` text NOT NULL,
	`audience` text NOT NULL,
	`operation_key` text NOT NULL,
	`fingerprint` text NOT NULL,
	`meetup_title` text,
	`evidence_photo_id` text,
	`reason` text,
	`submitted_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`outcome` text,
	`note` text,
	`resolved_at` integer,
	`resolver_id` text,
	`resolved_by_staff_id` text,
	`resolve_operation_key` text,
	`resolve_fingerprint` text,
	FOREIGN KEY (`evidence_photo_id`) REFERENCES `chat_photo`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`resolved_by_staff_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`reporter_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`reported_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`resolver_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `meetup_photo_report_operation` ON `meetup_photo_report` (`community_id`,`reporter_id`,`operation_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `meetup_photo_report_open` ON `meetup_photo_report` (`community_id`,`photo_id`,`reporter_id`) WHERE "meetup_photo_report"."status" = 'open';--> statement-breakpoint
CREATE INDEX `meetup_photo_report_review` ON `meetup_photo_report` (`community_id`,`submitted_at`,`id`);--> statement-breakpoint
CREATE INDEX `meetup_photo_report_reporter` ON `meetup_photo_report` (`community_id`,`reporter_id`,`submitted_at`);--> statement-breakpoint
CREATE INDEX `meetup_photo_report_expiry` ON `meetup_photo_report` (`expires_at`);--> statement-breakpoint
ALTER TABLE `meetup` ADD `photos_open` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `chat_message` ADD `meetup_photo_id` text;--> statement-breakpoint
CREATE INDEX `chat_message_meetup_photo` ON `chat_message` (`community_id`,`meetup_photo_id`) WHERE "chat_message"."meetup_photo_id" is not null;--> statement-breakpoint
ALTER TABLE `staff_access_log` ADD `meetup_photo_report_id` text REFERENCES meetup_photo_report(id);