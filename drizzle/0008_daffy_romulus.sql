ALTER TABLE `agent_tasks` ADD `provider` text;--> statement-breakpoint
ALTER TABLE `agent_tasks` ADD `model` text;--> statement-breakpoint
ALTER TABLE `agent_tasks` ADD `input_tokens` integer;--> statement-breakpoint
ALTER TABLE `agent_tasks` ADD `output_tokens` integer;--> statement-breakpoint
ALTER TABLE `agent_tasks` ADD `duration_ms` integer;