ALTER TABLE `community` ADD `email_policy` text DEFAULT 'verified-email-required' NOT NULL;--> statement-breakpoint
ALTER TABLE `user` ADD `email_free` integer DEFAULT false NOT NULL;