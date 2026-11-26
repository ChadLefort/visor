CREATE TABLE `durable_auth_passkey` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text,
	`public_key` text NOT NULL,
	`user_id` text NOT NULL,
	`credential_id` text NOT NULL,
	`counter` integer NOT NULL,
	`device_type` text NOT NULL,
	`backed_up` integer NOT NULL,
	`transports` text,
	`created_at` integer,
	`aaguid` text,
	FOREIGN KEY (`user_id`) REFERENCES `durable_auth_user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `durable_auth_passkey_credential_id_unique` ON `durable_auth_passkey` (`credential_id`);--> statement-breakpoint
CREATE INDEX `durable_passkey_user` ON `durable_auth_passkey` (`user_id`);--> statement-breakpoint
CREATE TABLE `durable_auth_two_factor` (
	`id` text PRIMARY KEY NOT NULL,
	`secret` text NOT NULL,
	`backup_codes` text NOT NULL,
	`user_id` text NOT NULL,
	`verified` integer DEFAULT true NOT NULL,
	`failed_verification_count` integer DEFAULT 0 NOT NULL,
	`locked_until` integer,
	FOREIGN KEY (`user_id`) REFERENCES `durable_auth_user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `durable_two_factor_secret` ON `durable_auth_two_factor` (`secret`);--> statement-breakpoint
CREATE INDEX `durable_two_factor_user` ON `durable_auth_two_factor` (`user_id`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_durable_session_context` (
	`session_id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`device_id` text,
	FOREIGN KEY (`session_id`) REFERENCES `durable_auth_session`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`device_id`) REFERENCES `durable_local_device`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "durable_session_context_source" CHECK(source IN ('password', 'passkey', 'oidc', 'trusted-local')),
	CONSTRAINT "durable_session_context_device" CHECK((source = 'trusted-local' AND device_id IS NOT NULL) OR (source <> 'trusted-local' AND device_id IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_durable_session_context`("session_id", "source", "device_id") SELECT "session_id", "source", "device_id" FROM `durable_session_context`;--> statement-breakpoint
DROP TABLE `durable_session_context`;--> statement-breakpoint
ALTER TABLE `__new_durable_session_context` RENAME TO `durable_session_context`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `durable_auth_user` ADD `two_factor_enabled` integer DEFAULT false;