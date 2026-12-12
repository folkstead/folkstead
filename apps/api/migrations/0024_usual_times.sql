CREATE TABLE `member_usual_times` (
	`community_id` text NOT NULL,
	`membership_id` text NOT NULL,
	`slots` text NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`community_id`, `membership_id`),
	FOREIGN KEY (`community_id`,`membership_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade
);
