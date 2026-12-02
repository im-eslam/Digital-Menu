DROP INDEX "ix_admin_users_username_active";--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN "client_id" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ix_admin_users_username_active" ON "admin_users" USING btree ("client_id","username") WHERE "admin_users"."deleted_at" IS NULL;--> statement-breakpoint
ALTER TABLE "admin_users" ADD CONSTRAINT "ck_admin_users_language" CHECK ("admin_users"."language" IN ('en', 'ar'));