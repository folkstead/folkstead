ALTER TABLE `user` ADD `terms_version` text;--> statement-breakpoint
ALTER TABLE `user` ADD `terms_accepted_at` integer;--> statement-breakpoint
-- Only the demo seeder creates these sign-in markers. Never infer consent from an email address.
UPDATE `user` SET `terms_version` = '1', `terms_accepted_at` = `created_at`
WHERE `id` IN (SELECT `value` FROM `verification` WHERE `identifier` LIKE 'demo:%');
