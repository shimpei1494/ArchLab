CREATE TABLE `analyses` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`project_id` integer NOT NULL,
	`data` text NOT NULL,
	CONSTRAINT `fk_analyses_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`)
);
--> statement-breakpoint
CREATE TABLE `repositories` (
	`project_id` integer PRIMARY KEY,
	`root` text NOT NULL,
	CONSTRAINT `fk_repositories_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`)
);
--> statement-breakpoint
ALTER TABLE `conversation_turns` ADD `trace` text;--> statement-breakpoint
ALTER TABLE `conversation_turns` ADD `analysis_id` text;--> statement-breakpoint
CREATE INDEX `analyses_project_idx` ON `analyses` (`project_id`,`id`);