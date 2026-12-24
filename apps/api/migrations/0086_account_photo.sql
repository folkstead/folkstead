CREATE TABLE `account_photo` (
	`account_id` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`storage_key` text,
	`preference` text NOT NULL,
	`operation_key` text,
	`fingerprint` text,
	FOREIGN KEY (`account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
