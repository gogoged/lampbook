CREATE TABLE `bookings` (
	`id` int AUTO_INCREMENT NOT NULL,
	`bookingDate` varchar(10) NOT NULL,
	`slotCode` varchar(8) NOT NULL,
	`subject` varchar(200) NOT NULL,
	`booker` varchar(60) NOT NULL,
	`attendees` int,
	`notes` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `bookings_id` PRIMARY KEY(`id`),
	CONSTRAINT `uniq_bookings_date_slot` UNIQUE(`bookingDate`,`slotCode`)
);
