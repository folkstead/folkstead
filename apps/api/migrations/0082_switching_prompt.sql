CREATE TABLE `switching_prompt` (
	`account_id` text PRIMARY KEY NOT NULL,
	`membership_id` text,
	FOREIGN KEY (`account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`membership_id`) REFERENCES `membership`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
-- Retire the hint for accounts that are already active in multiple communities.
INSERT INTO switching_prompt (account_id)
SELECT membership.account_id
FROM membership
JOIN user ON user.id = membership.account_id AND user.status = 'active'
WHERE membership.status = 'active'
GROUP BY membership.account_id
HAVING count(*) >= 2
ON CONFLICT (account_id) DO NOTHING;
