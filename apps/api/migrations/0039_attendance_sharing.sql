CREATE TABLE `meetup_attendance_sharing` (
	`community_id` text NOT NULL,
	`member_id` text NOT NULL,
	`shown` integer NOT NULL,
	PRIMARY KEY(`community_id`, `member_id`),
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `meetup_rsvp` DROP COLUMN `share_attendance`;