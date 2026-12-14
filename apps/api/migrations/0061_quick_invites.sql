CREATE TABLE `quick_invite` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`organizer_id` text NOT NULL,
	`create_operation_key` text NOT NULL,
	`create_fingerprint` text NOT NULL,
	`title` text NOT NULL,
	`start_at` integer NOT NULL,
	`mode` text NOT NULL,
	`place` text NOT NULL,
	`address` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`cancelled_at` integer,
	FOREIGN KEY (`community_id`,`organizer_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `quick_invite_start` ON `quick_invite` (`community_id`,`start_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `quick_invite_community_id` ON `quick_invite` (`community_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `quick_invite_create_operation` ON `quick_invite` (`community_id`,`organizer_id`,`create_operation_key`);--> statement-breakpoint
CREATE TABLE `quick_invite_interest` (
	`community_id` text NOT NULL,
	`invite_id` text NOT NULL,
	`member_id` text NOT NULL,
	PRIMARY KEY(`community_id`, `invite_id`, `member_id`),
	FOREIGN KEY (`community_id`,`invite_id`) REFERENCES `quick_invite`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `quick_invite_interest_member` ON `quick_invite_interest` (`community_id`,`member_id`);--> statement-breakpoint
CREATE TABLE `quick_invite_mutation` (
	`community_id` text NOT NULL,
	`invite_id` text NOT NULL,
	`member_id` text NOT NULL,
	`operation_key` text NOT NULL,
	`fingerprint` text NOT NULL,
	PRIMARY KEY(`community_id`, `invite_id`, `member_id`, `operation_key`),
	FOREIGN KEY (`community_id`,`invite_id`) REFERENCES `quick_invite`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `quick_invite_push_event` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`invite_id` text NOT NULL,
	`invite_version` integer NOT NULL,
	`device_id` text NOT NULL,
	`recipient_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`kind` text NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `push_device`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`invite_id`) REFERENCES `quick_invite`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`recipient_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`actor_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `quick_invite_push_by_actor` ON `quick_invite_push_event` (`community_id`,`invite_id`,`actor_id`);--> statement-breakpoint
CREATE INDEX `quick_invite_push_expiry` ON `quick_invite_push_event` (`expires_at`);--> statement-breakpoint
ALTER TABLE `chat_message` ADD `quick_invite_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `chat_message_quick_invite` ON `chat_message` (`community_id`,`quick_invite_id`) WHERE "chat_message"."quick_invite_id" is not null;--> statement-breakpoint
ALTER TABLE `push_device` ADD `direct_messages` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `push_device` ADD `quick_invites` integer DEFAULT false NOT NULL;