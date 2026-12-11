ALTER TABLE `profile_date_field` ADD `sharing` text DEFAULT 'member-chooses' NOT NULL;
--> statement-breakpoint
UPDATE `profile_date_field` SET `archived` = 1
WHERE `community_id` IN (SELECT `community_id` FROM `profile_date_settings` WHERE `enabled` = 0);
--> statement-breakpoint
UPDATE `profile_date_entry` SET `shared` = 0, `version` = `version` + 1
WHERE `shared` = 1 AND `community_id` IN (SELECT `community_id` FROM `profile_date_settings` WHERE `enabled` = 0);
--> statement-breakpoint
UPDATE `profile_date_settings` SET `revision` = `revision` + 1 WHERE `enabled` = 0;
--> statement-breakpoint
ALTER TABLE `profile_date_settings` DROP COLUMN `enabled`;
