CREATE TABLE `community_password_reset` (
	`subject_id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`actor_version` integer NOT NULL,
	`subject_version` integer NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`subject_id`) REFERENCES `membership`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_id`) REFERENCES `membership`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `community_password_reset_token_hash_unique` ON `community_password_reset` (`token_hash`);--> statement-breakpoint
CREATE INDEX `community_password_reset_expiry` ON `community_password_reset` (`expires_at`);--> statement-breakpoint
ALTER TABLE `user` ADD `password_reset_notice` text;