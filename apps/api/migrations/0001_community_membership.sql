CREATE TABLE `community` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`purpose` text NOT NULL,
	`guidelines` text NOT NULL,
	`theme` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `community_slug_unique` ON `community` (`slug`);--> statement-breakpoint
CREATE TABLE `membership` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`account_id` text NOT NULL,
	`display_name` text NOT NULL,
	`role` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `membership_account_status` ON `membership` (`account_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `membership_account` ON `membership` (`community_id`,`account_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `membership_community_id` ON `membership` (`community_id`,`id`);