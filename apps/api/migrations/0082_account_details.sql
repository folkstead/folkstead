CREATE TABLE `account_details` (
	`account_id` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`details` text NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
