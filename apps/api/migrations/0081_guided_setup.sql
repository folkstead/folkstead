PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_member_reminder` (
	`community_id` text NOT NULL,
	`membership_id` text NOT NULL,
	`id` text NOT NULL,
	`kind` text NOT NULL,
	`pending` integer NOT NULL,
	PRIMARY KEY(`membership_id`, `community_id`, `id`),
	FOREIGN KEY (`community_id`,`membership_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "member_reminder_kind" CHECK("__new_member_reminder"."kind" IN ('profile-photo', 'usual-times', 'setup'))
);
--> statement-breakpoint
INSERT INTO `__new_member_reminder`("community_id", "membership_id", "id", "kind", "pending") SELECT "community_id", "membership_id", "id", "kind", "pending" FROM `member_reminder`;--> statement-breakpoint
DROP TABLE `member_reminder`;--> statement-breakpoint
ALTER TABLE `__new_member_reminder` RENAME TO `member_reminder`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `member_reminder_pending` ON `member_reminder` (`membership_id`,`community_id`,`kind`) WHERE "member_reminder"."pending" = 1;--> statement-breakpoint
ALTER TABLE `membership` ADD `setup_completed_at` integer;--> statement-breakpoint
ALTER TABLE `membership` ADD `setup_skipped_steps` text;--> statement-breakpoint
ALTER TABLE `user` ADD `account_setup_completed_at` integer;--> statement-breakpoint
ALTER TABLE `user` ADD `account_setup_skipped_steps` text;--> statement-breakpoint
-- People who already had an account or membership are not asked to set up again, including someone suspended who is later restored.
UPDATE `user` SET `account_setup_completed_at` = CAST(unixepoch('subsec') * 1000 AS integer) WHERE `status` IN ('active', 'suspended');--> statement-breakpoint
UPDATE `membership` SET `setup_completed_at` = CAST(unixepoch('subsec') * 1000 AS integer) WHERE `status` IN ('active', 'suspended');
