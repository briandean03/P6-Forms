CREATE OR REPLACE FUNCTION public.dbp6_create_structure_after_report()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  previous_row jsonb;
  existing_row jsonb;
  new_structure_id uuid;
  identity_fields jsonb;
  plan_json jsonb;
  layout_json jsonb;
  key_name text;
BEGIN
  IF TG_OP <> 'INSERT' OR TG_TABLE_NAME <> 'dbp6_0008_weekly_reports_calculations' THEN
    RAISE EXCEPTION 'Attach this function AFTER INSERT to dbp6_0008_weekly_reports_calculations';
  END IF;

  -- This table may also contain other report types: do not clone for those.
  IF regexp_replace(lower(NEW.report_type), '[^a-z0-9]', '', 'g') <> 'weeklyprogressreport' THEN
    RETURN NEW;
  END IF;

  IF NEW.project_id IS NULL OR btrim(NEW.project_id) = '' THEN
    RAISE EXCEPTION 'Cannot create dashboard structure: the report has no project_id';
  END IF;

  -- Serialize cloning for this project, so two new reports cannot race while
  -- choosing the latest-created source. Locks last only for this transaction.
  PERFORM pg_advisory_xact_lock(
    hashtextextended(TG_TABLE_SCHEMA || ':dashboard-template:' || NEW.project_id, 0)
  );

  EXECUTE format(
    'SELECT to_jsonb(s) FROM %I.dbp6_0008_dashboard_structures s
     WHERE report_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1', TG_TABLE_SCHEMA
  ) INTO existing_row USING NEW.report_id;

  IF existing_row IS NOT NULL THEN
    IF existing_row->>'project_id' IS DISTINCT FROM NEW.project_id THEN
      RAISE EXCEPTION 'Report % already has a structure assigned to another project', NEW.report_id;
    END IF;
    -- Existing matching parent is left completely unchanged.
    RETURN NEW;
  END IF;

  EXECUTE format(
    'SELECT to_jsonb(s) FROM %I.dbp6_0008_dashboard_structures s
     WHERE project_id=$1 AND report_id<>$2
     ORDER BY created_at DESC,id DESC LIMIT 1', TG_TABLE_SCHEMA
  ) INTO previous_row USING NEW.project_id, NEW.report_id;

  IF previous_row IS NULL THEN
    RAISE EXCEPTION 'No previous dashboard structure for project % in schema %. Supply its initial template before creating this report.',
      NEW.project_id, TG_TABLE_SCHEMA;
  END IF;

  plan_json := previous_row->'structure_plan';
  layout_json := previous_row->'a3_layout';
  IF jsonb_typeof(plan_json) IS DISTINCT FROM 'object'
     OR jsonb_typeof(layout_json) IS DISTINCT FROM 'object'
     OR jsonb_typeof(previous_row->'structure_metadata') IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Source structure % has invalid JSON object columns', previous_row->>'structure_id';
  END IF;
  IF plan_json->'dashboard_context' IS NOT NULL
     AND plan_json->'dashboard_context'<>'null'::jsonb
     AND jsonb_typeof(plan_json->'dashboard_context')<>'object' THEN
    RAISE EXCEPTION 'Source structure_plan.dashboard_context must be an object';
  END IF;
  IF layout_json->'dashboard_context' IS NOT NULL
     AND layout_json->'dashboard_context'<>'null'::jsonb
     AND jsonb_typeof(layout_json->'dashboard_context')<>'object' THEN
    RAISE EXCEPTION 'Source a3_layout.dashboard_context must be an object';
  END IF;

  -- Omit structure_id: the structures table's own default generates the UUID.
  -- Omit id/created_at/updated_at: their existing defaults apply as well.
  EXECUTE format(
    'INSERT INTO %I.dbp6_0008_dashboard_structures (
       report_id,project_id,week_num,data_date,dashboard_title,structure_version,
       design_id,structure_plan,a3_layout,structure_metadata,
       processing_status,is_approved,created_by_agent,projectdata_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT DO NOTHING RETURNING structure_id', TG_TABLE_SCHEMA
  ) INTO new_structure_id USING
    NEW.report_id, NEW.project_id, NEW.week_num, NEW.data_date,
    previous_row->>'dashboard_title', previous_row->>'structure_version',
    (previous_row->>'design_id')::uuid,
    plan_json,layout_json,previous_row->'structure_metadata',
    previous_row->>'processing_status',
    (previous_row->>'is_approved')::boolean,
    previous_row->>'created_by_agent',
    (previous_row->>'projectdata_id')::uuid;

  IF new_structure_id IS NULL THEN
    -- Handle a matching external insert without overwriting it. Other writers
    -- should use the same project lock to serialize all structure creation.
    EXECUTE format(
      'SELECT to_jsonb(s) FROM %I.dbp6_0008_dashboard_structures s
       WHERE report_id=$1 AND structure_version=$2 LIMIT 1', TG_TABLE_SCHEMA
    ) INTO existing_row USING NEW.report_id,previous_row->>'structure_version';
    IF existing_row IS NOT NULL AND existing_row->>'project_id'=NEW.project_id THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Conflicting dashboard structure assignment for report %', NEW.report_id;
  END IF;

  identity_fields := jsonb_build_object(
    'schema',TG_TABLE_SCHEMA,
    'project_id',NEW.project_id,
    'report_id',NEW.report_id,
    'structure_id',new_structure_id,
    'week_num',NEW.week_num,
    'data_date',NEW.data_date,
    'report_type',NEW.report_type
  );

  -- Replace existing root identity keys and the reporting context only.
  -- Layout settings, widget definitions, IDs and historical text are untouched.
  FOR key_name IN SELECT jsonb_object_keys(identity_fields) LOOP
    IF plan_json ? key_name THEN
      plan_json := jsonb_set(plan_json,ARRAY[key_name],identity_fields->key_name,false);
    END IF;
    IF layout_json ? key_name THEN
      layout_json := jsonb_set(layout_json,ARRAY[key_name],identity_fields->key_name,false);
    END IF;
  END LOOP;
  plan_json := jsonb_set(plan_json,'{dashboard_context}',
    coalesce(nullif(plan_json->'dashboard_context','null'::jsonb),'{}'::jsonb)||identity_fields,true);
  layout_json := jsonb_set(layout_json,'{dashboard_context}',
    coalesce(nullif(layout_json->'dashboard_context','null'::jsonb),'{}'::jsonb)||identity_fields,true);

  -- Update ONLY the newly inserted row, after obtaining its default-generated ID.
  -- Insert and rebinding commit atomically; the old template is never updated.
  EXECUTE format(
    'UPDATE %I.dbp6_0008_dashboard_structures
     SET structure_plan=$1,a3_layout=$2
     WHERE structure_id=$3 AND report_id=$4', TG_TABLE_SCHEMA
  ) USING plan_json,layout_json,new_structure_id,NEW.report_id;

  -- Unapprove the source after the new structure and its metadata are saved.
  EXECUTE format(
    'UPDATE %I.dbp6_0008_dashboard_structures
     SET is_approved = false
     WHERE structure_id = $1
       AND project_id = $2
       AND is_approved = true', TG_TABLE_SCHEMA
  ) USING (previous_row->>'structure_id')::uuid, NEW.project_id;

  RETURN NEW;
END;
$function$;
