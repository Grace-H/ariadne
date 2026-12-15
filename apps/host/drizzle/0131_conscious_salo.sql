CREATE TABLE `page_reminders` (
	`page_id` text NOT NULL,
	`due` text NOT NULL,
	`taken` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`page_id`, `due`),
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `page_reminders_due` ON `page_reminders` (`taken`,`due`);