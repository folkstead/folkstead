CREATE TABLE `member_reminder` (
	`community_id` text NOT NULL,
	`membership_id` text NOT NULL,
	`id` text NOT NULL,
	`kind` text NOT NULL,
	`pending` integer NOT NULL,
	PRIMARY KEY(`membership_id`, `community_id`, `id`),
	FOREIGN KEY (`community_id`,`membership_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "member_reminder_kind" CHECK("member_reminder"."kind" IN ('profile-photo', 'usual-times'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `member_reminder_pending` ON `member_reminder` (`membership_id`,`community_id`,`kind`) WHERE "member_reminder"."pending" = 1;