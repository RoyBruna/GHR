ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'CASH_VARIANCE';
--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'HOUSEKEEPING_CHECKOUT_DIRTY';
--> statement-breakpoint
CREATE TYPE "public"."cash_session_status" AS ENUM('OPEN', 'CLOSED');
--> statement-breakpoint
CREATE TYPE "public"."cash_movement_type" AS ENUM('PETTY_INCOME', 'PETTY_EXPENSE', 'CASH_DROP');
--> statement-breakpoint
CREATE TYPE "public"."housekeeping_status" AS ENUM('DIRTY', 'CLEANING', 'CLEAN', 'INSPECTED', 'OUT_OF_ORDER');
--> statement-breakpoint
CREATE TYPE "public"."housekeeping_priority" AS ENUM('LOW', 'NORMAL', 'HIGH', 'URGENT');
--> statement-breakpoint
CREATE TYPE "public"."housekeeping_task_status" AS ENUM('PENDING', 'IN_PROGRESS', 'COMPLETED', 'INSPECTED');
--> statement-breakpoint
CREATE TYPE "public"."email_delivery_status" AS ENUM('SENT', 'FAILED', 'SKIPPED_UNCONFIGURED');
--> statement-breakpoint
ALTER TABLE "rooms"
	ADD COLUMN IF NOT EXISTS "housekeeping_status" "housekeeping_status" DEFAULT 'CLEAN' NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rooms_housekeeping_status_idx" ON "rooms" USING btree ("housekeeping_status") WHERE "rooms"."deleted_at" IS NULL;
--> statement-breakpoint
CREATE TABLE "cash_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"status" "cash_session_status" DEFAULT 'OPEN' NOT NULL,
	"currency_code" char(3) DEFAULT 'ARS' NOT NULL,
	"opened_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opening_balance_cents" bigint NOT NULL,
	"opening_notes" text,
	"closed_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"closed_at" timestamp with time zone,
	"closing_notes" text,
	"expected_cash_cents" bigint,
	"cash_payments_cents" bigint,
	"debit_payments_cents" bigint,
	"credit_payments_cents" bigint,
	"transfer_payments_cents" bigint,
	"other_payments_cents" bigint,
	"petty_income_cents" bigint,
	"petty_expense_cents" bigint,
	"cash_drop_cents" bigint,
	"declared_cash_cents" bigint,
	"variance_cash_cents" bigint,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_sessions_opening_non_negative_check" CHECK ("cash_sessions"."opening_balance_cents" >= 0),
	CONSTRAINT "cash_sessions_declared_non_negative_check" CHECK ("cash_sessions"."declared_cash_cents" IS NULL OR "cash_sessions"."declared_cash_cents" >= 0),
	CONSTRAINT "cash_sessions_variance_notes_check" CHECK ("cash_sessions"."status" = 'OPEN' OR COALESCE("cash_sessions"."variance_cash_cents", 0) = 0 OR length(trim(COALESCE("cash_sessions"."closing_notes", ''))) >= 5)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "cash_sessions_single_open_uidx" ON "cash_sessions" ((true)) WHERE "cash_sessions"."status" = 'OPEN';
--> statement-breakpoint
CREATE INDEX "cash_sessions_opened_at_idx" ON "cash_sessions" USING btree ("opened_at");
--> statement-breakpoint
CREATE INDEX "cash_sessions_status_idx" ON "cash_sessions" USING btree ("status");
--> statement-breakpoint
CREATE TABLE "cash_movements" (
	"id" uuid PRIMARY KEY NOT NULL,
	"cash_session_id" uuid NOT NULL REFERENCES "cash_sessions"("id") ON DELETE RESTRICT,
	"type" "cash_movement_type" NOT NULL,
	"amount_cents" bigint NOT NULL,
	"currency_code" char(3) DEFAULT 'ARS' NOT NULL,
	"description" varchar(240) NOT NULL,
	"reference" varchar(64),
	"recorded_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_movements_amount_positive_check" CHECK ("cash_movements"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE INDEX "cash_movements_session_idx" ON "cash_movements" USING btree ("cash_session_id", "created_at");
--> statement-breakpoint
CREATE TABLE "housekeeping_tasks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"room_id" uuid NOT NULL REFERENCES "rooms"("id") ON DELETE RESTRICT,
	"task_date" date NOT NULL,
	"priority" "housekeeping_priority" DEFAULT 'NORMAL' NOT NULL,
	"status" "housekeeping_task_status" DEFAULT 'PENDING' NOT NULL,
	"assigned_to" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"inspected_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"notes" text,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"inspected_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "housekeeping_tasks_room_date_active_uidx" ON "housekeeping_tasks" ("room_id", "task_date") WHERE "housekeeping_tasks"."status" IN ('PENDING', 'IN_PROGRESS');
--> statement-breakpoint
CREATE INDEX "housekeeping_tasks_date_status_idx" ON "housekeeping_tasks" USING btree ("task_date", "status");
--> statement-breakpoint
CREATE INDEX "housekeeping_tasks_assigned_idx" ON "housekeeping_tasks" USING btree ("assigned_to", "task_date");
--> statement-breakpoint
CREATE TABLE "email_deliveries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"recipient_email" varchar(255) NOT NULL,
	"template" varchar(64) NOT NULL,
	"subject" varchar(200) NOT NULL,
	"status" "email_delivery_status" NOT NULL,
	"provider" varchar(40) NOT NULL,
	"provider_message_id" varchar(120),
	"error_message" text,
	"entity_type" varchar(64),
	"entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "email_deliveries_created_at_idx" ON "email_deliveries" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "email_deliveries_status_idx" ON "email_deliveries" USING btree ("status");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."prevent_closed_cash_session_mutation"()
RETURNS trigger AS $$
BEGIN
	IF OLD.status = 'CLOSED' THEN
		RAISE EXCEPTION 'closed cash_sessions records are immutable';
	END IF;
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'cash_sessions cannot be deleted';
	END IF;
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "trg_cash_sessions_closed_immutable"
	BEFORE UPDATE OR DELETE ON "cash_sessions"
	FOR EACH ROW EXECUTE FUNCTION "public"."prevent_closed_cash_session_mutation"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."prevent_cash_movements_mutation"()
RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'cash_movements is immutable and append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "trg_cash_movements_immutable"
	BEFORE UPDATE OR DELETE ON "cash_movements"
	FOR EACH ROW EXECUTE FUNCTION "public"."prevent_cash_movements_mutation"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."prevent_email_deliveries_mutation"()
RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'email_deliveries is immutable and append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "trg_email_deliveries_immutable"
	BEFORE UPDATE OR DELETE ON "email_deliveries"
	FOR EACH ROW EXECUTE FUNCTION "public"."prevent_email_deliveries_mutation"();
--> statement-breakpoint
DROP POLICY IF EXISTS "rooms_select_policy" ON "rooms";
--> statement-breakpoint
CREATE POLICY "rooms_select_policy" ON "rooms"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
		OR EXISTS (
			SELECT 1
			FROM "work_areas" wa
			WHERE wa.code = 'HOUSEKEEPING'
				AND wa.id = ANY(string_to_array(nullif(current_setting('app.assigned_area_ids', true), ''), ',')::uuid[])
		)
	);
--> statement-breakpoint
DROP POLICY IF EXISTS "rooms_update_policy" ON "rooms";
--> statement-breakpoint
CREATE POLICY "rooms_update_policy" ON "rooms"
	FOR UPDATE
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
		OR EXISTS (
			SELECT 1
			FROM "work_areas" wa
			WHERE wa.code = 'HOUSEKEEPING'
				AND wa.id = ANY(string_to_array(nullif(current_setting('app.assigned_area_ids', true), ''), ',')::uuid[])
		)
	)
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
		OR EXISTS (
			SELECT 1
			FROM "work_areas" wa
			WHERE wa.code = 'HOUSEKEEPING'
				AND wa.id = ANY(string_to_array(nullif(current_setting('app.assigned_area_ids', true), ''), ',')::uuid[])
		)
	);
--> statement-breakpoint
ALTER TABLE "cash_sessions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "cash_sessions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "cash_sessions_access_policy" ON "cash_sessions"
	FOR ALL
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
ALTER TABLE "cash_movements" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "cash_movements" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "cash_movements_select_policy" ON "cash_movements"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
	);
--> statement-breakpoint
CREATE POLICY "cash_movements_insert_policy" ON "cash_movements"
	FOR INSERT
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
	);
--> statement-breakpoint
ALTER TABLE "housekeeping_tasks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "housekeeping_tasks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "housekeeping_tasks_select_policy" ON "housekeeping_tasks"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
		OR assigned_to = nullif(current_setting('app.user_id', true), '')::uuid
		OR EXISTS (
			SELECT 1
			FROM "work_areas" wa
			WHERE wa.code = 'HOUSEKEEPING'
				AND wa.id = ANY(string_to_array(nullif(current_setting('app.assigned_area_ids', true), ''), ',')::uuid[])
		)
	);
--> statement-breakpoint
CREATE POLICY "housekeeping_tasks_insert_policy" ON "housekeeping_tasks"
	FOR INSERT
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
	);
--> statement-breakpoint
CREATE POLICY "housekeeping_tasks_update_policy" ON "housekeeping_tasks"
	FOR UPDATE
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
		OR assigned_to = nullif(current_setting('app.user_id', true), '')::uuid
		OR EXISTS (
			SELECT 1
			FROM "work_areas" wa
			WHERE wa.code = 'HOUSEKEEPING'
				AND wa.id = ANY(string_to_array(nullif(current_setting('app.assigned_area_ids', true), ''), ',')::uuid[])
		)
	)
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) IN ('OWNER', 'MANAGER')
		OR current_setting('app.is_front_desk', true) = 'on'
		OR assigned_to = nullif(current_setting('app.user_id', true), '')::uuid
		OR EXISTS (
			SELECT 1
			FROM "work_areas" wa
			WHERE wa.code = 'HOUSEKEEPING'
				AND wa.id = ANY(string_to_array(nullif(current_setting('app.assigned_area_ids', true), ''), ',')::uuid[])
		)
	);
--> statement-breakpoint
ALTER TABLE "email_deliveries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "email_deliveries" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "email_deliveries_insert_policy" ON "email_deliveries"
	FOR INSERT
	WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "email_deliveries_select_policy" ON "email_deliveries"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
	);
--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ghr_app_role') THEN
		GRANT SELECT, INSERT, UPDATE ON "cash_sessions", "housekeeping_tasks" TO ghr_app_role;
		REVOKE DELETE, TRUNCATE ON "cash_sessions", "housekeeping_tasks" FROM ghr_app_role, PUBLIC;
		GRANT SELECT, INSERT ON "cash_movements", "email_deliveries" TO ghr_app_role;
		REVOKE UPDATE, DELETE, TRUNCATE ON "cash_movements", "email_deliveries" FROM ghr_app_role, PUBLIC;
	END IF;
EXCEPTION
	WHEN insufficient_privilege THEN
		NULL;
END $$;
