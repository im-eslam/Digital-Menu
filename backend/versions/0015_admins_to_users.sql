DROP TABLE "admins" CASCADE;--> statement-breakpoint
CREATE TABLE "users" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "users_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"client_id" varchar(50),
	"username" varchar(50) NOT NULL,
	"password_hash" varchar(255) NOT NULL,
	"language" varchar(2) DEFAULT 'en' NOT NULL,
	"is_master" boolean DEFAULT false NOT NULL,
	"permissions" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "ck_users_language" CHECK ("users"."language" IN ('en', 'ar')),
	CONSTRAINT "ck_users_master_matches_client" CHECK ("users"."is_master" = ("users"."client_id" IS NULL)),
	CONSTRAINT "ck_users_permissions_shape" CHECK ("users"."is_master" OR "users"."permissions" BETWEEN 0 AND 15)
);
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "ix_users_username_per_client" ON "users" USING btree ("client_id","username") WHERE "users"."client_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ix_users_single_master" ON "users" USING btree ((1)) WHERE "users"."is_master";
