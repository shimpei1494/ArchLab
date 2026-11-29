CREATE TABLE `revisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`parent_id` integer,
	`architecture` text NOT NULL,
	`created_at` text NOT NULL,
	`description` text NOT NULL,
	CONSTRAINT `fk_revisions_parent_id_revisions_id_fk` FOREIGN KEY (`parent_id`) REFERENCES `revisions`(`id`)
);
