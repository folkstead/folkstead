CREATE TABLE `virtue_crew_import_message` (
	`community_id` text NOT NULL,
	`source_id` integer NOT NULL,
	`message_id` text NOT NULL,
	`feed` text,
	`conversation_id` text,
	PRIMARY KEY(`community_id`, `source_id`),
	FOREIGN KEY (`community_id`,`feed`,`message_id`) REFERENCES `chat_message`(`community_id`,`feed`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`community_id`,`conversation_id`,`message_id`) REFERENCES `direct_message`(`community_id`,`conversation_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "virtue_crew_import_message_source" CHECK("virtue_crew_import_message"."source_id" > 0),
	CONSTRAINT "virtue_crew_import_message_scope" CHECK(("virtue_crew_import_message"."feed" is null and "virtue_crew_import_message"."conversation_id" is not null)
    or ("virtue_crew_import_message"."feed" is not null and "virtue_crew_import_message"."conversation_id" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `virtue_crew_import_message_message_id_unique` ON `virtue_crew_import_message` (`message_id`);