CREATE TABLE `usage_session_counts` (
	`key` text PRIMARY KEY NOT NULL,
	`model` text,
	`at` text NOT NULL,
	`input` integer DEFAULT 0 NOT NULL,
	`cache_read` integer DEFAULT 0 NOT NULL,
	`cache_write` integer DEFAULT 0 NOT NULL,
	`output` integer DEFAULT 0 NOT NULL,
	`reasoning` integer DEFAULT 0 NOT NULL,
	`reported` integer DEFAULT true NOT NULL,
	`cost_usd` real,
	`unfinished_input` integer DEFAULT 0 NOT NULL,
	`unfinished_cache_read` integer DEFAULT 0 NOT NULL,
	`unfinished_cache_write` integer DEFAULT 0 NOT NULL,
	`unfinished_output` integer DEFAULT 0 NOT NULL,
	`unfinished_reasoning` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `usage_session_counts_at` ON `usage_session_counts` (`at`);