ALTER TABLE "admin_users" RENAME TO "admins";--> statement-breakpoint
ALTER TABLE "admins" RENAME CONSTRAINT "admin_users_pkey" TO "admins_pkey";--> statement-breakpoint
ALTER SEQUENCE "admin_users_id_seq" RENAME TO "admins_id_seq";--> statement-breakpoint
ALTER TABLE "admins" RENAME CONSTRAINT "admin_users_client_id_clients_id_fk" TO "admins_client_id_clients_id_fk";--> statement-breakpoint
ALTER TABLE "admins" RENAME CONSTRAINT "ck_admin_users_language" TO "ck_admins_language";--> statement-breakpoint
DROP INDEX "ix_admin_users_single_admin_active_per_client";--> statement-breakpoint
DROP INDEX "ix_admin_users_single_master_active";--> statement-breakpoint
DELETE FROM "admins" WHERE "deleted_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "admins" DROP COLUMN "deleted_at";--> statement-breakpoint
CREATE UNIQUE INDEX "ix_admins_single_per_client" ON "admins" USING btree ("client_id") WHERE "admins"."client_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ix_admins_single_master" ON "admins" USING btree ((1)) WHERE "admins"."client_id" IS NULL;
