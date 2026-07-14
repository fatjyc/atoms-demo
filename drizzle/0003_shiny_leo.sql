ALTER TABLE `runs` ADD `base_snapshot_id` text;--> statement-breakpoint
ALTER TABLE `snapshots` ADD `source_type` text DEFAULT 'generation' NOT NULL;--> statement-breakpoint
ALTER TABLE `snapshots` ADD `restored_from_snapshot_id` text;