ALTER TABLE "clients" ADD COLUMN "path" varchar(50) NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ix_clients_path" ON "clients" USING btree ("path");