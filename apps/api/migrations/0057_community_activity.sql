CREATE TABLE `community_activity` (
	`id` integer NOT NULL,
	`community_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`kind` text NOT NULL,
	`actor_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`subject_id` text NOT NULL,
	`subject_name` text NOT NULL,
	`previous_name` text,
	`reason` text,
	PRIMARY KEY(`community_id`, `id`),
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `community_activity_page` ON `community_activity` (`community_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `community_activity_expiry` ON `community_activity` (`created_at`);
--> statement-breakpoint
-- The old removal record has no name snapshots. Carry forward only unexpired actions, with names as of upgrade.
INSERT INTO `community_activity` (`community_id`, `id`, `created_at`, `kind`, `actor_id`, `actor_name`, `subject_id`, `subject_name`, `reason`)
SELECT action.community_id, row_number() OVER (PARTITION BY action.community_id ORDER BY action.created_at, action.id), action.created_at,
  CASE action.feed WHEN 'announcements' THEN 'announcement-removed' ELSE 'message-removed' END,
  action.actor_id, actor.display_name, action.target_id, subject.display_name, action.reason
FROM `chat_moderation_action` AS action
JOIN `membership` AS actor ON actor.community_id = action.community_id AND actor.id = action.actor_id
JOIN `membership` AS subject ON subject.community_id = action.community_id AND subject.id = action.target_id
WHERE action.created_at > CAST(unixepoch('subsec') * 1000 AS integer) - 90 * 86400000
ORDER BY action.created_at, action.id;
--> statement-breakpoint
DROP TABLE `chat_moderation_action`;
--> statement-breakpoint
-- There is no name editor yet. Capture a real rename atomically wherever a self-service name save is added.
CREATE TRIGGER `community_activity_display_name`
AFTER UPDATE OF `display_name` ON `membership`
WHEN OLD.display_name <> NEW.display_name AND OLD.status <> 'revoked' AND NEW.status <> 'revoked'
BEGIN
  INSERT INTO `community_activity` (`community_id`, `id`, `created_at`, `kind`, `actor_id`, `actor_name`, `subject_id`, `subject_name`, `previous_name`)
  VALUES (NEW.community_id, (SELECT coalesce(max(id), 0) + 1 FROM community_activity WHERE community_id = NEW.community_id),
    CAST(unixepoch('subsec') * 1000 AS integer), 'name-changed', NEW.id, NEW.display_name, NEW.id, NEW.display_name, OLD.display_name);
END;
