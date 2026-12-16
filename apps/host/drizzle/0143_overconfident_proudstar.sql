CREATE TABLE `repository_branch_starts` (
	`project_id` text NOT NULL,
	`root` text NOT NULL,
	`start` text NOT NULL,
	PRIMARY KEY(`project_id`, `root`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
