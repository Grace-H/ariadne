CREATE TABLE `cloud_consents` (
	`project_id` text NOT NULL,
	`harness` text NOT NULL,
	`version` integer NOT NULL,
	`sources` text NOT NULL,
	PRIMARY KEY(`project_id`, `harness`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
