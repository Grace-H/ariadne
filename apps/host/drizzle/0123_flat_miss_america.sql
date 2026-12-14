CREATE TABLE `task_plans` (
	`day` text NOT NULL,
	`task_id` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`day`, `task_id`)
);
--> statement-breakpoint
CREATE INDEX `task_plans_task` ON `task_plans` (`task_id`);