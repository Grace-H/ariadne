CREATE TABLE `project_updates` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` text NOT NULL,
	`status` text NOT NULL,
	`note` text,
	`actor` text NOT NULL,
	`at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `project_updates_time` ON `project_updates` (`project_id`,`at`,`id`);--> statement-breakpoint
ALTER TABLE `projects` ADD `goal` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `projects` ADD `status` text;--> statement-breakpoint
ALTER TABLE `projects` ADD `status_id` integer;