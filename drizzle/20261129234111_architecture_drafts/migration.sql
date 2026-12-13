CREATE TABLE `architecture_drafts` (
	`project_id` integer PRIMARY KEY,
	`base_revision_id` integer NOT NULL,
	`version` text NOT NULL,
	`architecture` text NOT NULL,
	CONSTRAINT `fk_architecture_drafts_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`),
	CONSTRAINT `fk_architecture_drafts_base_revision_id_revisions_id_fk` FOREIGN KEY (`base_revision_id`) REFERENCES `revisions`(`id`)
);
--> statement-breakpoint
ALTER TABLE `conversation_turns` ADD `draft_version` text;