-- Revisit only tasks whose existing vectors may be missing discussion.
UPDATE semantic_items SET stale = 1
WHERE kind = 'task' AND item_id IN (
  SELECT task_id FROM task_comments WHERE state IS NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER task_comments_meaning_insert AFTER INSERT ON task_comments BEGIN
  UPDATE semantic_items SET stale = 1 WHERE kind = 'task' AND item_id = new.task_id;
END;
--> statement-breakpoint
-- Deleting and restoring a comment also change its state.
CREATE TRIGGER task_comments_meaning_update AFTER UPDATE OF state ON task_comments BEGIN
  UPDATE semantic_items SET stale = 1 WHERE kind = 'task' AND item_id = new.task_id;
END;
