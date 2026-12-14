CREATE TABLE `chat_daily_roundup_settings` (
	`community_id` text PRIMARY KEY NOT NULL,
	`hour` integer NOT NULL,
	`revision` integer NOT NULL,
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chat_daily_roundup_hour" CHECK("chat_daily_roundup_settings"."hour" between 0 and 23)
);
--> statement-breakpoint
ALTER TABLE `chat_message` ADD `daily_roundup_day` text;--> statement-breakpoint
ALTER TABLE `chat_message` ADD `daily_roundup_ends_at` integer;--> statement-breakpoint
ALTER TABLE `chat_message` ADD `daily_roundup` text;--> statement-breakpoint
CREATE UNIQUE INDEX `chat_message_daily_roundup_day` ON `chat_message` (`community_id`,`daily_roundup_day`) WHERE "chat_message"."daily_roundup_day" is not null;--> statement-breakpoint
CREATE INDEX `chat_message_live_roundup` ON `chat_message` (`community_id`,`daily_roundup_ends_at`) WHERE "chat_message"."daily_roundup_ends_at" is not null;