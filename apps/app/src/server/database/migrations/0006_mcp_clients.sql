CREATE TABLE `durable_mcp_client` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`token_hash` text NOT NULL,
	`tier` text NOT NULL,
	`conversation_id` integer,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	CONSTRAINT "durable_mcp_client_tier" CHECK(tier IN ('read', 'act', 'automation'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `durable_mcp_client_name_unique` ON `durable_mcp_client` (`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `durable_mcp_client_token_hash_unique` ON `durable_mcp_client` (`token_hash`);