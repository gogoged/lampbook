ALTER TABLE `bookings` ADD COLUMN `bookerEmail` varchar(320);
--> statement-breakpoint
ALTER TABLE `bookings` ADD COLUMN `status` enum('pending','approved','rejected') NOT NULL DEFAULT 'approved';
--> statement-breakpoint
ALTER TABLE `bookings` ADD COLUMN `approvedAt` timestamp;
--> statement-breakpoint
UPDATE `bookings` SET `status` = 'approved', `approvedAt` = `createdAt` WHERE `status` = 'approved';
