ALTER TABLE `profile_date_field` ADD `default_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `profile_date_field_default_key` ON `profile_date_field` (`community_id`,`default_key`);