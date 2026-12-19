PRAGMA foreign_keys=OFF;--> statement-breakpoint
PRAGMA legacy_alter_table=ON;--> statement-breakpoint
CREATE TABLE `__new_membership` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`account_id` text,
	`display_name` text NOT NULL,
	`role` text NOT NULL,
	`create_operation_key` text,
	`create_request_fingerprint` text,
	`status` text DEFAULT 'active' NOT NULL,
	`access_version` integer DEFAULT 0 NOT NULL,
	`last_active_on` text,
	`show_member_since` integer DEFAULT true NOT NULL,
	`setup_completed_at` integer,
	`setup_skipped_steps` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "membership_detached" CHECK(account_id is not null or (status = 'revoked' and role = 'member' and display_name in ('Former member', 'Deleted member') and create_operation_key is null and create_request_fingerprint is null))
);
--> statement-breakpoint
INSERT INTO `__new_membership`("id", "community_id", "account_id", "display_name", "role", "create_operation_key", "create_request_fingerprint", "status", "access_version", "last_active_on", "show_member_since", "setup_completed_at", "setup_skipped_steps", "created_at") SELECT "id", "community_id", "account_id", "display_name", "role", "create_operation_key", "create_request_fingerprint", "status", "access_version", "last_active_on", "show_member_since", "setup_completed_at", "setup_skipped_steps", "created_at" FROM `membership`;--> statement-breakpoint
DROP TABLE `membership`;--> statement-breakpoint
ALTER TABLE `__new_membership` RENAME TO `membership`;--> statement-breakpoint
PRAGMA legacy_alter_table=OFF;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `membership_account_status` ON `membership` (`account_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `membership_create_operation` ON `membership` (`account_id`,`create_operation_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `membership_account` ON `membership` (`community_id`,`account_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `membership_community_id` ON `membership` (`community_id`,`id`);
--> statement-breakpoint
CREATE TRIGGER `meetup_welcome_membership_access`
AFTER UPDATE OF `status` ON `membership`
WHEN OLD.`status` = 'active' AND NEW.`status` <> 'active'
BEGIN
  DELETE FROM `meetup_welcome_offer` WHERE `community_id` = NEW.`community_id` AND `member_id` = NEW.`id`;
  UPDATE `meetup_welcome_request` SET `status` = 'ended'
  WHERE `community_id` = NEW.`community_id` AND (`requester_id` = NEW.`id` OR `volunteer_id` = NEW.`id`)
    AND `status` IN ('pending', 'accepted');
END;
--> statement-breakpoint
CREATE TRIGGER `community_activity_display_name`
AFTER UPDATE OF `display_name` ON `membership`
WHEN OLD.display_name <> NEW.display_name AND OLD.status <> 'revoked' AND NEW.status <> 'revoked'
BEGIN
  INSERT INTO `community_activity` (`community_id`, `id`, `created_at`, `kind`, `actor_id`, `actor_name`, `subject_id`, `subject_name`, `previous_name`)
  VALUES (NEW.community_id, (SELECT coalesce(max(id), 0) + 1 FROM community_activity WHERE community_id = NEW.community_id),
    CAST(unixepoch('subsec') * 1000 AS integer), 'name-changed', NEW.id, NEW.display_name, NEW.id, NEW.display_name, OLD.display_name);
END;
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_staff_access_log` (
	`id` text PRIMARY KEY NOT NULL,
	`staff_account_id` text,
	`report_id` text,
	`meetup_photo_report_id` text,
	`direct_report_id` text,
	`action` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`staff_account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`report_id`) REFERENCES `chat_message_report`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`meetup_photo_report_id`) REFERENCES `meetup_photo_report`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`direct_report_id`) REFERENCES `direct_message_report`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_staff_access_log`("id", "staff_account_id", "report_id", "meetup_photo_report_id", "direct_report_id", "action", "created_at") SELECT "id", "staff_account_id", "report_id", "meetup_photo_report_id", "direct_report_id", "action", "created_at" FROM `staff_access_log`;--> statement-breakpoint
DROP TABLE `staff_access_log`;--> statement-breakpoint
ALTER TABLE `__new_staff_access_log` RENAME TO `staff_access_log`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `staff_access_log_staff` ON `staff_access_log` (`staff_account_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `__new_staff_community_change` (
	`id` text PRIMARY KEY NOT NULL,
	`staff_account_id` text,
	`community_id` text NOT NULL,
	`kind` text NOT NULL,
	`feature_id` text,
	`from_value` text NOT NULL,
	`to_value` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`staff_account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_staff_community_change`("id", "staff_account_id", "community_id", "kind", "feature_id", "from_value", "to_value", "created_at") SELECT "id", "staff_account_id", "community_id", "kind", "feature_id", "from_value", "to_value", "created_at" FROM `staff_community_change`;--> statement-breakpoint
DROP TABLE `staff_community_change`;--> statement-breakpoint
ALTER TABLE `__new_staff_community_change` RENAME TO `staff_community_change`;--> statement-breakpoint
CREATE INDEX `staff_community_change_community` ON `staff_community_change` (`community_id`,`created_at`);
