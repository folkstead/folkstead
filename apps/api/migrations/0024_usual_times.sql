CREATE TABLE `account_usual_times` (
	`account_id` text PRIMARY KEY NOT NULL,
	`slots` text NOT NULL,
	`checked_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
