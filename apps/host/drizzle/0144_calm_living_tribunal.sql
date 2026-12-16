CREATE TABLE `repository_setups` (
	`project_id` text NOT NULL,
	`root` text NOT NULL,
	`command` text,
	`copy` text NOT NULL,
	PRIMARY KEY(`project_id`, `root`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `agent_runs` ADD `setup` text;