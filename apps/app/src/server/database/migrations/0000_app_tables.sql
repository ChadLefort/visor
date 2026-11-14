CREATE TABLE `durable_auth_account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `durable_auth_user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `durable_account_user` ON `durable_auth_account` (`user_id`);--> statement-breakpoint
CREATE TABLE `durable_model_favorite` (
	`profile` text NOT NULL,
	`reference` text NOT NULL,
	`favorite` integer NOT NULL,
	PRIMARY KEY(`profile`, `reference`),
	CONSTRAINT "durable_model_favorite_profile" CHECK(profile IN ('personal', 'work'))
);
--> statement-breakpoint
CREATE TABLE `durable_owner` (
	`singleton` integer PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `durable_auth_user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "durable_owner_singleton" CHECK(singleton = 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `durable_owner_user_id_unique` ON `durable_owner` (`user_id`);--> statement-breakpoint
CREATE TABLE `durable_secret` (
	`name` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `durable_auth_session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `durable_auth_user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `durable_auth_session_token_unique` ON `durable_auth_session` (`token`);--> statement-breakpoint
CREATE INDEX `durable_session_user` ON `durable_auth_session` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `durable_session_id_user` ON `durable_auth_session` (`id`,`user_id`);--> statement-breakpoint
CREATE TABLE `durable_settings` (
	`singleton` integer PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`value` text NOT NULL,
	CONSTRAINT "durable_settings_singleton" CHECK(singleton = 1)
);
--> statement-breakpoint
CREATE TABLE `durable_auth_user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer NOT NULL,
	`image` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`username` text,
	`display_username` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `durable_auth_user_email_unique` ON `durable_auth_user` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `durable_auth_user_username_unique` ON `durable_auth_user` (`username`);--> statement-breakpoint
CREATE TABLE `durable_auth_verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `durable_verification_identifier` ON `durable_auth_verification` (`identifier`);