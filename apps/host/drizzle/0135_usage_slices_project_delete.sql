-- Custom SQL migration file, put your code below! --
-- Written by hand: drizzle-kit does not track triggers. Deleting a project
-- sets `project_id` to null on its usage entries (foreign key), so the
-- sums that kept its id no longer matched them: deleting an imported
-- duplicate later took tokens out of the "no project" sums and left the
-- project's in place. The trigger moves a deleted project's sums to no
-- project, as its entries now are (see usage_slices in usage-schema.ts).
CREATE TRIGGER `usage_slices_project_delete` BEFORE DELETE ON `projects` BEGIN
	INSERT INTO `usage_slices` (`start`, `source`, `tool`, `model`, `project`, `account`, `input`, `cache_read`, `cache_write`, `output`, `reasoning`, `cost_usd`, `with_cost`, `turns`)
	SELECT `start`, `source`, `tool`, `model`, '', `account`, `input`, `cache_read`, `cache_write`, `output`, `reasoning`, `cost_usd`, `with_cost`, `turns` FROM `usage_slices` WHERE `project` = old.`id`
	ON CONFLICT (`start`, `source`, `tool`, `model`, `project`, `account`) DO UPDATE SET
		`input` = `input` + excluded.`input`,
		`cache_read` = `cache_read` + excluded.`cache_read`,
		`cache_write` = `cache_write` + excluded.`cache_write`,
		`output` = `output` + excluded.`output`,
		`reasoning` = `reasoning` + excluded.`reasoning`,
		`cost_usd` = CASE WHEN excluded.`cost_usd` IS NULL THEN `cost_usd` ELSE coalesce(`cost_usd`, 0) + excluded.`cost_usd` END,
		`with_cost` = `with_cost` + excluded.`with_cost`,
		`turns` = `turns` + excluded.`turns`;
	DELETE FROM `usage_slices` WHERE `project` = old.`id`;
	INSERT INTO `usage_session_slices` (`start`, `source`, `tool`, `model`, `project`, `account`, `input`, `cache_read`, `cache_write`, `output`, `reasoning`, `cost_usd`, `with_cost`, `turns`, `session`)
	SELECT `start`, `source`, `tool`, `model`, '', `account`, `input`, `cache_read`, `cache_write`, `output`, `reasoning`, `cost_usd`, `with_cost`, `turns`, `session` FROM `usage_session_slices` WHERE `project` = old.`id`
	ON CONFLICT (`start`, `source`, `tool`, `session`, `model`, `project`, `account`) DO UPDATE SET
		`input` = `input` + excluded.`input`,
		`cache_read` = `cache_read` + excluded.`cache_read`,
		`cache_write` = `cache_write` + excluded.`cache_write`,
		`output` = `output` + excluded.`output`,
		`reasoning` = `reasoning` + excluded.`reasoning`,
		`cost_usd` = CASE WHEN excluded.`cost_usd` IS NULL THEN `cost_usd` ELSE coalesce(`cost_usd`, 0) + excluded.`cost_usd` END,
		`with_cost` = `with_cost` + excluded.`with_cost`,
		`turns` = `turns` + excluded.`turns`;
	DELETE FROM `usage_session_slices` WHERE `project` = old.`id`;
END;
--> statement-breakpoint
-- Sums that already drifted are put right from the entries: every quarter
-- again, and the sessions of imported use (their key is always in the
-- entries). A session of an agent run or a chat may be deleted and still
-- counts, so its sums stay as they are, with a deleted project's moved to
-- no project.
DELETE FROM `usage_slices`;
--> statement-breakpoint
INSERT INTO `usage_slices` (`start`, `source`, `tool`, `model`, `project`, `account`, `input`, `cache_read`, `cache_write`, `output`, `reasoning`, `cost_usd`, `with_cost`, `turns`)
SELECT substr(usage_entries.at,1,14) || printf('%02d', (cast(substr(usage_entries.at,15,2) as integer) / 15) * 15) || ':00.000Z', `source`, `tool`, coalesce(`model`, ''), coalesce(`project_id`, ''), coalesce(`connection`, ''), sum(`input`), sum(`cache_read`), sum(`cache_write`), sum(`output`), sum(`reasoning`), sum(`cost_usd`), count(`cost_usd`), count(*)
FROM `usage_entries` GROUP BY 1, 2, 3, 4, 5, 6;
--> statement-breakpoint
DELETE FROM `usage_session_slices` WHERE `source` = 'outside';
--> statement-breakpoint
INSERT INTO `usage_session_slices` (`start`, `source`, `tool`, `model`, `project`, `account`, `input`, `cache_read`, `cache_write`, `output`, `reasoning`, `cost_usd`, `with_cost`, `turns`, `session`)
SELECT substr(usage_entries.at,1,14) || printf('%02d', (cast(substr(usage_entries.at,15,2) as integer) / 15) * 15) || ':00.000Z', `source`, `tool`, coalesce(`model`, ''), coalesce(`project_id`, ''), coalesce(`connection`, ''), sum(`input`), sum(`cache_read`), sum(`cache_write`), sum(`output`), sum(`reasoning`), sum(`cost_usd`), count(`cost_usd`), count(*), coalesce('run:' || usage_entries.run_id, 'conversation:' || usage_entries.conversation_id, 'session:' || usage_entries.session_id)
FROM `usage_entries` WHERE `source` = 'outside' AND coalesce('run:' || usage_entries.run_id, 'conversation:' || usage_entries.conversation_id, 'session:' || usage_entries.session_id) IS NOT NULL GROUP BY 1, 2, 3, 4, 5, 6, 15;
--> statement-breakpoint
INSERT INTO `usage_session_slices` (`start`, `source`, `tool`, `model`, `project`, `account`, `input`, `cache_read`, `cache_write`, `output`, `reasoning`, `cost_usd`, `with_cost`, `turns`, `session`)
SELECT `start`, `source`, `tool`, `model`, '', `account`, `input`, `cache_read`, `cache_write`, `output`, `reasoning`, `cost_usd`, `with_cost`, `turns`, `session`
FROM `usage_session_slices` WHERE `project` != '' AND `project` NOT IN (SELECT `id` FROM `projects`)
ON CONFLICT (`start`, `source`, `tool`, `session`, `model`, `project`, `account`) DO UPDATE SET
		`input` = `input` + excluded.`input`,
		`cache_read` = `cache_read` + excluded.`cache_read`,
		`cache_write` = `cache_write` + excluded.`cache_write`,
		`output` = `output` + excluded.`output`,
		`reasoning` = `reasoning` + excluded.`reasoning`,
		`cost_usd` = CASE WHEN excluded.`cost_usd` IS NULL THEN `cost_usd` ELSE coalesce(`cost_usd`, 0) + excluded.`cost_usd` END,
		`with_cost` = `with_cost` + excluded.`with_cost`,
		`turns` = `turns` + excluded.`turns`;
--> statement-breakpoint
DELETE FROM `usage_session_slices` WHERE `project` != '' AND `project` NOT IN (SELECT `id` FROM `projects`);
