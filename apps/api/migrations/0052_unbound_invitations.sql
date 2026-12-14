CREATE TABLE `__new_invitation` (
	`id` text PRIMARY KEY NOT NULL,
	`community_id` text NOT NULL,
	`email` text,
	`recipient_label` text,
	`operation_id` text,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`accepted_at` integer,
	`revoked_at` integer,
	`created_at` integer NOT NULL,
	`delivery_status` text DEFAULT 'pending' NOT NULL,
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "invitation_recipient_kind" CHECK(
    ("__new_invitation"."email" is not null and "__new_invitation"."recipient_label" is null and "__new_invitation"."operation_id" is null)
    or ("__new_invitation"."email" is null and "__new_invitation"."operation_id" is not null and "__new_invitation"."delivery_status" = 'not_requested')
  )
);
--> statement-breakpoint
INSERT INTO `__new_invitation` ("id", "community_id", "email", "token_hash", "expires_at", "accepted_at", "revoked_at", "created_at", "delivery_status")
SELECT "id", "community_id", "email", "token_hash", "expires_at", "accepted_at", "revoked_at", "created_at", "delivery_status" FROM `invitation`;
--> statement-breakpoint
-- The migrator runs inside a transaction with foreign keys on. Move the
-- enrollments first so dropping the old parent cannot cascade into them.
CREATE TABLE `__new_invitation_enrollment` (
	`key_hash` text PRIMARY KEY NOT NULL,
	`invitation_id` text NOT NULL,
	`account_id` text,
	`expires_at` integer NOT NULL,
	`admitted_at` integer,
	FOREIGN KEY (`invitation_id`) REFERENCES `__new_invitation`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_invitation_enrollment` ("key_hash", "invitation_id", "account_id", "expires_at", "admitted_at")
SELECT "key_hash", "invitation_id", "account_id", "expires_at", "admitted_at" FROM `invitation_enrollment`;--> statement-breakpoint
DROP TABLE `invitation_enrollment`;--> statement-breakpoint
DROP TABLE `invitation`;--> statement-breakpoint
ALTER TABLE `__new_invitation` RENAME TO `invitation`;--> statement-breakpoint
ALTER TABLE `__new_invitation_enrollment` RENAME TO `invitation_enrollment`;--> statement-breakpoint
CREATE UNIQUE INDEX `invitation_enrollment_account_id_unique` ON `invitation_enrollment` (`account_id`);--> statement-breakpoint
CREATE INDEX `invitation_enrollment_invite_expiry` ON `invitation_enrollment` (`invitation_id`,`expires_at`);--> statement-breakpoint
CREATE INDEX `invitation_enrollment_expiry` ON `invitation_enrollment` (`expires_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `invitation_token_hash_unique` ON `invitation` (`token_hash`);--> statement-breakpoint
CREATE INDEX `invitation_community_email` ON `invitation` (`community_id`,`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `invitation_community_operation` ON `invitation` (`community_id`,`operation_id`);
