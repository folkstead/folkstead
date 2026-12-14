CREATE TABLE `meetup_push_event` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`meetup_id` text,
	`ballot_id` text,
	`actor_id` text NOT NULL,
	`recipient_id` text NOT NULL,
	`device_id` text NOT NULL,
	`kind` text NOT NULL,
	`proposal_revision` integer NOT NULL,
	`meetup_version` integer NOT NULL,
	`reply_actors` text,
	`due_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `push_device`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`meetup_id`) REFERENCES `meetup`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`ballot_id`) REFERENCES `meetup_ballot`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`recipient_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`actor_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "meetup_push_subject" CHECK(("meetup_push_event"."meetup_id" is not null and "meetup_push_event"."ballot_id" is null and "meetup_push_event"."kind" <> 'ballot')
    or ("meetup_push_event"."meetup_id" is null and "meetup_push_event"."ballot_id" is not null and "meetup_push_event"."kind" = 'ballot'))
);
--> statement-breakpoint
CREATE INDEX `meetup_push_by_meetup` ON `meetup_push_event` (`community_id`,`meetup_id`,`kind`);--> statement-breakpoint
CREATE INDEX `meetup_push_by_device` ON `meetup_push_event` (`device_id`,`kind`);--> statement-breakpoint
CREATE INDEX `meetup_push_expiry` ON `meetup_push_event` (`expires_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `meetup_push_reminder_once` ON `meetup_push_event` (`device_id`,`meetup_id`,`proposal_revision`) WHERE "meetup_push_event"."kind" = 'reminder';--> statement-breakpoint
ALTER TABLE `push_device` ADD `meetup_invitations` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `push_device` ADD `meetup_changes` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `push_device` ADD `meetup_replies` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `push_device` ADD `meetup_reminders` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `push_device` ADD `meetup_reminder_minutes` integer DEFAULT 60 NOT NULL
  CONSTRAINT "push_device_meetup_reminder_minutes" CHECK (`meetup_reminder_minutes` in (15, 30, 60));
