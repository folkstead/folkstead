CREATE TABLE `chat_message_meetup` (
	`community_id` text NOT NULL,
	`feed` text NOT NULL,
	`message_id` text NOT NULL,
	`meetup_id` text NOT NULL,
	PRIMARY KEY(`community_id`, `feed`, `message_id`),
	FOREIGN KEY (`community_id`,`feed`,`message_id`) REFERENCES `chat_message`(`community_id`,`feed`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`meetup_id`) REFERENCES `meetup`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chat_message_meetup_feed" CHECK("chat_message_meetup"."feed" = 'community')
);
--> statement-breakpoint
CREATE INDEX `chat_message_meetup_reference` ON `chat_message_meetup` (`community_id`,`meetup_id`);--> statement-breakpoint
CREATE TABLE `chat_reaction` (
	`community_id` text NOT NULL,
	`feed` text NOT NULL,
	`message_id` text NOT NULL,
	`member_id` text NOT NULL,
	`emoji` text NOT NULL,
	PRIMARY KEY(`community_id`, `feed`, `message_id`, `emoji`, `member_id`),
	FOREIGN KEY (`community_id`,`feed`,`message_id`) REFERENCES `chat_message`(`community_id`,`feed`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chat_reaction_emoji" CHECK("chat_reaction"."emoji" in ('like', 'love', 'celebrate'))
);
--> statement-breakpoint
ALTER TABLE `chat_message` ADD `reaction_revision` integer DEFAULT 0 NOT NULL;