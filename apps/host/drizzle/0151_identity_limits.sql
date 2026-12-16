ALTER TABLE `identities` ADD `limit_policy` text DEFAULT 'wait' NOT NULL;--> statement-breakpoint
ALTER TABLE `identities` ADD `limit_order` text;