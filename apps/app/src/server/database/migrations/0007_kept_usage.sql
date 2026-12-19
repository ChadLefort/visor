CREATE TABLE `durable_kept_usage` (
	`chat_key` text NOT NULL,
	`day` text NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`title` text NOT NULL,
	`project` text,
	`cost` real NOT NULL,
	`input` integer NOT NULL,
	`output` integer NOT NULL,
	`cache_read` integer NOT NULL,
	`cache_write` integer NOT NULL,
	PRIMARY KEY(`chat_key`, `day`, `provider`, `model`)
);
--> statement-breakpoint
CREATE INDEX `durable_kept_usage_day` ON `durable_kept_usage` (`day`);