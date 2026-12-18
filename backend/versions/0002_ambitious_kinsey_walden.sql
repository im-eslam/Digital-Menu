ALTER TABLE "clients" DROP CONSTRAINT "clients_slug_unique";--> statement-breakpoint
ALTER TABLE "admin_users" DROP CONSTRAINT "admin_users_client_id_clients_id_fk";
--> statement-breakpoint
DROP INDEX "ix_admin_users_username_active";--> statement-breakpoint
DROP INDEX "ix_reviews_created_active";--> statement-breakpoint
ALTER TABLE "clients" DROP COLUMN "id";--> statement-breakpoint
ALTER TABLE "admin_users" DROP COLUMN "client_id";--> statement-breakpoint
ALTER TABLE "clients" ADD PRIMARY KEY ("slug");--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN "client_slug" varchar(50);--> statement-breakpoint
ALTER TABLE "reviews" ADD COLUMN "client_slug" varchar(50) NOT NULL;--> statement-breakpoint
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_client_slug_clients_slug_fk" FOREIGN KEY ("client_slug") REFERENCES "public"."clients"("slug") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_client_slug_clients_slug_fk" FOREIGN KEY ("client_slug") REFERENCES "public"."clients"("slug") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "ix_admin_users_single_master_active" ON "admin_users" USING btree ((1)) WHERE "admin_users"."deleted_at" IS NULL AND "admin_users"."client_slug" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ix_admin_users_username_active" ON "admin_users" USING btree ("client_slug","username") WHERE "admin_users"."deleted_at" IS NULL AND "admin_users"."client_slug" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "ix_reviews_created_active" ON "reviews" USING btree ("client_slug","created_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "reviews"."deleted_at" IS NULL;