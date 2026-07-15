CREATE TABLE `agent_activities` (
	`id` text PRIMARY KEY NOT NULL,
	`conversation_id` text NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text,
	`task_id` text,
	`message_id` text,
	`sequence` integer NOT NULL,
	`activity_type` text NOT NULL,
	`agent_role` text,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`payload_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`conversation_id`) REFERENCES `project_conversations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `agent_tasks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`message_id`) REFERENCES `project_messages`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_activities_conversation_sequence_idx` ON `agent_activities` (`conversation_id`,`sequence`);--> statement-breakpoint
CREATE INDEX `agent_activities_project_created_idx` ON `agent_activities` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `agent_activities_run_idx` ON `agent_activities` (`run_id`,`sequence`);--> statement-breakpoint
CREATE INDEX `agent_activities_task_idx` ON `agent_activities` (`task_id`);--> statement-breakpoint
CREATE TABLE `agent_task_dependencies` (
	`task_id` text NOT NULL,
	`depends_on_task_id` text NOT NULL,
	PRIMARY KEY(`task_id`, `depends_on_task_id`),
	FOREIGN KEY (`task_id`) REFERENCES `agent_tasks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`depends_on_task_id`) REFERENCES `agent_tasks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `agent_task_dependencies_parent_idx` ON `agent_task_dependencies` (`depends_on_task_id`);--> statement-breakpoint
CREATE TABLE `agent_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`conversation_id` text NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text NOT NULL,
	`plan_id` text,
	`run_step_id` text,
	`source_message_id` text,
	`sequence` integer NOT NULL,
	`role` text NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`expected_artifact` text,
	`completion_criteria_json` text DEFAULT '[]' NOT NULL,
	`status` text NOT NULL,
	`summary` text,
	`error_message` text,
	`started_at` integer,
	`finished_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`conversation_id`) REFERENCES `project_conversations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `team_plans`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`run_step_id`) REFERENCES `run_steps`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`source_message_id`) REFERENCES `project_messages`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_tasks_run_sequence_idx` ON `agent_tasks` (`run_id`,`sequence`);--> statement-breakpoint
CREATE INDEX `agent_tasks_project_status_idx` ON `agent_tasks` (`project_id`,`status`);--> statement-breakpoint
CREATE INDEX `agent_tasks_conversation_idx` ON `agent_tasks` (`conversation_id`,`sequence`);--> statement-breakpoint
CREATE INDEX `agent_tasks_run_step_idx` ON `agent_tasks` (`run_step_id`);--> statement-breakpoint
CREATE TABLE `project_conversations` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`workspace_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_conversations_project_idx` ON `project_conversations` (`project_id`);--> statement-breakpoint
CREATE INDEX `project_conversations_workspace_updated_idx` ON `project_conversations` (`workspace_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `project_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`conversation_id` text NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text,
	`sequence` integer NOT NULL,
	`sender_type` text NOT NULL,
	`agent_role` text,
	`message_type` text DEFAULT 'text' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`content` text NOT NULL,
	`mentions_json` text DEFAULT '[]' NOT NULL,
	`metadata_json` text DEFAULT '{}' NOT NULL,
	`idempotency_key` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`conversation_id`) REFERENCES `project_conversations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_messages_conversation_sequence_idx` ON `project_messages` (`conversation_id`,`sequence`);--> statement-breakpoint
CREATE UNIQUE INDEX `project_messages_project_idempotency_idx` ON `project_messages` (`project_id`,`idempotency_key`) WHERE "project_messages"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX `project_messages_project_created_idx` ON `project_messages` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `project_messages_run_idx` ON `project_messages` (`run_id`);--> statement-breakpoint
CREATE TABLE `team_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`conversation_id` text NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text NOT NULL,
	`source_message_id` text NOT NULL,
	`supersedes_plan_id` text,
	`version` integer NOT NULL,
	`status` text NOT NULL,
	`goal` text NOT NULL,
	`summary` text NOT NULL,
	`plan_json` text NOT NULL,
	`approved_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`conversation_id`) REFERENCES `project_conversations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_message_id`) REFERENCES `project_messages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `team_plans_run_version_idx` ON `team_plans` (`run_id`,`version`);--> statement-breakpoint
CREATE UNIQUE INDEX `team_plans_run_active_idx` ON `team_plans` (`run_id`) WHERE "team_plans"."status" in ('draft', 'awaiting_approval', 'approved');--> statement-breakpoint
CREATE INDEX `team_plans_project_created_idx` ON `team_plans` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `team_plans_conversation_idx` ON `team_plans` (`conversation_id`);