CREATE TABLE `durable_local_device` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`identity` text NOT NULL,
	`key_hash` text NOT NULL,
	`enabled` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `durable_auth_user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "durable_local_device_enabled" CHECK(enabled IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE `durable_session_context` (
	`session_id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`device_id` text,
	FOREIGN KEY (`session_id`) REFERENCES `durable_auth_session`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`device_id`) REFERENCES `durable_local_device`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "durable_session_context_source" CHECK(source IN ('password', 'trusted-local')),
	CONSTRAINT "durable_session_context_device" CHECK((source = 'password' AND device_id IS NULL) OR (source = 'trusted-local' AND device_id IS NOT NULL))
);
