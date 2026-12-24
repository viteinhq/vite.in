-- Nobody has recorded until now when a guest changed the answer. The first one counts.
UPDATE "response" SET "guest_status_at" = "created_at";
