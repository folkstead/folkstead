-- SQLite cannot add a table constraint or a composite foreign key without rebuilding chat_message inside the
-- migration transaction, where foreign keys cannot be switched off. The columns below are added in place instead:
-- the shape check rides on the last added column, and the Meetup reference is a single-column foreign key.
ALTER TABLE `chat_message` ADD `notice_kind` text;--> statement-breakpoint
ALTER TABLE `chat_message` ADD `notice_meetup_id` text REFERENCES `meetup`(`id`);--> statement-breakpoint
ALTER TABLE `chat_message` ADD `notice_shared` integer CONSTRAINT "chat_message_notice_shape" CHECK(
  (`notice_kind` is null and `notice_meetup_id` is null and `notice_shared` is null)
  or (`notice_kind` = 'member-joined' and `feed` = 'community' and `body` is null and `notice_meetup_id` is null and `notice_shared` is null)
  or (`notice_kind` = 'meetup-attendance' and `feed` = 'community' and `body` is null and `notice_meetup_id` is not null and `notice_shared` is not null)
);--> statement-breakpoint
ALTER TABLE `meetup_rsvp` ADD `chat_notice_due_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `chat_message_join_notice` ON `chat_message` (`community_id`,`author_id`) WHERE `notice_kind` = 'member-joined';--> statement-breakpoint
CREATE UNIQUE INDEX `chat_message_attendance_notice` ON `chat_message` (`community_id`,`author_id`,`notice_meetup_id`) WHERE `notice_kind` = 'meetup-attendance' and `removed_at` is null;--> statement-breakpoint
CREATE INDEX `meetup_rsvp_notice_due` ON `meetup_rsvp` (`chat_notice_due_at`) WHERE `chat_notice_due_at` is not null;--> statement-breakpoint
CREATE INDEX `chat_message_notice_meetup` ON `chat_message` (`community_id`,`notice_meetup_id`) WHERE `notice_kind` = 'meetup-attendance';
