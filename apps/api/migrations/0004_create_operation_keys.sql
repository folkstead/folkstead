ALTER TABLE `membership` ADD `create_operation_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `membership_create_operation` ON `membership` (`account_id`,`create_operation_key`);--> statement-breakpoint
ALTER TABLE `reply` ADD `create_operation_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `reply_create_operation` ON `reply` (`community_id`,`thread_id`,`author_id`,`create_operation_key`);--> statement-breakpoint
ALTER TABLE `thread` ADD `create_operation_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `thread_create_operation` ON `thread` (`community_id`,`author_id`,`create_operation_key`);