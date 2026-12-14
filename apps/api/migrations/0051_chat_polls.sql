CREATE TABLE `direct_poll_vote` (
	`community_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`message_id` text NOT NULL,
	`member_id` text NOT NULL,
	`option_index` integer NOT NULL,
	`revision` integer NOT NULL,
	PRIMARY KEY(`community_id`, `conversation_id`, `message_id`, `member_id`),
	FOREIGN KEY (`community_id`,`conversation_id`,`message_id`) REFERENCES `direct_message`(`community_id`,`conversation_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "direct_poll_vote_option_index" CHECK("direct_poll_vote"."option_index" >= 0 and "direct_poll_vote"."option_index" < 6)
);
--> statement-breakpoint
CREATE TABLE `chat_poll_vote` (
	`community_id` text NOT NULL,
	`feed` text NOT NULL,
	`message_id` text NOT NULL,
	`member_id` text NOT NULL,
	`option_index` integer NOT NULL,
	`revision` integer NOT NULL,
	PRIMARY KEY(`community_id`, `feed`, `message_id`, `member_id`),
	FOREIGN KEY (`community_id`,`feed`,`message_id`) REFERENCES `chat_message`(`community_id`,`feed`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chat_poll_vote_option_index" CHECK("chat_poll_vote"."option_index" >= 0 and "chat_poll_vote"."option_index" < 6)
);
--> statement-breakpoint
ALTER TABLE `direct_message` ADD `poll` text;--> statement-breakpoint
ALTER TABLE `direct_message` ADD `poll_revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `chat_message` ADD `poll` text;--> statement-breakpoint
ALTER TABLE `chat_message` ADD `poll_revision` integer DEFAULT 0 NOT NULL;