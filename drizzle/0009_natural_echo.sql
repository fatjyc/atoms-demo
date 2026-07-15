CREATE TABLE `demo_credit_accounts` (
	`workspace_id` text PRIMARY KEY NOT NULL,
	`granted_credits` integer NOT NULL,
	`consumed_credits` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "demo_credit_accounts_granted_nonnegative" CHECK("demo_credit_accounts"."granted_credits" >= 0),
	CONSTRAINT "demo_credit_accounts_consumed_valid" CHECK("demo_credit_accounts"."consumed_credits" >= 0 and "demo_credit_accounts"."consumed_credits" <= "demo_credit_accounts"."granted_credits")
);
--> statement-breakpoint
CREATE TABLE `demo_usage_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`run_id` text NOT NULL,
	`mode` text NOT NULL,
	`event_type` text NOT NULL,
	`credits` integer NOT NULL,
	`utc_day` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "demo_usage_ledger_credits_positive" CHECK("demo_usage_ledger"."credits" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `demo_usage_ledger_run_event_idx` ON `demo_usage_ledger` (`run_id`,`event_type`);--> statement-breakpoint
CREATE INDEX `demo_usage_ledger_workspace_created_idx` ON `demo_usage_ledger` (`workspace_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `demo_usage_ledger_utc_day_idx` ON `demo_usage_ledger` (`utc_day`,`event_type`);--> statement-breakpoint
CREATE TABLE `rate_limit_buckets` (
	`action` text NOT NULL,
	`source_hash` text NOT NULL,
	`window_started_at` integer NOT NULL,
	`request_count` integer DEFAULT 0 NOT NULL,
	`expires_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`action`, `source_hash`, `window_started_at`),
	CONSTRAINT "rate_limit_buckets_count_positive" CHECK("rate_limit_buckets"."request_count" >= 0)
);
--> statement-breakpoint
CREATE INDEX `rate_limit_buckets_expiry_idx` ON `rate_limit_buckets` (`expires_at`);