CREATE TABLE `thread_outcome` (
	`community_id` text NOT NULL,
	`thread_id` text NOT NULL,
	`reply_id` text NOT NULL,
	PRIMARY KEY(`community_id`, `thread_id`),
	FOREIGN KEY (`community_id`,`thread_id`) REFERENCES `thread`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`thread_id`,`reply_id`) REFERENCES `reply`(`community_id`,`thread_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reply_thread_id` ON `reply` (`community_id`,`thread_id`,`id`);