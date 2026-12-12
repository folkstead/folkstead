CREATE TABLE `profile_required_dismissal` (
	`community_id` text NOT NULL,
	`membership_id` text NOT NULL,
	`field_id` text NOT NULL,
	PRIMARY KEY(`community_id`, `membership_id`, `field_id`),
	FOREIGN KEY (`community_id`,`membership_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`field_id`) REFERENCES `profile_date_field`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `profile_date_field` ADD `required` integer DEFAULT false NOT NULL;