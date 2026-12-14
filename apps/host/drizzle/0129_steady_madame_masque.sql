CREATE TABLE `calendar_series` (
	`calendar_id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`first` text NOT NULL,
	`until` text NOT NULL,
	`covered` text NOT NULL,
	FOREIGN KEY (`calendar_id`) REFERENCES `calendars`(`id`) ON UPDATE no action ON DELETE cascade
);
