ALTER TABLE `profile_date_settings` ADD `mode` text DEFAULT 'off' NOT NULL;
--> statement-breakpoint
UPDATE `profile_date_settings` SET `mode` = 'member-controlled' WHERE `enabled` = 1;
--> statement-breakpoint
ALTER TABLE `profile_date_settings` DROP COLUMN `enabled`;
