CREATE TABLE `chat_push_event` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`message_id` text NOT NULL,
	`device_id` text NOT NULL,
	`recipient_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`place` text NOT NULL,
	`category` text NOT NULL,
	`emoji` text,
	`timing_revision` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `push_device`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`recipient_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`actor_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chat_push_event_source" CHECK(("chat_push_event"."category" = 'reaction' and "chat_push_event"."emoji" is not null and "chat_push_event"."place" in ('community', 'announcements', 'direct'))
    or ("chat_push_event"."category" = 'community-chat' and "chat_push_event"."emoji" is null and "chat_push_event"."place" = 'community')
    or ("chat_push_event"."category" = 'announcements' and "chat_push_event"."emoji" is null and "chat_push_event"."place" = 'announcements'))
);
--> statement-breakpoint
CREATE INDEX `chat_push_event_expiry` ON `chat_push_event` (`expires_at`);--> statement-breakpoint
CREATE INDEX `chat_push_event_reaction` ON `chat_push_event` (`community_id`,`place`,`message_id`,`actor_id`,`emoji`);--> statement-breakpoint
CREATE INDEX `chat_push_event_recipient` ON `chat_push_event` (`recipient_id`);--> statement-breakpoint
ALTER TABLE `notification_preference` ADD `chat_muted` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `notification_preference` ADD `announcements_muted` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `push_device` ADD `community_chat` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `push_device` ADD `announcements` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `push_device` ADD `reactions` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `push_job_chat_window` ON `push_job` (`device_id`,`community_id`) WHERE "category" = 'community-chat' AND "attempts" = 0;