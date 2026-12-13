-- drizzle-kit rebuilds chat_message for a new check constraint, which cannot run inside the migration transaction (see
-- 0025). The card column is added in place instead, and its check rides on it, as 0025 did for the notice columns.
CREATE TABLE `profile_celebration_consent` (
	`community_id` text NOT NULL,
	`membership_id` text NOT NULL,
	`field_id` text NOT NULL,
	`consented_at` integer NOT NULL,
	PRIMARY KEY(`community_id`, `membership_id`, `field_id`),
	FOREIGN KEY (`community_id`,`membership_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`field_id`) REFERENCES `profile_date_field`(`community_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `profile_celebration_consent_field` ON `profile_celebration_consent` (`community_id`,`field_id`);--> statement-breakpoint
CREATE TABLE `profile_celebration_settings` (
	`community_id` text PRIMARY KEY NOT NULL,
	`celebrations` text DEFAULT 'off' NOT NULL,
	`field_id` text,
	FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`field_id`) REFERENCES `profile_date_field`(`community_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `chat_celebration` (
	`community_id` text NOT NULL,
	`feed` text NOT NULL,
	`message_id` text NOT NULL,
	`member_id` text NOT NULL,
	`field_id` text NOT NULL,
	`start_date` text NOT NULL,
	`day` text NOT NULL,
	`unit` text NOT NULL,
	`count` integer NOT NULL,
	PRIMARY KEY(`community_id`, `feed`, `message_id`),
	FOREIGN KEY (`community_id`,`feed`,`message_id`) REFERENCES `chat_message`(`community_id`,`feed`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`community_id`,`member_id`) REFERENCES `membership`(`community_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chat_celebration_feed" CHECK("chat_celebration"."feed" = 'community'),
	CONSTRAINT "chat_celebration_count" CHECK("chat_celebration"."count" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chat_celebration_milestone` ON `chat_celebration` (`community_id`,`member_id`,`field_id`,`start_date`,`unit`,`count`);--> statement-breakpoint
CREATE UNIQUE INDEX `chat_celebration_day` ON `chat_celebration` (`community_id`,`member_id`,`field_id`,`day`);--> statement-breakpoint
ALTER TABLE `chat_message` ADD `card_kind` text CONSTRAINT "chat_message_card_shape" CHECK(
  `card_kind` is null
  or (`card_kind` = 'celebration' and `notice_kind` is null and `feed` = 'community' and `body` is null)
);
