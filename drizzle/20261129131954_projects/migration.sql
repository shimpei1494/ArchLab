CREATE TABLE `projects` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `name` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `projects` (`id`, `name`) VALUES (1, '東京リージョンの基本構成');
--> statement-breakpoint
CREATE TABLE `new_revisions` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `project_id` integer NOT NULL REFERENCES `projects`(`id`),
  `parent_id` integer REFERENCES `new_revisions`(`id`),
  `architecture` text NOT NULL,
  `created_at` text NOT NULL,
  `description` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `new_revisions` (`id`, `project_id`, `parent_id`, `architecture`, `created_at`, `description`)
SELECT `id`, 1, `parent_id`, `architecture`, `created_at`, `description` FROM `revisions`;
--> statement-breakpoint
DROP TABLE `revisions`;
--> statement-breakpoint
ALTER TABLE `new_revisions` RENAME TO `revisions`;
--> statement-breakpoint
CREATE INDEX `revisions_project_idx` ON `revisions` (`project_id`, `id`);
