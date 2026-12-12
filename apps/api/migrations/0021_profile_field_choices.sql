CREATE TABLE `profile_field_choice` (
	`community_id` text NOT NULL,
	`membership_id` text NOT NULL,
	`field_id` text NOT NULL,
	`option_id` text NOT NULL,
	PRIMARY KEY(`community_id`, `membership_id`, `field_id`, `option_id`),
	FOREIGN KEY (`community_id`,`membership_id`,`field_id`) REFERENCES `profile_date_entry`(`community_id`,`membership_id`,`field_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`field_id`,`option_id`) REFERENCES `profile_field_option`(`community_id`,`field_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `profile_field_choice_option` ON `profile_field_choice` (`community_id`,`field_id`,`option_id`);--> statement-breakpoint
CREATE TABLE `profile_field_option` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`field_id` text NOT NULL,
	`label` text NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`community_id`,`field_id`) REFERENCES `profile_date_field`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `profile_field_option_field_id` ON `profile_field_option` (`community_id`,`field_id`,`id`);--> statement-breakpoint
ALTER TABLE `profile_date_field` ADD `type` text DEFAULT 'date' NOT NULL;