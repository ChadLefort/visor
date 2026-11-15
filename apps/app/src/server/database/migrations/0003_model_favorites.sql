CREATE TABLE `durable_model_visibility` (
	`singleton` integer PRIMARY KEY NOT NULL,
	`chosen` text NOT NULL,
	CONSTRAINT "durable_model_visibility_singleton" CHECK(singleton = 1)
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_durable_model_favorite` (
	`reference` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
-- Favorites were kept per profile, as stars and unstars laid over the Pi extension's own list. A
-- model starred in either profile stays a favorite; an unstar only hid a star from that list, which
-- Visor no longer reads, so it has nothing left to undo.
INSERT INTO `__new_durable_model_favorite`("reference") SELECT DISTINCT "reference" FROM `durable_model_favorite` WHERE "favorite" = 1;--> statement-breakpoint
DROP TABLE `durable_model_favorite`;--> statement-breakpoint
ALTER TABLE `__new_durable_model_favorite` RENAME TO `durable_model_favorite`;--> statement-breakpoint
PRAGMA foreign_keys=ON;