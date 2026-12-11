CREATE TABLE `meetup_change_notice` (
	`community_id` text NOT NULL,
	`meetup_id` text NOT NULL,
	`member_id` text NOT NULL,
	`version` integer NOT NULL,
	`change` text NOT NULL,
	`changed_at` integer NOT NULL,
	`dismissed_at` integer,
	PRIMARY KEY(`community_id`, `meetup_id`, `member_id`),
	FOREIGN KEY (`community_id`,`meetup_id`) REFERENCES `meetup`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `meetup_change_notice_delivery` ON `meetup_change_notice` (`community_id`,`member_id`,`dismissed_at`,`changed_at`);