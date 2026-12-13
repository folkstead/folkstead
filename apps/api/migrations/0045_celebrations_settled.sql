CREATE TABLE `profile_date_celebration` (
	`community_id` text NOT NULL,
	`membership_id` text NOT NULL,
	`field_id` text NOT NULL,
	`start_date` text NOT NULL,
	`day` text NOT NULL,
	`unit` text NOT NULL,
	`count` integer NOT NULL,
	PRIMARY KEY(`community_id`, `membership_id`, `field_id`, `start_date`, `unit`, `count`),
	FOREIGN KEY (`community_id`,`membership_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "profile_date_celebration_count" CHECK("profile_date_celebration"."count" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `profile_date_celebration_day` ON `profile_date_celebration` (`community_id`,`membership_id`,`field_id`,`day`);--> statement-breakpoint
-- What Chat already celebrated is settled, so nothing posted before this migration is posted again. Plain INSERT ... SELECT, no SQLite-only syntax.
INSERT INTO `profile_date_celebration` (`community_id`, `membership_id`, `field_id`, `start_date`, `day`, `unit`, `count`) SELECT `community_id`, `member_id`, `field_id`, `start_date`, `day`, `unit`, `count` FROM `chat_celebration`;
