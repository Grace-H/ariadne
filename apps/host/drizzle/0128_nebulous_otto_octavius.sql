ALTER TABLE `calendar_alerts` ADD `snoozed_until` text;--> statement-breakpoint
ALTER TABLE `calendars` ADD `alert_minutes` integer;