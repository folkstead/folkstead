CREATE TABLE `chat_change` (
	`community_id` text NOT NULL,
	`feed` text NOT NULL,
	`cursor` integer NOT NULL,
	`kind` text NOT NULL,
	`message_id` text NOT NULL,
	`message_version` integer NOT NULL,
	PRIMARY KEY(`community_id`, `feed`, `cursor`),
	FOREIGN KEY (`community_id`,`feed`) REFERENCES `chat_feed_head`(`community_id`,`feed`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`feed`,`message_id`) REFERENCES `chat_message`(`community_id`,`feed`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `chat_change_message` ON `chat_change` (`community_id`,`feed`,`message_id`);--> statement-breakpoint
CREATE TABLE `chat_feed_head` (
	`community_id` text NOT NULL,
	`feed` text NOT NULL,
	`message_head` integer DEFAULT 0 NOT NULL,
	`change_head` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`community_id`, `feed`),
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `chat_message` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`feed` text NOT NULL,
	`author_id` text NOT NULL,
	`create_operation_key` text NOT NULL,
	`create_fingerprint` text NOT NULL,
	`sequence` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`body` text,
	`quote_message_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`removed_at` integer,
	FOREIGN KEY (`community_id`,`author_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`feed`,`quote_message_id`) REFERENCES `chat_message`(`community_id`,`feed`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chat_message_create_operation` ON `chat_message` (`community_id`,`feed`,`author_id`,`create_operation_key`);--> statement-breakpoint
CREATE INDEX `chat_message_timeline` ON `chat_message` (`community_id`,`feed`,`sequence`);--> statement-breakpoint
CREATE INDEX `chat_message_quote` ON `chat_message` (`community_id`,`feed`,`quote_message_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `chat_message_community_feed_id` ON `chat_message` (`community_id`,`feed`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `chat_message_sequence` ON `chat_message` (`community_id`,`feed`,`sequence`);--> statement-breakpoint
CREATE TABLE `chat_moderation_action` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`feed` text NOT NULL,
	`message_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`target_id` text NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`community_id`,`actor_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`target_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`feed`,`message_id`) REFERENCES `chat_message`(`community_id`,`feed`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `chat_moderation_message` ON `chat_moderation_action` (`community_id`,`feed`,`message_id`);--> statement-breakpoint
CREATE TABLE `chat_mutation` (
	`community_id` text NOT NULL,
	`feed` text NOT NULL,
	`member_id` text NOT NULL,
	`message_id` text NOT NULL,
	`operation_key` text NOT NULL,
	`kind` text NOT NULL,
	`fingerprint` text NOT NULL,
	PRIMARY KEY(`community_id`, `feed`, `member_id`, `operation_key`),
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`feed`,`message_id`) REFERENCES `chat_message`(`community_id`,`feed`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `chat_read_position` (
	`community_id` text NOT NULL,
	`feed` text NOT NULL,
	`member_id` text NOT NULL,
	`sequence` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`community_id`, `feed`, `member_id`),
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `chat_feed_head` (`community_id`, `feed`, `message_head`, `change_head`)
SELECT `id`, 'community', 0, 0 FROM `community`;
--> statement-breakpoint
INSERT INTO `chat_feed_head` (`community_id`, `feed`, `message_head`, `change_head`)
SELECT `id`, 'announcements', 0, 0 FROM `community`;
--> statement-breakpoint
INSERT INTO `chat_read_position` (`community_id`, `feed`, `member_id`, `sequence`, `updated_at`)
SELECT `community_id`, 'community', `id`, 0, `created_at` FROM `membership`;
--> statement-breakpoint
INSERT INTO `chat_read_position` (`community_id`, `feed`, `member_id`, `sequence`, `updated_at`)
SELECT `community_id`, 'announcements', `id`, 0, `created_at` FROM `membership`;
