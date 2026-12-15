CREATE TABLE `mail_kept_replies` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account` text,
	`message_id` text NOT NULL,
	`from_name` text NOT NULL,
	`from_address` text NOT NULL,
	`subject` text NOT NULL,
	`draft` text NOT NULL,
	`draft_head` text,
	`kept_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `mail_kept_replies_account` ON `mail_kept_replies` (`account`);