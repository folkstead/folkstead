CREATE TABLE `profile_date_grant` (
	`community_id` text NOT NULL,
	`membership_id` text NOT NULL,
	`field_id` text NOT NULL,
	`recipient_id` text NOT NULL,
	PRIMARY KEY(`community_id`, `membership_id`, `field_id`, `recipient_id`),
	FOREIGN KEY (`community_id`,`membership_id`,`field_id`) REFERENCES `profile_date_entry`(`community_id`,`membership_id`,`field_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`recipient_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "profile_date_grant_not_self" CHECK("profile_date_grant"."membership_id" <> "profile_date_grant"."recipient_id")
);
--> statement-breakpoint
CREATE INDEX `profile_date_grant_recipient` ON `profile_date_grant` (`community_id`,`recipient_id`);