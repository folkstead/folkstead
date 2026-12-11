CREATE TABLE `profile_date_entry` (
	`community_id` text NOT NULL,
	`membership_id` text NOT NULL,
	`field_id` text NOT NULL,
	`value` text,
	`shared` integer NOT NULL,
	`version` integer NOT NULL,
	PRIMARY KEY(`community_id`, `membership_id`, `field_id`),
	FOREIGN KEY (`community_id`,`membership_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`field_id`) REFERENCES `profile_date_field`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `profile_date_entry_field` ON `profile_date_entry` (`community_id`,`field_id`);--> statement-breakpoint
CREATE TABLE `profile_date_field` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`section_id` text,
	`name` text NOT NULL,
	`help_text` text NOT NULL,
	`format` text NOT NULL,
	`archived` integer NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`community_id`) REFERENCES `profile_date_settings`(`community_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`section_id`) REFERENCES `profile_date_section`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `profile_date_field_community_id` ON `profile_date_field` (`community_id`,`id`);--> statement-breakpoint
CREATE TABLE `profile_date_section` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`parent_id` text,
	`name` text NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`community_id`) REFERENCES `profile_date_settings`(`community_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`parent_id`) REFERENCES `profile_date_section`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `profile_date_section_community_id` ON `profile_date_section` (`community_id`,`id`);--> statement-breakpoint
CREATE TABLE `profile_date_settings` (
	`community_id` text PRIMARY KEY NOT NULL,
	`enabled` integer NOT NULL,
	`revision` integer NOT NULL,
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE cascade
);
