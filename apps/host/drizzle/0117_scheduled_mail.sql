CREATE TABLE `mail_forwards` (
	`id` integer PRIMARY KEY NOT NULL,
	`scheduled_id` text,
	`draft_id` text,
	`original` text NOT NULL,
	`names` text NOT NULL,
	`contents` text NOT NULL,
	FOREIGN KEY (`scheduled_id`) REFERENCES `mail_scheduled`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`draft_id`) REFERENCES `mail_drafts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mail_forwards_scheduled_id_unique` ON `mail_forwards` (`scheduled_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `mail_forwards_draft_id_unique` ON `mail_forwards` (`draft_id`);--> statement-breakpoint
ALTER TABLE `mail_scheduled` ADD `held_for` text;