CREATE TABLE `notification_limit` (
	`community_id` text PRIMARY KEY NOT NULL,
	`detail` text NOT NULL,
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "notification_limit_detail" CHECK("notification_limit"."detail" in ('full', 'names', 'private'))
);
--> statement-breakpoint
CREATE TABLE `notification_preference` (
	`membership_id` text PRIMARY KEY NOT NULL,
	`detail` text DEFAULT 'full' NOT NULL,
	`muted` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`membership_id`) REFERENCES `membership`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "notification_preference_detail" CHECK("notification_preference"."detail" in ('full', 'names', 'private'))
);
--> statement-breakpoint
CREATE TABLE `push_device` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`session_id` text NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`expires_at` integer,
	FOREIGN KEY (`account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_device_endpoint_unique` ON `push_device` (`endpoint`);--> statement-breakpoint
CREATE INDEX `push_device_account` ON `push_device` (`account_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `push_device_session` ON `push_device` (`session_id`);--> statement-breakpoint
CREATE TABLE `push_identity` (
	`id` integer PRIMARY KEY NOT NULL,
	`public_key` text NOT NULL,
	`private_key` text NOT NULL,
	CONSTRAINT "push_identity_singleton" CHECK("push_identity"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `push_job` (
	`id` text PRIMARY KEY NOT NULL,
	`category` text NOT NULL,
	`community_id` text NOT NULL,
	`recipient_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`device_id` text NOT NULL,
	`message_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	`available_at` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `push_device`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`recipient_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`actor_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `push_job_due` ON `push_job` (`available_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `push_job_message_device` ON `push_job` (`device_id`,`category`,`message_id`);
