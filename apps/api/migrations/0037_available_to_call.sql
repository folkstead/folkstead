CREATE TABLE `available_to_call` (
	`community_id` text NOT NULL,
	`membership_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`community_id`, `membership_id`),
	FOREIGN KEY (`community_id`,`membership_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `account_usual_times` ADD `time_zone` text;