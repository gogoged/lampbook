ALTER TABLE `bookings` ADD COLUMN `startTime` varchar(5);
--> statement-breakpoint
ALTER TABLE `bookings` ADD COLUMN `endTime` varchar(5);
--> statement-breakpoint
UPDATE `bookings` SET
	`startTime` = CASE `slotCode`
		WHEN 'AM1' THEN '08:00'
		WHEN 'AM2' THEN '10:00'
		WHEN 'PM1' THEN '13:00'
		WHEN 'PM2' THEN '15:00'
		WHEN 'EV' THEN '18:00'
		ELSE '08:00'
	END,
	`endTime` = CASE `slotCode`
		WHEN 'AM1' THEN '10:00'
		WHEN 'AM2' THEN '12:00'
		WHEN 'PM1' THEN '15:00'
		WHEN 'PM2' THEN '17:00'
		WHEN 'EV' THEN '20:00'
		ELSE '09:00'
	END;
--> statement-breakpoint
ALTER TABLE `bookings` MODIFY COLUMN `startTime` varchar(5) NOT NULL;
--> statement-breakpoint
ALTER TABLE `bookings` MODIFY COLUMN `endTime` varchar(5) NOT NULL;
--> statement-breakpoint
DROP INDEX `uniq_bookings_date_slot` ON `bookings`;
--> statement-breakpoint
CREATE INDEX `idx_bookings_date_start` ON `bookings` (`bookingDate`, `startTime`);
--> statement-breakpoint
ALTER TABLE `bookings` DROP COLUMN `slotCode`;
