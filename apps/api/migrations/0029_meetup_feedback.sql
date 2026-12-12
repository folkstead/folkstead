CREATE TABLE `meetup_feedback` (
	`community_id` text NOT NULL,
	`meetup_id` text NOT NULL,
	`author_id` text NOT NULL,
	`body` text NOT NULL,
	`version` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`community_id`, `meetup_id`, `author_id`),
	FOREIGN KEY (`community_id`,`meetup_id`) REFERENCES `meetup`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`author_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
