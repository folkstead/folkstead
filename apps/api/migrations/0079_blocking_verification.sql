-- Welcome-buddy block termination now runs through meetupMemberLifecycle.blocked in the block transaction.
DROP TRIGGER IF EXISTS `meetup_welcome_blocked_pair`;
--> statement-breakpoint
-- Backfill: bump entry versions for Selected Members grants shared between already-blocked pairs.
UPDATE `profile_date_entry`
SET `version` = `version` + 1
WHERE EXISTS (
  SELECT 1
  FROM `profile_date_grant` AS g
  JOIN `direct_conversation` AS c
    ON c.`community_id` = g.`community_id`
   AND (
     (c.`low_member_id` = g.`membership_id` AND c.`high_member_id` = g.`recipient_id`)
     OR (c.`low_member_id` = g.`recipient_id` AND c.`high_member_id` = g.`membership_id`)
   )
  JOIN `direct_block` AS b
    ON b.`community_id` = c.`community_id`
   AND b.`conversation_id` = c.`id`
  WHERE g.`community_id` = `profile_date_entry`.`community_id`
    AND g.`membership_id` = `profile_date_entry`.`membership_id`
    AND g.`field_id` = `profile_date_entry`.`field_id`
);
--> statement-breakpoint
-- Backfill: permanently withdraw Selected Members grants in both directions for already-blocked pairs.
DELETE FROM `profile_date_grant`
WHERE EXISTS (
  SELECT 1
  FROM `direct_conversation` AS c
  JOIN `direct_block` AS b
    ON b.`community_id` = c.`community_id`
   AND b.`conversation_id` = c.`id`
  WHERE c.`community_id` = `profile_date_grant`.`community_id`
    AND (
      (c.`low_member_id` = `profile_date_grant`.`membership_id` AND c.`high_member_id` = `profile_date_grant`.`recipient_id`)
      OR (c.`low_member_id` = `profile_date_grant`.`recipient_id` AND c.`high_member_id` = `profile_date_grant`.`membership_id`)
    )
);
