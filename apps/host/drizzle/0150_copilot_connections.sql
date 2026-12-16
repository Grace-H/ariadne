PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_ai_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`harness` text NOT NULL,
	`name` text NOT NULL,
	`folder` text,
	`created_at` text NOT NULL,
	CONSTRAINT "ai_connections_harness" CHECK("__new_ai_connections"."harness" in ('claude', 'codex', 'gemini', 'copilot'))
);
--> statement-breakpoint
INSERT INTO `__new_ai_connections`("id", "harness", "name", "folder", "created_at") SELECT "id", "harness", "name", "folder", "created_at" FROM `ai_connections`;--> statement-breakpoint
DROP TABLE `ai_connections`;--> statement-breakpoint
ALTER TABLE `__new_ai_connections` RENAME TO `ai_connections`;--> statement-breakpoint
PRAGMA foreign_keys=ON;