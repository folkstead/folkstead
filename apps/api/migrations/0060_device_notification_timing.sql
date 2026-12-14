ALTER TABLE `push_device` ADD `time_zone` text;--> statement-breakpoint
ALTER TABLE `push_device` ADD `quiet_from` text;--> statement-breakpoint
ALTER TABLE `push_device` ADD `quiet_until` text;--> statement-breakpoint
ALTER TABLE `push_device` ADD `paused_until` integer;--> statement-breakpoint
ALTER TABLE `push_device` ADD `timing_revision` integer DEFAULT 0 NOT NULL;