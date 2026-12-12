CREATE TABLE `direct_block` (
	`community_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`blocker_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`community_id`, `conversation_id`, `blocker_id`),
	FOREIGN KEY (`community_id`,`conversation_id`) REFERENCES `direct_conversation`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`blocker_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `direct_conversation` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`low_member_id` text NOT NULL,
	`high_member_id` text NOT NULL,
	`created_by_id` text NOT NULL,
	`create_operation_key` text NOT NULL,
	`create_fingerprint` text NOT NULL,
	`message_head` integer DEFAULT 0 NOT NULL,
	`change_head` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`last_activity_at` integer NOT NULL,
	FOREIGN KEY (`community_id`,`low_member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`high_member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "direct_conversation_ordered_pair" CHECK("direct_conversation"."low_member_id" < "direct_conversation"."high_member_id"),
	CONSTRAINT "direct_conversation_creator" CHECK("direct_conversation"."created_by_id" in ("direct_conversation"."low_member_id", "direct_conversation"."high_member_id"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `direct_conversation_create_operation` ON `direct_conversation` (`community_id`,`created_by_id`,`create_operation_key`);--> statement-breakpoint
CREATE INDEX `direct_conversation_high_member` ON `direct_conversation` (`community_id`,`high_member_id`);--> statement-breakpoint
CREATE INDEX `direct_conversation_created` ON `direct_conversation` (`community_id`,`created_by_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `direct_conversation_community_id` ON `direct_conversation` (`community_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `direct_conversation_pair` ON `direct_conversation` (`community_id`,`low_member_id`,`high_member_id`);--> statement-breakpoint
CREATE TABLE `direct_message` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`author_id` text NOT NULL,
	`create_operation_key` text NOT NULL,
	`create_fingerprint` text NOT NULL,
	`sequence` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`reaction_revision` integer DEFAULT 0 NOT NULL,
	`body` text,
	`quote_message_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`removed_at` integer,
	FOREIGN KEY (`community_id`,`conversation_id`) REFERENCES `direct_conversation`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`author_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`conversation_id`,`quote_message_id`) REFERENCES `direct_message`(`community_id`,`conversation_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `direct_message_create_operation` ON `direct_message` (`community_id`,`conversation_id`,`author_id`,`create_operation_key`);--> statement-breakpoint
CREATE INDEX `direct_message_quote` ON `direct_message` (`community_id`,`conversation_id`,`quote_message_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `direct_message_conversation_id` ON `direct_message` (`community_id`,`conversation_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `direct_message_sequence` ON `direct_message` (`community_id`,`conversation_id`,`sequence`);--> statement-breakpoint
CREATE TABLE `direct_message_change` (
	`community_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`cursor` integer NOT NULL,
	`kind` text NOT NULL,
	`message_id` text NOT NULL,
	`message_version` integer NOT NULL,
	PRIMARY KEY(`community_id`, `conversation_id`, `cursor`),
	FOREIGN KEY (`community_id`,`conversation_id`) REFERENCES `direct_conversation`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`conversation_id`,`message_id`) REFERENCES `direct_message`(`community_id`,`conversation_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `direct_message_change_message` ON `direct_message_change` (`community_id`,`conversation_id`,`message_id`);--> statement-breakpoint
CREATE TABLE `direct_message_reaction` (
	`community_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`message_id` text NOT NULL,
	`member_id` text NOT NULL,
	`emoji` text NOT NULL,
	PRIMARY KEY(`community_id`, `conversation_id`, `message_id`, `emoji`, `member_id`),
	FOREIGN KEY (`community_id`,`conversation_id`,`message_id`) REFERENCES `direct_message`(`community_id`,`conversation_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "direct_message_reaction_emoji" CHECK("direct_message_reaction"."emoji" in ('like', 'love', 'celebrate'))
);
--> statement-breakpoint
CREATE TABLE `direct_message_report` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`message_id` text NOT NULL,
	`message_version` integer NOT NULL,
	`reporter_id` text NOT NULL,
	`reported_id` text NOT NULL,
	`audience` text NOT NULL,
	`operation_key` text NOT NULL,
	`fingerprint` text NOT NULL,
	`evidence_text` text,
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
	FOREIGN KEY (`community_id`,`conversation_id`,`message_id`) REFERENCES `direct_message`(`community_id`,`conversation_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`reporter_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`reported_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`resolver_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "direct_message_report_outcome" CHECK("direct_message_report"."outcome" is null or "direct_message_report"."outcome" <> 'message-removed')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `direct_message_report_operation` ON `direct_message_report` (`community_id`,`reporter_id`,`operation_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `direct_message_report_open` ON `direct_message_report` (`community_id`,`message_id`,`reporter_id`) WHERE "direct_message_report"."status" = 'open';--> statement-breakpoint
CREATE INDEX `direct_message_report_review` ON `direct_message_report` (`community_id`,`submitted_at`,`id`);--> statement-breakpoint
CREATE INDEX `direct_message_report_reporter` ON `direct_message_report` (`community_id`,`reporter_id`,`submitted_at`);--> statement-breakpoint
CREATE INDEX `direct_message_report_expiry` ON `direct_message_report` (`expires_at`);--> statement-breakpoint
CREATE TABLE `direct_mutation` (
	`community_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`member_id` text NOT NULL,
	`message_id` text NOT NULL,
	`operation_key` text NOT NULL,
	`kind` text NOT NULL,
	`fingerprint` text NOT NULL,
	PRIMARY KEY(`community_id`, `conversation_id`, `member_id`, `operation_key`),
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`conversation_id`,`message_id`) REFERENCES `direct_message`(`community_id`,`conversation_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `direct_mute` (
	`community_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`member_id` text NOT NULL,
	PRIMARY KEY(`community_id`, `conversation_id`, `member_id`),
	FOREIGN KEY (`community_id`,`conversation_id`) REFERENCES `direct_conversation`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `direct_read_position` (
	`community_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`member_id` text NOT NULL,
	`sequence` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`community_id`, `conversation_id`, `member_id`),
	FOREIGN KEY (`community_id`,`conversation_id`) REFERENCES `direct_conversation`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `community` ADD `direct_messages` text DEFAULT 'on' NOT NULL;--> statement-breakpoint
ALTER TABLE `staff_access_log` ADD `direct_report_id` text REFERENCES direct_message_report(id);