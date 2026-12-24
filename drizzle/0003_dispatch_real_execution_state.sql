ALTER TABLE dispatches ADD COLUMN state TEXT NOT NULL DEFAULT 'manual';
--> statement-breakpoint
ALTER TABLE dispatches ADD COLUMN via TEXT NOT NULL DEFAULT 'direct';
--> statement-breakpoint
ALTER TABLE dispatches ADD COLUMN result TEXT;
--> statement-breakpoint
ALTER TABLE dispatches ADD COLUMN agent_task_id TEXT;
--> statement-breakpoint
ALTER TABLE dispatches ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE dispatches SET state = 'done' WHERE done = 1;
--> statement-breakpoint
UPDATE dispatches SET updated_at = created_at;
