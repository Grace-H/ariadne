ALTER TABLE `projects` ADD `sidebar_views` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `projects` ADD `sidebar_tiles` integer DEFAULT false NOT NULL;