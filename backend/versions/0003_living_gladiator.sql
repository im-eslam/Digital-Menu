DROP INDEX "ix_reviews_created_active";--> statement-breakpoint
CREATE INDEX "ix_reviews_client_created" ON "reviews" USING btree ("client_slug","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "reviews" DROP COLUMN "deleted_at";--> statement-breakpoint
ALTER TABLE "reviews" DROP COLUMN "updated_at";