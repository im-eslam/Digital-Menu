ALTER TABLE "reviews" RENAME COLUMN "client_slug" TO "client_id";--> statement-breakpoint
ALTER TABLE "reviews" DROP CONSTRAINT "reviews_client_slug_clients_id_fk";
--> statement-breakpoint
DROP INDEX "ix_reviews_client_created";--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "ix_reviews_client_created" ON "reviews" USING btree ("client_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);