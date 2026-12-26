CREATE TYPE "public"."shift_status" AS ENUM('SCHEDULED', 'CONFIRMED', 'COVERED', 'SWAP_PENDING', 'ABSENT');
--> statement-breakpoint
CREATE TYPE "public"."shift_change_type" AS ENUM('CREATED', 'UPDATED', 'REASSIGNED', 'STATUS_CHANGED', 'DELETED');
--> statement-breakpoint
CREATE TABLE "shifts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"work_date" date NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"area_id" uuid NOT NULL REFERENCES "work_areas"("id") ON DELETE RESTRICT,
	"employee_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
	"status" "shift_status" DEFAULT 'SCHEDULED' NOT NULL,
	"notes" text,
	"created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shifts_end_after_start_check" CHECK ("shifts"."ends_at" > "shifts"."starts_at"),
	CONSTRAINT "shifts_max_duration_24h_check" CHECK ("shifts"."ends_at" <= "shifts"."starts_at" + interval '24 hours')
);
--> statement-breakpoint
CREATE TABLE "shift_history" (
	"id" uuid PRIMARY KEY NOT NULL,
	"shift_id" uuid NOT NULL REFERENCES "shifts"("id") ON DELETE RESTRICT,
	"shift_version" integer NOT NULL,
	"change_type" "shift_change_type" NOT NULL,
	"snapshot" jsonb NOT NULL,
	"changed_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"reason" text,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "shifts_work_date_area_idx" ON "shifts" USING btree ("work_date","area_id") WHERE "shifts"."deleted_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "shifts_employee_interval_idx" ON "shifts" USING btree ("employee_id","starts_at","ends_at") WHERE "shifts"."deleted_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "shifts_interval_idx" ON "shifts" USING btree ("starts_at","ends_at") WHERE "shifts"."deleted_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "shifts_status_idx" ON "shifts" USING btree ("status") WHERE "shifts"."deleted_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "shift_history_shift_version_idx" ON "shift_history" USING btree ("shift_id","shift_version");
--> statement-breakpoint
CREATE INDEX "shift_history_changed_at_idx" ON "shift_history" USING btree ("changed_at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."prevent_shift_history_mutation"()
RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'shift_history is immutable and append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "trg_shift_history_immutable"
	BEFORE UPDATE OR DELETE ON "shift_history"
	FOR EACH ROW EXECUTE FUNCTION "public"."prevent_shift_history_mutation"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."ghr_assigned_area_ids"()
RETURNS uuid[] AS $$
DECLARE
	raw_val text;
BEGIN
	raw_val := nullif(current_setting('app.assigned_area_ids', true), '');
	IF raw_val IS NULL THEN
		RETURN ARRAY[]::uuid[];
	END IF;
	RETURN string_to_array(raw_val, ',')::uuid[];
END;
$$ LANGUAGE plpgsql STABLE;
--> statement-breakpoint
CREATE POLICY "users_area_roster_colleagues_policy" ON "users"
	FOR SELECT
	USING (
		current_setting('app.user_role', true) = 'EMPLOYEE'
		AND deleted_at IS NULL
		AND EXISTS (
			SELECT 1
			FROM "hotel_settings" hs
			WHERE hs.allow_employee_area_roster_view = true
		)
		AND (
			primary_area_id = ANY("public"."ghr_assigned_area_ids"())
			OR EXISTS (
				SELECT 1
				FROM "user_area_assignments" uaa
				WHERE uaa.user_id = "users".id
					AND uaa.area_id = ANY("public"."ghr_assigned_area_ids"())
			)
		)
	);
--> statement-breakpoint
ALTER TABLE "shifts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "shifts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "shifts_select_policy" ON "shifts"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR (
			deleted_at IS NULL
			AND employee_id = nullif(current_setting('app.user_id', true), '')::uuid
		)
		OR (
			current_setting('app.user_role', true) = 'MANAGER'
			AND deleted_at IS NULL
			AND area_id = ANY("public"."ghr_managed_area_ids"())
		)
		OR (
			current_setting('app.user_role', true) = 'EMPLOYEE'
			AND deleted_at IS NULL
			AND EXISTS (
				SELECT 1
				FROM "hotel_settings" hs
				WHERE hs.allow_employee_area_roster_view = true
			)
			AND area_id = ANY("public"."ghr_assigned_area_ids"())
		)
	);
--> statement-breakpoint
CREATE POLICY "shifts_write_policy" ON "shifts"
	FOR ALL
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
	)
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
	);
--> statement-breakpoint
ALTER TABLE "shift_history" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "shift_history" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "shift_history_insert_policy" ON "shift_history"
	FOR INSERT
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
	);
--> statement-breakpoint
CREATE POLICY "shift_history_select_policy" ON "shift_history"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR (
			current_setting('app.user_role', true) = 'MANAGER'
			AND EXISTS (
				SELECT 1
				FROM "shifts" s
				WHERE s.id = "shift_history".shift_id
					AND s.area_id = ANY("public"."ghr_managed_area_ids"())
			)
		)
	);
--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ghr_app_role') THEN
		GRANT SELECT, INSERT, UPDATE, DELETE ON "shifts" TO ghr_app_role;
		GRANT SELECT, INSERT ON "shift_history" TO ghr_app_role;
		REVOKE UPDATE, DELETE, TRUNCATE ON "shift_history" FROM ghr_app_role, PUBLIC;
	END IF;
EXCEPTION
	WHEN insufficient_privilege THEN
		NULL;
END $$;
