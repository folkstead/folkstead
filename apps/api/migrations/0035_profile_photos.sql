CREATE TABLE `member_photo` (
	`membership_id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`storage_key` text NOT NULL,
	`operation_key` text NOT NULL,
	`fingerprint` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`membership_id`) REFERENCES `membership`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `member_photo_storage_key_unique` ON `member_photo` (`storage_key`);