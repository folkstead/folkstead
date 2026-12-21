CREATE TABLE `switching_prompt` (
	`account_id` text PRIMARY KEY NOT NULL,
	`membership_id` text,
	FOREIGN KEY (`account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`membership_id`) REFERENCES `membership`(`id`) ON UPDATE no action ON DELETE set null
);
