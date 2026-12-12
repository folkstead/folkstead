CREATE TABLE `chat_message_report` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`feed` text NOT NULL,
	`message_id` text NOT NULL,
	`message_version` integer NOT NULL,
	`reporter_id` text NOT NULL,
	`reported_id` text NOT NULL,
	`audience` text NOT NULL,
	`operation_key` text NOT NULL,
	`fingerprint` text NOT NULL,
	`evidence_text` text,
	`attachment_kind` text,
	`attachment_title` text,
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
	FOREIGN KEY (`resolved_by_staff_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`feed`,`message_id`) REFERENCES `chat_message`(`community_id`,`feed`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`reporter_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`reported_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`resolver_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chat_message_report_operation` ON `chat_message_report` (`community_id`,`reporter_id`,`operation_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `chat_message_report_open` ON `chat_message_report` (`community_id`,`feed`,`message_id`,`reporter_id`) WHERE "chat_message_report"."status" = 'open';--> statement-breakpoint
CREATE INDEX `chat_message_report_review` ON `chat_message_report` (`community_id`,`submitted_at`,`id`);--> statement-breakpoint
CREATE INDEX `chat_message_report_reporter` ON `chat_message_report` (`community_id`,`reporter_id`,`submitted_at`);--> statement-breakpoint
CREATE INDEX `chat_message_report_expiry` ON `chat_message_report` (`expires_at`);--> statement-breakpoint
CREATE TABLE `staff_access_log` (
	`id` text PRIMARY KEY NOT NULL,
	`staff_account_id` text NOT NULL,
	`report_id` text,
	`action` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`staff_account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`report_id`) REFERENCES `chat_message_report`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `staff_access_log_staff` ON `staff_access_log` (`staff_account_id`,`created_at`);