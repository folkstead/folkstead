CREATE TABLE `invitation_enrollment` (
	`key_hash` text PRIMARY KEY NOT NULL,
	`invitation_id` text NOT NULL,
	`account_id` text,
	`expires_at` integer NOT NULL,
	`admitted_at` integer,
	FOREIGN KEY (`invitation_id`) REFERENCES `invitation`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invitation_enrollment_account_id_unique` ON `invitation_enrollment` (`account_id`);--> statement-breakpoint
CREATE INDEX `invitation_enrollment_invite_expiry` ON `invitation_enrollment` (`invitation_id`,`expires_at`);--> statement-breakpoint
CREATE INDEX `invitation_enrollment_expiry` ON `invitation_enrollment` (`expires_at`);--> statement-breakpoint
-- Better Auth can add credentials to active accounts. While staged, the
-- account can only receive its one initial password credential.
CREATE TRIGGER `account_staged_initial_credential`
BEFORE INSERT ON `account`
WHEN EXISTS (SELECT 1 FROM `user` WHERE `id` = NEW.`user_id` AND `status` = 'staged')
  AND (
    NEW.`provider_id` <> 'credential' OR NEW.`account_id` <> NEW.`user_id` OR NEW.`password` IS NULL
    OR EXISTS (SELECT 1 FROM `account` WHERE `user_id` = NEW.`user_id`)
  )
BEGIN
  SELECT RAISE(ABORT, 'staged account already has a credential or cannot use this credential');
END;
