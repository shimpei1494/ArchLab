CREATE TABLE `form_generations` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`revision_id` integer NOT NULL,
	`source` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `fk_form_generations_revision_id_revisions_id_fk` FOREIGN KEY (`revision_id`) REFERENCES `revisions`(`id`)
);
--> statement-breakpoint
CREATE INDEX `form_generations_revision_idx` ON `form_generations` (`revision_id`);