CREATE TABLE `mail_unsubscribes` (
	`account` text NOT NULL,
	`key` text NOT NULL,
	`unsubscribed_at` text NOT NULL,
	PRIMARY KEY(`account`, `key`)
);
