ALTER TABLE "event" ADD COLUMN "previous_details" jsonb;--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "details_changed_at" timestamp(3) with time zone;--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "rescheduled_at" timestamp(3) with time zone;--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "reinstated_at" timestamp(3) with time zone;--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "cancel_message" varchar(500);--> statement-breakpoint
ALTER TABLE "response" ADD COLUMN "confirmed_at" timestamp(3) with time zone DEFAULT now() NOT NULL;