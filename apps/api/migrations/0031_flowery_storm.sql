PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_chat_reaction` (
	`community_id` text NOT NULL,
	`feed` text NOT NULL,
	`message_id` text NOT NULL,
	`member_id` text NOT NULL,
	`emoji` text NOT NULL,
	PRIMARY KEY(`community_id`, `feed`, `message_id`, `emoji`, `member_id`),
	FOREIGN KEY (`community_id`,`feed`,`message_id`) REFERENCES `chat_message`(`community_id`,`feed`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chat_reaction_emoji" CHECK("emoji" in ('like', 'love', 'laugh', 'celebrate', 'surprised', 'folded-hands'))
);
--> statement-breakpoint
INSERT INTO `__new_chat_reaction`("community_id", "feed", "message_id", "member_id", "emoji") SELECT "community_id", "feed", "message_id", "member_id", "emoji" FROM `chat_reaction`;--> statement-breakpoint
DROP TABLE `chat_reaction`;--> statement-breakpoint
ALTER TABLE `__new_chat_reaction` RENAME TO `chat_reaction`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE TABLE `__new_direct_message_reaction` (
	`community_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`message_id` text NOT NULL,
	`member_id` text NOT NULL,
	`emoji` text NOT NULL,
	PRIMARY KEY(`community_id`, `conversation_id`, `message_id`, `emoji`, `member_id`),
	FOREIGN KEY (`community_id`,`conversation_id`,`message_id`) REFERENCES `direct_message`(`community_id`,`conversation_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "direct_message_reaction_emoji" CHECK("emoji" in ('like', 'love', 'laugh', 'celebrate', 'surprised', 'folded-hands'))
);
--> statement-breakpoint
INSERT INTO `__new_direct_message_reaction`("community_id", "conversation_id", "message_id", "member_id", "emoji") SELECT "community_id", "conversation_id", "message_id", "member_id", "emoji" FROM `direct_message_reaction`;--> statement-breakpoint
DROP TABLE `direct_message_reaction`;--> statement-breakpoint
ALTER TABLE `__new_direct_message_reaction` RENAME TO `direct_message_reaction`;