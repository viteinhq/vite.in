ALTER TABLE "event" ADD COLUMN "theme_variant" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "highlight" varchar(100);--> statement-breakpoint
ALTER TABLE "event" ALTER COLUMN "theme" SET DEFAULT 'plakat';