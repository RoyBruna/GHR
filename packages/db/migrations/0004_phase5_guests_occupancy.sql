CREATE TYPE "public"."room_type" AS ENUM('SINGLE', 'DOUBLE', 'TWIN', 'TRIPLE', 'SUITE', 'FAMILY');
--> statement-breakpoint
CREATE TYPE "public"."room_status" AS ENUM('AVAILABLE', 'OCCUPIED', 'MAINTENANCE', 'RESERVED');
--> statement-breakpoint
CREATE TYPE "public"."reservation_status" AS ENUM('RESERVED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW');
--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('CASH', 'DEBIT', 'CREDIT', 'TRANSFER', 'OTHER');
--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('PAID', 'PENDING', 'PARTIAL');
--> statement-breakpoint
CREATE TYPE "public"."document_type" AS ENUM('DNI', 'PASSPORT', 'OTHER');
--> statement-breakpoint
CREATE TABLE "rooms" (
	"id" uuid PRIMARY KEY NOT NULL,
	"room_number" varchar(16) NOT NULL,
	"floor_or_wing" varchar(32) NOT NULL,
	"room_type" "room_type" NOT NULL,
	"max_capacity" smallint NOT NULL,
	"status" "room_status" DEFAULT 'AVAILABLE' NOT NULL,
	"notes" text,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rooms_max_capacity_check" CHECK ("rooms"."max_capacity" BETWEEN 1 AND 12)
);
--> statement-breakpoint
CREATE TABLE "guests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"full_name" varchar(160) NOT NULL,
	"document_type" "document_type" NOT NULL,
	"document_number" varchar(64) NOT NULL,
	"document_hash" char(64) NOT NULL,
	"nationality" char(2) NOT NULL,
	"email" varchar(255),
	"phone" varchar(32),
	"notes" text,
	"anonymized_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guests_nationality_iso_check" CHECK ("guests"."nationality" ~ '^[A-Z]{2}$')
);
--> statement-breakpoint
CREATE TABLE "reservations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"confirmation_code" varchar(16) NOT NULL,
	"guest_id" uuid NOT NULL REFERENCES "guests"("id") ON DELETE RESTRICT,
	"room_id" uuid NOT NULL REFERENCES "rooms"("id") ON DELETE RESTRICT,
	"check_in_date" date NOT NULL,
	"check_out_date" date NOT NULL,
	"actual_check_in_at" timestamp with time zone,
	"actual_check_out_at" timestamp with time zone,
	"guests_count" smallint NOT NULL,
	"companions_count" smallint NOT NULL,
	"status" "reservation_status" DEFAULT 'RESERVED' NOT NULL,
	"payment_method" "payment_method" NOT NULL,
	"payment_method_detail" varchar(120),
	"payment_status" "payment_status" DEFAULT 'PENDING' NOT NULL,
	"total_amount_cents" bigint DEFAULT 0 NOT NULL,
	"paid_amount_cents" bigint DEFAULT 0 NOT NULL,
	"currency_code" char(3) DEFAULT 'ARS' NOT NULL,
	"payment_reference" varchar(64),
	"notes" text,
	"created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reservations_dates_check" CHECK ("reservations"."check_out_date" > "reservations"."check_in_date"),
	CONSTRAINT "reservations_guests_count_check" CHECK ("reservations"."guests_count" >= 1 AND "reservations"."companions_count" = "reservations"."guests_count" - 1),
	CONSTRAINT "reservations_amounts_check" CHECK ("reservations"."paid_amount_cents" >= 0 AND "reservations"."total_amount_cents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "reservations"
	ADD CONSTRAINT "reservations_no_overlap_excl"
	EXCLUDE USING gist (
		"room_id" WITH =,
		daterange("check_in_date", "check_out_date", '[)') WITH &&
	)
	WHERE ("status" IN ('RESERVED', 'CHECKED_IN'));
--> statement-breakpoint
CREATE TABLE "reservation_payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"reservation_id" uuid NOT NULL REFERENCES "reservations"("id") ON DELETE RESTRICT,
	"amount_cents" bigint NOT NULL,
	"currency_code" char(3) DEFAULT 'ARS' NOT NULL,
	"payment_method" "payment_method" NOT NULL,
	"payment_method_detail" varchar(120),
	"reference" varchar(64),
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"recorded_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reservation_payments_amount_positive_check" CHECK ("reservation_payments"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "rooms_room_number_active_uidx" ON "rooms" USING btree ("room_number") WHERE "rooms"."deleted_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "rooms_status_active_idx" ON "rooms" USING btree ("status") WHERE "rooms"."deleted_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "rooms_floor_or_wing_idx" ON "rooms" USING btree ("floor_or_wing");
--> statement-breakpoint
CREATE INDEX "guests_document_hash_idx" ON "guests" USING btree ("document_hash");
--> statement-breakpoint
CREATE INDEX "guests_nationality_active_idx" ON "guests" USING btree ("nationality") WHERE "guests"."deleted_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "guests_lower_full_name_idx" ON "guests" USING btree (lower("full_name"));
--> statement-breakpoint
CREATE UNIQUE INDEX "reservations_confirmation_code_uidx" ON "reservations" USING btree ("confirmation_code");
--> statement-breakpoint
CREATE INDEX "reservations_status_dates_idx" ON "reservations" USING btree ("status","check_in_date","check_out_date");
--> statement-breakpoint
CREATE INDEX "reservations_room_status_idx" ON "reservations" USING btree ("room_id","status");
--> statement-breakpoint
CREATE INDEX "reservations_guest_idx" ON "reservations" USING btree ("guest_id");
--> statement-breakpoint
CREATE INDEX "reservations_payment_status_idx" ON "reservations" USING btree ("payment_status");
--> statement-breakpoint
CREATE INDEX "reservation_payments_received_method_idx" ON "reservation_payments" USING btree ("received_at","payment_method");
--> statement-breakpoint
CREATE INDEX "reservation_payments_reservation_idx" ON "reservation_payments" USING btree ("reservation_id");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."prevent_reservation_payments_mutation"()
RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'reservation_payments is immutable and append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "trg_reservation_payments_immutable"
	BEFORE UPDATE OR DELETE ON "reservation_payments"
	FOR EACH ROW EXECUTE FUNCTION "public"."prevent_reservation_payments_mutation"();
--> statement-breakpoint
ALTER TABLE "rooms" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "rooms" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "rooms_select_policy" ON "rooms"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
	);
--> statement-breakpoint
CREATE POLICY "rooms_insert_policy" ON "rooms"
	FOR INSERT
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
	);
--> statement-breakpoint
CREATE POLICY "rooms_update_policy" ON "rooms"
	FOR UPDATE
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
	)
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
	);
--> statement-breakpoint
CREATE POLICY "rooms_delete_policy" ON "rooms"
	FOR DELETE
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
	);
--> statement-breakpoint
ALTER TABLE "guests" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "guests" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "guests_select_policy" ON "guests"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
	);
--> statement-breakpoint
CREATE POLICY "guests_insert_policy" ON "guests"
	FOR INSERT
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
	);
--> statement-breakpoint
CREATE POLICY "guests_update_policy" ON "guests"
	FOR UPDATE
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
	)
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
	);
--> statement-breakpoint
ALTER TABLE "reservations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "reservations" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "reservations_select_policy" ON "reservations"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
	);
--> statement-breakpoint
CREATE POLICY "reservations_insert_policy" ON "reservations"
	FOR INSERT
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
	);
--> statement-breakpoint
CREATE POLICY "reservations_update_policy" ON "reservations"
	FOR UPDATE
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
	)
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
	);
--> statement-breakpoint
ALTER TABLE "reservation_payments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "reservation_payments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "reservation_payments_select_policy" ON "reservation_payments"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
	);
--> statement-breakpoint
CREATE POLICY "reservation_payments_insert_policy" ON "reservation_payments"
	FOR INSERT
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR current_setting('app.is_front_desk', true) = 'on'
	);
--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ghr_app_role') THEN
		GRANT SELECT, INSERT, UPDATE, DELETE ON "rooms" TO ghr_app_role;
		GRANT SELECT, INSERT, UPDATE ON "guests", "reservations" TO ghr_app_role;
		REVOKE DELETE, TRUNCATE ON "guests", "reservations" FROM ghr_app_role, PUBLIC;
		GRANT SELECT, INSERT ON "reservation_payments" TO ghr_app_role;
		REVOKE UPDATE, DELETE, TRUNCATE ON "reservation_payments" FROM ghr_app_role, PUBLIC;
	END IF;
EXCEPTION
	WHEN insufficient_privilege THEN
		NULL;
END $$;
