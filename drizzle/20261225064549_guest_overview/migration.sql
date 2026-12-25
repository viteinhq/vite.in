ALTER TABLE "response" ADD COLUMN "added_by_host" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "response" ADD COLUMN "changed_by_host_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "response" ADD COLUMN "entry_key" uuid;--> statement-breakpoint
ALTER TABLE "response" ALTER COLUMN "edit_token_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "response" ADD CONSTRAINT "response_event_id_entry_key_unique" UNIQUE("event_id","entry_key");--> statement-breakpoint
ALTER TABLE "response" ADD CONSTRAINT "response_origin_check" CHECK ("added_by_host" or ("edit_token_hash" is not null and "entry_key" is null));