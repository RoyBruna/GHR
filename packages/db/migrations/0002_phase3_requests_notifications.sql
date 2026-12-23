CREATE TYPE "public"."request_type" AS ENUM('SHIFT_SWAP', 'SHIFT_COVER', 'LEAVE', 'BIRTHDAY', 'AVAILABILITY', 'UNAVAILABILITY', 'PERSONAL_EVENT');
--> statement-breakpoint
CREATE TYPE "public"."request_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');
--> statement-breakpoint
CREATE TYPE "public"."notification_type" AS ENUM('REQUEST_CREATED', 'REQUEST_STATUS_CHANGED', 'REPORT_FOLLOW_UP', 'SHIFT_ASSIGNED', 'SHIFT_CHANGED', 'ROSTER_CONFLICT');
--> statement-breakpoint
CREATE TABLE "shift_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"requester_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
	"area_id" uuid REFERENCES "work_areas"("id") ON DELETE SET NULL,
	"type" "request_type" NOT NULL,
	"shift_id" uuid REFERENCES "shifts"("id") ON DELETE RESTRICT,
	"target_employee_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
	"target_shift_id" uuid REFERENCES "shifts"("id") ON DELETE RESTRICT,
	"start_date" date,
	"end_date" date,
	"reason" text NOT NULL,
	"status" "request_status" DEFAULT 'PENDING' NOT NULL,
	"reviewed_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"reviewed_at" timestamp with time zone,
	"review_comment" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shift_requests_reject_comment_check" CHECK ("shift_requests"."status" <> 'REJECTED' OR length(trim(coalesce("shift_requests"."review_comment", ''))) >= 5),
	CONSTRAINT "shift_requests_date_range_check" CHECK ("shift_requests"."end_date" IS NULL OR "shift_requests"."start_date" IS NULL OR "shift_requests"."end_date" >= "shift_requests"."start_date")
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"recipient_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"type" "notification_type" NOT NULL,
	"title" varchar(160) NOT NULL,
	"body" text NOT NULL,
	"entity_type" varchar(48) NOT NULL,
	"entity_id" uuid,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "shift_requests_status_created_idx" ON "shift_requests" USING btree ("status","created_at");
--> statement-breakpoint
CREATE INDEX "shift_requests_requester_status_idx" ON "shift_requests" USING btree ("requester_id","status");
--> statement-breakpoint
CREATE INDEX "shift_requests_area_status_idx" ON "shift_requests" USING btree ("area_id","status");
--> statement-breakpoint
CREATE INDEX "shift_requests_shift_idx" ON "shift_requests" USING btree ("shift_id") WHERE "shift_requests"."shift_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "shift_requests_approved_unavail_idx" ON "shift_requests" USING btree ("requester_id","type","start_date","end_date") WHERE "shift_requests"."status" = 'APPROVED';
--> statement-breakpoint
CREATE INDEX "notifications_recipient_created_idx" ON "notifications" USING btree ("recipient_id","created_at");
--> statement-breakpoint
CREATE INDEX "notifications_recipient_unread_idx" ON "notifications" USING btree ("recipient_id") WHERE "notifications"."read_at" IS NULL;
--> statement-breakpoint
ALTER TABLE "shift_requests" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "shift_requests" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "shift_requests_select_policy" ON "shift_requests"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR requester_id = nullif(current_setting('app.user_id', true), '')::uuid
		OR target_employee_id = nullif(current_setting('app.user_id', true), '')::uuid
		OR (
			current_setting('app.user_role', true) = 'MANAGER'
			AND area_id = ANY("public"."ghr_managed_area_ids"())
		)
	);
--> statement-breakpoint
CREATE POLICY "shift_requests_insert_policy" ON "shift_requests"
	FOR INSERT
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR requester_id = nullif(current_setting('app.user_id', true), '')::uuid
	);
--> statement-breakpoint
CREATE POLICY "shift_requests_update_policy" ON "shift_requests"
	FOR UPDATE
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR requester_id = nullif(current_setting('app.user_id', true), '')::uuid
		OR (
			current_setting('app.user_role', true) = 'MANAGER'
			AND area_id = ANY("public"."ghr_managed_area_ids"())
		)
	)
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR requester_id = nullif(current_setting('app.user_id', true), '')::uuid
		OR (
			current_setting('app.user_role', true) = 'MANAGER'
			AND area_id = ANY("public"."ghr_managed_area_ids"())
		)
	);
--> statement-breakpoint
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "notifications" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "notifications_select_policy" ON "notifications"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR recipient_id = nullif(current_setting('app.user_id', true), '')::uuid
	);
--> statement-breakpoint
CREATE POLICY "notifications_insert_policy" ON "notifications"
	FOR INSERT
	WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "notifications_update_policy" ON "notifications"
	FOR UPDATE
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR recipient_id = nullif(current_setting('app.user_id', true), '')::uuid
	)
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR recipient_id = nullif(current_setting('app.user_id', true), '')::uuid
	);
--> statement-breakpoint
CREATE POLICY "shifts_manager_area_update_policy" ON "shifts"
	FOR UPDATE
	USING (
		current_setting('app.user_role', true) = 'MANAGER'
		AND deleted_at IS NULL
		AND area_id = ANY("public"."ghr_managed_area_ids"())
	)
	WITH CHECK (
		current_setting('app.user_role', true) = 'MANAGER'
		AND deleted_at IS NULL
		AND area_id = ANY("public"."ghr_managed_area_ids"())
	);
--> statement-breakpoint
CREATE POLICY "shift_history_manager_area_insert_policy" ON "shift_history"
	FOR INSERT
	WITH CHECK (
		current_setting('app.user_role', true) = 'MANAGER'
		AND EXISTS (
			SELECT 1
			FROM "shifts" s
			WHERE s.id = "shift_history".shift_id
				AND s.area_id = ANY("public"."ghr_managed_area_ids"())
		)
	);
--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ghr_app_role') THEN
		GRANT SELECT, INSERT, UPDATE, DELETE ON "shift_requests", "notifications" TO ghr_app_role;
	END IF;
EXCEPTION
	WHEN insufficient_privilege THEN
		NULL;
END $$;
