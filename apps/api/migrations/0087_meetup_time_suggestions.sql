CREATE TABLE `meetup_time_suggestion` (
	`community_id` text NOT NULL,
	`meetup_id` text NOT NULL,
	`proposal_revision` integer NOT NULL,
	`member_id` text NOT NULL,
	`start_at` integer,
	`version` integer NOT NULL,
	PRIMARY KEY(`community_id`, `meetup_id`, `proposal_revision`, `member_id`),
	FOREIGN KEY (`community_id`,`meetup_id`) REFERENCES `meetup`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `meetup_time_suggestion_member` ON `meetup_time_suggestion` (`community_id`,`member_id`);