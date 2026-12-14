CREATE TABLE `chat_daily_tip_settings` (
	`community_id` text PRIMARY KEY NOT NULL,
	`tips` text NOT NULL,
	`revision` integer NOT NULL,
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `chat_message` ADD `daily_tip_day` text;--> statement-breakpoint
CREATE UNIQUE INDEX `chat_message_daily_tip_day` ON `chat_message` (`community_id`,`daily_tip_day`) WHERE "chat_message"."daily_tip_day" is not null;