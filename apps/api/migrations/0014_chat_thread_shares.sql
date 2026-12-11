CREATE TABLE `chat_message_thread` (
	`community_id` text NOT NULL,
	`feed` text NOT NULL,
	`message_id` text NOT NULL,
	`thread_id` text NOT NULL,
	PRIMARY KEY(`community_id`, `feed`, `message_id`),
	FOREIGN KEY (`community_id`,`feed`,`message_id`) REFERENCES `chat_message`(`community_id`,`feed`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`thread_id`) REFERENCES `thread`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chat_message_thread_feed" CHECK("chat_message_thread"."feed" = 'community')
);
--> statement-breakpoint
CREATE INDEX `chat_message_thread_reference` ON `chat_message_thread` (`community_id`,`thread_id`);