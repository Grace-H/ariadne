CREATE TABLE `queued_run_pictures` (
	`run_id` text PRIMARY KEY NOT NULL,
	`pictures` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `agent_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
