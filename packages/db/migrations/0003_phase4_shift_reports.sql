CREATE TABLE "checklist_templates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"area_id" uuid NOT NULL REFERENCES "work_areas"("id") ON DELETE RESTRICT,
	"name" varchar(120) NOT NULL,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "checklist_template_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"template_id" uuid NOT NULL REFERENCES "checklist_templates"("id") ON DELETE CASCADE,
	"label" varchar(200) NOT NULL,
	"is_required" boolean DEFAULT true NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "checklist_template_items_sort_check" CHECK ("checklist_template_items"."sort_order" >= 0)
);
--> statement-breakpoint
CREATE TABLE "shift_reports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"shift_id" uuid NOT NULL REFERENCES "shifts"("id") ON DELETE RESTRICT,
	"employee_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
	"area_id" uuid NOT NULL REFERENCES "work_areas"("id") ON DELETE RESTRICT,
	"template_id" uuid REFERENCES "checklist_templates"("id") ON DELETE SET NULL,
	"checklist_snapshot" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"summary" text NOT NULL,
	"observations" text,
	"requires_follow_up" boolean DEFAULT false NOT NULL,
	"follow_up_resolved_at" timestamp with time zone,
	"follow_up_resolved_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"follow_up_resolution_note" text,
	"is_amended" boolean DEFAULT false NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shift_report_amendments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"report_id" uuid NOT NULL REFERENCES "shift_reports"("id") ON DELETE RESTRICT,
	"amended_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"reason" text NOT NULL,
	"changes" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shift_report_amendments_reason_check" CHECK (length(trim("shift_report_amendments"."reason")) >= 10)
);
--> statement-breakpoint
CREATE TABLE "shift_report_attachments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"report_id" uuid NOT NULL REFERENCES "shift_reports"("id") ON DELETE RESTRICT,
	"storage_key" varchar(512) NOT NULL,
	"original_filename" varchar(255) NOT NULL,
	"mime_type" varchar(64) NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256_hash" char(64) NOT NULL,
	"uploaded_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shift_report_attachments_size_check" CHECK ("shift_report_attachments"."size_bytes" > 0 AND "shift_report_attachments"."size_bytes" <= 4194304),
	CONSTRAINT "shift_report_attachments_mime_check" CHECK ("shift_report_attachments"."mime_type" IN ('image/jpeg', 'image/png', 'image/webp'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "checklist_templates_active_area_uidx" ON "checklist_templates" USING btree ("area_id") WHERE "checklist_templates"."is_active" = true AND "checklist_templates"."deleted_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "checklist_templates_area_idx" ON "checklist_templates" USING btree ("area_id","is_active");
--> statement-breakpoint
CREATE INDEX "checklist_template_items_tpl_order_idx" ON "checklist_template_items" USING btree ("template_id","sort_order");
--> statement-breakpoint
CREATE UNIQUE INDEX "shift_reports_shift_uidx" ON "shift_reports" USING btree ("shift_id");
--> statement-breakpoint
CREATE INDEX "shift_reports_submitted_at_idx" ON "shift_reports" USING btree ("submitted_at");
--> statement-breakpoint
CREATE INDEX "shift_reports_area_submitted_idx" ON "shift_reports" USING btree ("area_id","submitted_at");
--> statement-breakpoint
CREATE INDEX "shift_reports_employee_submitted_idx" ON "shift_reports" USING btree ("employee_id","submitted_at");
--> statement-breakpoint
CREATE INDEX "shift_reports_open_follow_up_idx" ON "shift_reports" USING btree ("requires_follow_up") WHERE "shift_reports"."requires_follow_up" = true AND "shift_reports"."follow_up_resolved_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "shift_report_amendments_report_idx" ON "shift_report_amendments" USING btree ("report_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "shift_report_attachments_storage_key_uidx" ON "shift_report_attachments" USING btree ("storage_key");
--> statement-breakpoint
CREATE INDEX "shift_report_attachments_report_idx" ON "shift_report_attachments" USING btree ("report_id");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."prevent_shift_report_content_mutation"()
RETURNS trigger AS $$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'shift_reports cannot be deleted';
	END IF;
	IF NEW.shift_id IS DISTINCT FROM OLD.shift_id
		OR NEW.employee_id IS DISTINCT FROM OLD.employee_id
		OR NEW.area_id IS DISTINCT FROM OLD.area_id
		OR NEW.template_id IS DISTINCT FROM OLD.template_id
		OR NEW.checklist_snapshot IS DISTINCT FROM OLD.checklist_snapshot
		OR NEW.summary IS DISTINCT FROM OLD.summary
		OR NEW.observations IS DISTINCT FROM OLD.observations
		OR NEW.requires_follow_up IS DISTINCT FROM OLD.requires_follow_up
		OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
	THEN
		RAISE EXCEPTION 'shift_reports original content is immutable; use shift_report_amendments';
	END IF;
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "trg_shift_reports_immutable"
	BEFORE UPDATE OR DELETE ON "shift_reports"
	FOR EACH ROW EXECUTE FUNCTION "public"."prevent_shift_report_content_mutation"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."prevent_shift_report_amendments_mutation"()
RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'shift_report_amendments is immutable and append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "trg_shift_report_amendments_immutable"
	BEFORE UPDATE OR DELETE ON "shift_report_amendments"
	FOR EACH ROW EXECUTE FUNCTION "public"."prevent_shift_report_amendments_mutation"();
--> statement-breakpoint
ALTER TABLE "shift_reports" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "shift_reports" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "shift_reports_select_policy" ON "shift_reports"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR employee_id = nullif(current_setting('app.user_id', true), '')::uuid
		OR (
			current_setting('app.user_role', true) = 'MANAGER'
			AND area_id = ANY("public"."ghr_managed_area_ids"())
		)
	);
--> statement-breakpoint
CREATE POLICY "shift_reports_insert_policy" ON "shift_reports"
	FOR INSERT
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR employee_id = nullif(current_setting('app.user_id', true), '')::uuid
	);
--> statement-breakpoint
CREATE POLICY "shift_reports_update_policy" ON "shift_reports"
	FOR UPDATE
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR (
			current_setting('app.user_role', true) = 'MANAGER'
			AND area_id = ANY("public"."ghr_managed_area_ids"())
		)
	)
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR (
			current_setting('app.user_role', true) = 'MANAGER'
			AND area_id = ANY("public"."ghr_managed_area_ids"())
		)
	);
--> statement-breakpoint
ALTER TABLE "shift_report_amendments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "shift_report_amendments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "shift_report_amendments_insert_policy" ON "shift_report_amendments"
	FOR INSERT
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
	);
--> statement-breakpoint
CREATE POLICY "shift_report_amendments_select_policy" ON "shift_report_amendments"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR EXISTS (
			SELECT 1
			FROM "shift_reports" sr
			WHERE sr.id = "shift_report_amendments".report_id
				AND (
					sr.employee_id = nullif(current_setting('app.user_id', true), '')::uuid
					OR (
						current_setting('app.user_role', true) = 'MANAGER'
						AND sr.area_id = ANY("public"."ghr_managed_area_ids"())
					)
				)
		)
	);
--> statement-breakpoint
ALTER TABLE "shift_report_attachments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "shift_report_attachments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "shift_report_attachments_insert_policy" ON "shift_report_attachments"
	FOR INSERT
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR uploaded_by = nullif(current_setting('app.user_id', true), '')::uuid
	);
--> statement-breakpoint
CREATE POLICY "shift_report_attachments_select_policy" ON "shift_report_attachments"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR EXISTS (
			SELECT 1
			FROM "shift_reports" sr
			WHERE sr.id = "shift_report_attachments".report_id
				AND (
					sr.employee_id = nullif(current_setting('app.user_id', true), '')::uuid
					OR (
						current_setting('app.user_role', true) = 'MANAGER'
						AND sr.area_id = ANY("public"."ghr_managed_area_ids"())
					)
				)
		)
	);
--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ghr_app_role') THEN
		GRANT SELECT, INSERT, UPDATE, DELETE ON "checklist_templates", "checklist_template_items" TO ghr_app_role;
		GRANT SELECT, INSERT, UPDATE ON "shift_reports" TO ghr_app_role;
		REVOKE DELETE, TRUNCATE ON "shift_reports" FROM ghr_app_role, PUBLIC;
		GRANT SELECT, INSERT ON "shift_report_amendments", "shift_report_attachments" TO ghr_app_role;
		REVOKE UPDATE, DELETE, TRUNCATE ON "shift_report_amendments", "shift_report_attachments" FROM ghr_app_role, PUBLIC;
	END IF;
EXCEPTION
	WHEN insufficient_privilege THEN
		NULL;
END $$;
