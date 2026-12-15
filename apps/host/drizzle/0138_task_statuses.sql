CREATE TABLE `task_statuses` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`kind` text NOT NULL,
	`position` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `task_statuses_project` ON `task_statuses` (`project_id`);--> statement-breakpoint
ALTER TABLE `tasks` ADD `status_id` text REFERENCES task_statuses(id) ON DELETE set null;--> statement-breakpoint
CREATE INDEX `tasks_status_id` ON `tasks` (`status_id`);