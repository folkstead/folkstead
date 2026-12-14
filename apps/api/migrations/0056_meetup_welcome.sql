CREATE TABLE `meetup_welcome_offer` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`meetup_id` text NOT NULL,
	`member_id` text NOT NULL,
	`proposal_revision` integer NOT NULL,
	FOREIGN KEY (`community_id`,`meetup_id`) REFERENCES `meetup`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `meetup_welcome_offer_access` ON `meetup_welcome_offer` (`community_id`,`member_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `meetup_welcome_offer_member` ON `meetup_welcome_offer` (`community_id`,`meetup_id`,`member_id`);--> statement-breakpoint
CREATE TABLE `meetup_welcome_request` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`meetup_id` text NOT NULL,
	`requester_id` text NOT NULL,
	`volunteer_id` text NOT NULL,
	`proposal_revision` integer NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`community_id`,`meetup_id`) REFERENCES `meetup`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`requester_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`volunteer_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "meetup_welcome_different_members" CHECK("meetup_welcome_request"."requester_id" <> "meetup_welcome_request"."volunteer_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `meetup_welcome_active_request` ON `meetup_welcome_request` (`community_id`,`meetup_id`,`requester_id`) WHERE "meetup_welcome_request"."status" in ('pending', 'accepted');--> statement-breakpoint
CREATE UNIQUE INDEX `meetup_welcome_accepted_request` ON `meetup_welcome_request` (`community_id`,`meetup_id`,`volunteer_id`) WHERE "meetup_welcome_request"."status" = 'accepted';--> statement-breakpoint
CREATE INDEX `meetup_welcome_requester` ON `meetup_welcome_request` (`community_id`,`requester_id`,`meetup_id`);--> statement-breakpoint
CREATE INDEX `meetup_welcome_volunteer` ON `meetup_welcome_request` (`community_id`,`volunteer_id`,`meetup_id`);
--> statement-breakpoint
-- Withdraw consent at the access change, so a later reinstatement cannot revive a private greeting.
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
-- Keep this access transition in sync with the platform's activePlatformAccount predicate.
CREATE TRIGGER `meetup_welcome_account_access`
AFTER UPDATE OF `status`, `email`, `email_verified`, `email_free` ON `user`
WHEN OLD.`status` = 'active' AND (
  (OLD.`email_verified` = 1 AND substr(lower(trim(OLD.`email`)), -length('@folkstead.placeholder.invalid')) <> '@folkstead.placeholder.invalid')
  OR (OLD.`email_free` = 1 AND OLD.`email_verified` = 0 AND OLD.`email` = OLD.`id` || '@folkstead.placeholder.invalid')
) AND NOT (NEW.`status` = 'active' AND (
  (NEW.`email_verified` = 1 AND substr(lower(trim(NEW.`email`)), -length('@folkstead.placeholder.invalid')) <> '@folkstead.placeholder.invalid')
  OR (NEW.`email_free` = 1 AND NEW.`email_verified` = 0 AND NEW.`email` = NEW.`id` || '@folkstead.placeholder.invalid')
))
BEGIN
  DELETE FROM `meetup_welcome_offer`
  WHERE (`community_id`, `member_id`) IN (SELECT `community_id`, `id` FROM `membership` WHERE `account_id` = NEW.`id`);
  UPDATE `meetup_welcome_request` SET `status` = 'ended'
  WHERE `status` IN ('pending', 'accepted') AND (
    (`community_id`, `requester_id`) IN (SELECT `community_id`, `id` FROM `membership` WHERE `account_id` = NEW.`id`)
    OR (`community_id`, `volunteer_id`) IN (SELECT `community_id`, `id` FROM `membership` WHERE `account_id` = NEW.`id`)
  );
END;
--> statement-breakpoint
-- A pair's block ends its greetings permanently, even if it is removed before either member next opens the Meetup.
CREATE TRIGGER `meetup_welcome_blocked_pair`
AFTER INSERT ON `direct_block`
BEGIN
  UPDATE `meetup_welcome_request` SET `status` = 'ended'
  WHERE `community_id` = NEW.`community_id` AND `status` IN ('pending', 'accepted')
    AND EXISTS (
      SELECT 1 FROM `direct_conversation` AS conversation
      WHERE conversation.`community_id` = NEW.`community_id` AND conversation.`id` = NEW.`conversation_id`
        AND `meetup_welcome_request`.`requester_id` IN (conversation.`low_member_id`, conversation.`high_member_id`)
        AND `meetup_welcome_request`.`volunteer_id` IN (conversation.`low_member_id`, conversation.`high_member_id`)
    );
END;
