ALTER TABLE `community` ADD `time_zone` text DEFAULT 'UTC' NOT NULL;--> statement-breakpoint
ALTER TABLE `community` ADD `join_notices` text DEFAULT 'on' NOT NULL;--> statement-breakpoint
ALTER TABLE `community` ADD `attendance_notices` text DEFAULT 'on' NOT NULL;