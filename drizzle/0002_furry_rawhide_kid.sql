CREATE TABLE `dateLocks` (
	`id` int AUTO_INCREMENT NOT NULL,
	`lockDate` varchar(10) NOT NULL,
	`reason` varchar(120),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `dateLocks_id` PRIMARY KEY(`id`),
	CONSTRAINT `dateLocks_lockDate_unique` UNIQUE(`lockDate`)
);
