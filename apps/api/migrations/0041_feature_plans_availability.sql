CREATE TABLE `staff_community_change` (
	`id` text PRIMARY KEY NOT NULL,
	`staff_account_id` text NOT NULL,
	`community_id` text NOT NULL,
	`kind` text NOT NULL,
	`feature_id` text,
	`from_value` text NOT NULL,
	`to_value` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`staff_account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `staff_community_change_community` ON `staff_community_change` (`community_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `community` ADD `plan` text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE `community` ADD `feature_availability` text DEFAULT '{}' NOT NULL;