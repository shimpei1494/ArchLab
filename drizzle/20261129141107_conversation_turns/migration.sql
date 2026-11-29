CREATE TABLE `conversation_turns` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`revision_id` integer NOT NULL,
	`question` text NOT NULL,
	`answer` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `fk_conversation_turns_revision_id_revisions_id_fk` FOREIGN KEY (`revision_id`) REFERENCES `revisions`(`id`)
);
--> statement-breakpoint
CREATE INDEX `conversation_turns_revision_idx` ON `conversation_turns` (`revision_id`);