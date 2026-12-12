ALTER TABLE `chat_read_position` ADD `history_floor` integer;--> statement-breakpoint
ALTER TABLE `community` ADD `chat_history` text DEFAULT 'all' NOT NULL;