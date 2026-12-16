CREATE TABLE `repository_setup_results` (
	`project_id` text NOT NULL,
	`root` text NOT NULL,
	`command` text NOT NULL,
	`ok` integer NOT NULL,
	`output` text NOT NULL,
	`at` text NOT NULL,
	PRIMARY KEY(`project_id`, `root`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `projects` ADD `run_defaults` text;