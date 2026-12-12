CREATE TABLE `chat_message_mention` (
	`community_id` text NOT NULL,
	`feed` text NOT NULL,
	`message_id` text NOT NULL,
	`start_offset` integer NOT NULL,
	`end_offset` integer NOT NULL,
	`member_id` text,
	PRIMARY KEY(`community_id`, `feed`, `message_id`, `start_offset`),
	FOREIGN KEY (`community_id`,`feed`,`message_id`) REFERENCES `chat_message`(`community_id`,`feed`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chat_message_mention_span" CHECK("chat_message_mention"."start_offset" >= 0 and "chat_message_mention"."end_offset" > "chat_message_mention"."start_offset")
);
--> statement-breakpoint
CREATE INDEX `chat_message_mention_member` ON `chat_message_mention` (`community_id`,`member_id`);--> statement-breakpoint
CREATE TABLE `reply_mention` (
	`community_id` text NOT NULL,
	`thread_id` text NOT NULL,
	`reply_id` text NOT NULL,
	`start_offset` integer NOT NULL,
	`end_offset` integer NOT NULL,
	`member_id` text NOT NULL,
	PRIMARY KEY(`community_id`, `thread_id`, `reply_id`, `start_offset`),
	FOREIGN KEY (`community_id`,`thread_id`,`reply_id`) REFERENCES `reply`(`community_id`,`thread_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "reply_mention_span" CHECK("reply_mention"."start_offset" >= 0 and "reply_mention"."end_offset" > "reply_mention"."start_offset")
);
--> statement-breakpoint
CREATE INDEX `reply_mention_member` ON `reply_mention` (`community_id`,`member_id`);--> statement-breakpoint
CREATE TABLE `thread_mention` (
	`community_id` text NOT NULL,
	`thread_id` text NOT NULL,
	`start_offset` integer NOT NULL,
	`end_offset` integer NOT NULL,
	`member_id` text NOT NULL,
	PRIMARY KEY(`community_id`, `thread_id`, `start_offset`),
	FOREIGN KEY (`community_id`,`thread_id`) REFERENCES `thread`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "thread_mention_span" CHECK("thread_mention"."start_offset" >= 0 and "thread_mention"."end_offset" > "thread_mention"."start_offset")
);
--> statement-breakpoint
CREATE INDEX `thread_mention_member` ON `thread_mention` (`community_id`,`member_id`);