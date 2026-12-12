CREATE TABLE `chat_photo` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`uploader_id` text NOT NULL,
	`operation_key` text NOT NULL,
	`fingerprint` text NOT NULL,
	`storage_key` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`message_id` text,
	`created_at` integer NOT NULL,
	`discarded_at` integer,
	`retain_until` integer,
	`file_removed_at` integer,
	FOREIGN KEY (`community_id`,`uploader_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chat_photo_storage_key_unique` ON `chat_photo` (`storage_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `chat_photo_operation` ON `chat_photo` (`community_id`,`uploader_id`,`operation_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `chat_photo_message` ON `chat_photo` (`community_id`,`message_id`) WHERE "chat_photo"."message_id" is not null;--> statement-breakpoint
CREATE INDEX `chat_photo_upload_rate` ON `chat_photo` (`community_id`,`uploader_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `chat_photo_sweep` ON `chat_photo` (`file_removed_at`,`discarded_at`);--> statement-breakpoint
ALTER TABLE `chat_message_report` ADD `evidence_photo_id` text REFERENCES chat_photo(id);--> statement-breakpoint
ALTER TABLE `community` ADD `chat_photos` text DEFAULT 'on' NOT NULL;