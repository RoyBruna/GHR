CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('OWNER', 'MANAGER', 'EMPLOYEE');
--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM('INVITED', 'ACTIVE', 'DISABLED');
--> statement-breakpoint
CREATE TYPE "public"."client_type" AS ENUM('WEB', 'DESKTOP');
--> statement-breakpoint
CREATE TYPE "public"."auth_token_purpose" AS ENUM('INVITATION', 'PASSWORD_RESET');
--> statement-breakpoint
CREATE TABLE "hotel_settings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"singleton_key" boolean DEFAULT true NOT NULL,
	"name" varchar(120) NOT NULL,
	"address" text NOT NULL,
	"max_guest_capacity" integer NOT NULL,
	"total_rooms" integer NOT NULL,
	"timezone" varchar(64) DEFAULT 'America/Argentina/Buenos_Aires' NOT NULL,
	"date_format" varchar(20) DEFAULT 'dd/MM/yyyy' NOT NULL,
	"currency_code" char(3) DEFAULT 'ARS' NOT NULL,
	"allow_employee_area_roster_view" boolean DEFAULT false NOT NULL,
	"max_weekly_hours" smallint DEFAULT 48 NOT NULL,
	"min_rest_hours_between_shifts" smallint DEFAULT 12 NOT NULL,
	"max_consecutive_work_days" smallint DEFAULT 6 NOT NULL,
	"guest_data_retention_days" integer DEFAULT 1825 NOT NULL,
	"feature_flags" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hotel_settings_singleton_check" CHECK ("hotel_settings"."singleton_key" = true),
	CONSTRAINT "hotel_settings_max_guest_capacity_check" CHECK ("hotel_settings"."max_guest_capacity" > 0),
	CONSTRAINT "hotel_settings_total_rooms_check" CHECK ("hotel_settings"."total_rooms" > 0)
);
--> statement-breakpoint
CREATE TABLE "work_areas" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" varchar(32) NOT NULL,
	"name" varchar(80) NOT NULL,
	"color_hex" char(7) DEFAULT '#1E3A5F' NOT NULL,
	"is_front_desk" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"display_order" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" varchar(255) NOT NULL,
	"password_hash" text,
	"full_name" varchar(120) NOT NULL,
	"phone" varchar(32),
	"role" "user_role" NOT NULL,
	"primary_area_id" uuid REFERENCES "work_areas"("id") ON DELETE SET NULL,
	"status" "user_status" DEFAULT 'INVITED' NOT NULL,
	"failed_login_attempts" smallint DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"password_changed_at" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_active_requires_password_check" CHECK ("users"."status" <> 'ACTIVE' OR "users"."password_hash" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "user_area_assignments" (
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"area_id" uuid NOT NULL REFERENCES "work_areas"("id") ON DELETE CASCADE,
	"is_area_manager" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_area_assignments_user_id_area_id_pk" PRIMARY KEY("user_id","area_id")
);
--> statement-breakpoint
CREATE TABLE "auth_tokens" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"purpose" "auth_token_purpose" NOT NULL,
	"token_hash" char(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"created_ip" inet,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"token_family_id" uuid NOT NULL,
	"token_hash" char(64) NOT NULL,
	"refresh_token_hash" char(64),
	"client_type" "client_type" NOT NULL,
	"device_name" varchar(120),
	"user_agent" text,
	"ip_address" inet,
	"elevated_at" timestamp with time zone,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"idle_expires_at" timestamp with time zone NOT NULL,
	"absolute_expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoke_reason" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"actor_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"actor_role" "user_role",
	"action" varchar(64) NOT NULL,
	"entity_type" varchar(48) NOT NULL,
	"entity_id" uuid,
	"request_id" uuid NOT NULL,
	"ip_address" inet,
	"user_agent" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"actor_id" uuid NOT NULL,
	"key" varchar(128) NOT NULL,
	"endpoint" varchar(128) NOT NULL,
	"request_hash" char(64) NOT NULL,
	"response_status" smallint NOT NULL,
	"response_body" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idempotency_keys_actor_id_key_pk" PRIMARY KEY("actor_id","key")
);
--> statement-breakpoint
CREATE TABLE "rate_limit_buckets" (
	"bucket_key" varchar(255) PRIMARY KEY NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL,
	"reset_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "hotel_settings_singleton_key_uidx" ON "hotel_settings" USING btree ("singleton_key");
--> statement-breakpoint
CREATE UNIQUE INDEX "work_areas_code_uidx" ON "work_areas" USING btree ("code");
--> statement-breakpoint
CREATE INDEX "work_areas_active_order_idx" ON "work_areas" USING btree ("is_active","display_order");
--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_active_uidx" ON "users" USING btree (lower("email")) WHERE "users"."deleted_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "users_role_status_idx" ON "users" USING btree ("role","status") WHERE "users"."deleted_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "users_primary_area_idx" ON "users" USING btree ("primary_area_id");
--> statement-breakpoint
CREATE INDEX "user_area_assignments_area_mgr_idx" ON "user_area_assignments" USING btree ("area_id","is_area_manager");
--> statement-breakpoint
CREATE UNIQUE INDEX "auth_tokens_hash_uidx" ON "auth_tokens" USING btree ("token_hash");
--> statement-breakpoint
CREATE INDEX "auth_tokens_user_purpose_unused_idx" ON "auth_tokens" USING btree ("user_id","purpose") WHERE "auth_tokens"."used_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "auth_tokens_expires_at_idx" ON "auth_tokens" USING btree ("expires_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token_hash_uidx" ON "sessions" USING btree ("token_hash");
--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_refresh_token_hash_uidx" ON "sessions" USING btree ("refresh_token_hash") WHERE "sessions"."refresh_token_hash" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "sessions_user_active_idx" ON "sessions" USING btree ("user_id") WHERE "sessions"."revoked_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "sessions_family_idx" ON "sessions" USING btree ("token_family_id");
--> statement-breakpoint
CREATE INDEX "sessions_absolute_expires_idx" ON "sessions" USING btree ("absolute_expires_at");
--> statement-breakpoint
CREATE INDEX "audit_log_created_at_idx" ON "audit_log" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "audit_log_entity_idx" ON "audit_log" USING btree ("entity_type","entity_id");
--> statement-breakpoint
CREATE INDEX "audit_log_actor_idx" ON "audit_log" USING btree ("actor_id","created_at");
--> statement-breakpoint
CREATE INDEX "audit_log_action_idx" ON "audit_log" USING btree ("action","created_at");
--> statement-breakpoint
CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys" USING btree ("expires_at");
--> statement-breakpoint
CREATE INDEX "rate_limit_buckets_reset_at_idx" ON "rate_limit_buckets" USING btree ("reset_at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."prevent_audit_log_mutation"()
RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'audit_log is immutable and append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "trg_audit_log_immutable"
	BEFORE UPDATE OR DELETE ON "audit_log"
	FOR EACH ROW EXECUTE FUNCTION "public"."prevent_audit_log_mutation"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."ghr_managed_area_ids"()
RETURNS uuid[] AS $$
DECLARE
	raw_val text;
BEGIN
	raw_val := nullif(current_setting('app.managed_area_ids', true), '');
	IF raw_val IS NULL THEN
		RETURN ARRAY[]::uuid[];
	END IF;
	RETURN string_to_array(raw_val, ',')::uuid[];
END;
$$ LANGUAGE plpgsql STABLE;
--> statement-breakpoint
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "users" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "users_select_policy" ON "users"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR id = nullif(current_setting('app.user_id', true), '')::uuid
		OR (
			current_setting('app.user_role', true) = 'MANAGER'
			AND deleted_at IS NULL
			AND (
				primary_area_id = ANY("public"."ghr_managed_area_ids"())
				OR EXISTS (
					SELECT 1
					FROM "user_area_assignments" uaa
					WHERE uaa.user_id = "users".id
						AND uaa.area_id = ANY("public"."ghr_managed_area_ids"())
				)
			)
		)
	);
--> statement-breakpoint
CREATE POLICY "users_write_policy" ON "users"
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
ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sessions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "sessions_access_policy" ON "sessions"
	FOR ALL
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR user_id = nullif(current_setting('app.user_id', true), '')::uuid
	)
	WITH CHECK (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
		OR user_id = nullif(current_setting('app.user_id', true), '')::uuid
	);
--> statement-breakpoint
ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "audit_log" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "audit_log_insert_policy" ON "audit_log"
	FOR INSERT
	WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "audit_log_select_policy" ON "audit_log"
	FOR SELECT
	USING (
		current_setting('app.bypass_rls', true) = 'on'
		OR current_setting('app.user_role', true) = 'OWNER'
	);
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ghr_app_role') THEN
		CREATE ROLE ghr_app_role NOLOGIN NOBYPASSRLS;
	END IF;
	GRANT USAGE ON SCHEMA public TO ghr_app_role;
	GRANT SELECT, INSERT, UPDATE, DELETE ON
		"hotel_settings",
		"work_areas",
		"users",
		"user_area_assignments",
		"auth_tokens",
		"sessions",
		"idempotency_keys",
		"rate_limit_buckets"
	TO ghr_app_role;
	GRANT SELECT, INSERT ON "audit_log" TO ghr_app_role;
	REVOKE UPDATE, DELETE, TRUNCATE ON "audit_log" FROM ghr_app_role, PUBLIC;
EXCEPTION
	WHEN insufficient_privilege THEN
		NULL;
END $$;
