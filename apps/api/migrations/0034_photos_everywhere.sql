ALTER TABLE `chat_photo` ADD `place` text DEFAULT 'community' NOT NULL;--> statement-breakpoint
ALTER TABLE `community` ADD `direct_message_photos` text DEFAULT 'on' NOT NULL;--> statement-breakpoint
ALTER TABLE `community` ADD `discussion_photos` text DEFAULT 'on' NOT NULL;--> statement-breakpoint
ALTER TABLE `direct_message_report` ADD `evidence_photo_id` text;