CREATE TABLE `profile_date_default_section_migration` (
	`community_id` text PRIMARY KEY NOT NULL,
	`section_id` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `profile_date_default_section_migration` (`community_id`, `section_id`)
SELECT `community_id`,
	lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-'
	|| substr('89ab', abs(random()) % 4 + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))
FROM `profile_date_field`
WHERE `archived` = 0 AND `section_id` IS NULL
GROUP BY `community_id`;
--> statement-breakpoint
UPDATE `profile_date_section` SET `position` = `position` + 1
WHERE `parent_id` IS NULL
	AND `community_id` IN (SELECT `community_id` FROM `profile_date_default_section_migration`);
--> statement-breakpoint
INSERT INTO `profile_date_section` (`id`, `community_id`, `parent_id`, `name`, `icon`, `position`)
SELECT `section_id`, `community_id`, NULL, 'Dates', NULL, 0 FROM `profile_date_default_section_migration`;
--> statement-breakpoint
UPDATE `profile_date_field`
SET `section_id` = (
	SELECT `section_id` FROM `profile_date_default_section_migration`
	WHERE `profile_date_default_section_migration`.`community_id` = `profile_date_field`.`community_id`
)
WHERE `archived` = 0 AND `section_id` IS NULL;
--> statement-breakpoint
UPDATE `profile_date_settings` SET `revision` = `revision` + 1
WHERE `community_id` IN (SELECT `community_id` FROM `profile_date_default_section_migration`);
--> statement-breakpoint
DROP TABLE `profile_date_default_section_migration`;
