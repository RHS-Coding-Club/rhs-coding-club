CREATE TABLE `upload` (
	`key` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `upload_user_idx` ON `upload` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `upload_created_idx` ON `upload` (`created_at`);--> statement-breakpoint
ALTER TABLE `newsletter_subscriber` ADD `confirmed_at` integer;--> statement-breakpoint
-- Everyone already on the list subscribed before confirmation existed; keep them.
UPDATE `newsletter_subscriber` SET `confirmed_at` = `subscribed_at` WHERE `confirmed_at` IS NULL;
