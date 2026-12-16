CREATE TABLE `repository_clones` (
	`id` text PRIMARY KEY NOT NULL,
	`record` text NOT NULL,
	`staging` text,
	`setup` integer DEFAULT false NOT NULL
);
