ALTER TABLE `chat_message` ADD `pinned_at` integer;--> statement-breakpoint
ALTER TABLE `chat_message` ADD `pin_revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `chat_message_pins` ON `chat_message` (`community_id`,`feed`,`pinned_at`,`id`);