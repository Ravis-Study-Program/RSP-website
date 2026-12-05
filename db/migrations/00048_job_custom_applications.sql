-- +goose Up
ALTER TABLE app.job_applications
  ALTER COLUMN position_id DROP NOT NULL,
  ADD COLUMN custom_company_name text CHECK (custom_company_name IS NULL OR length(trim(custom_company_name)) BETWEEN 1 AND 120),
  ADD COLUMN custom_company_category text CHECK (custom_company_category IS NULL OR custom_company_category IN ('faang', 'big_tech', 'quant', 'other')),
  ADD COLUMN custom_title text CHECK (custom_title IS NULL OR length(trim(custom_title)) BETWEEN 1 AND 300),
  ADD COLUMN custom_job_type text CHECK (custom_job_type IS NULL OR custom_job_type IN ('intern', 'grad', 'experienced')),
  ADD COLUMN custom_application_url text CHECK (custom_application_url IS NULL OR length(custom_application_url) <= 2048),
  ADD COLUMN custom_locations text[] CHECK (custom_locations IS NULL OR cardinality(custom_locations) <= 20),
  ADD COLUMN custom_notes text CHECK (custom_notes IS NULL OR length(custom_notes) <= 10000);

ALTER TABLE app.job_applications
  ADD CONSTRAINT job_applications_target_check CHECK (
    (
      position_id IS NOT NULL
      AND custom_company_name IS NULL
      AND custom_company_category IS NULL
      AND custom_title IS NULL
      AND custom_job_type IS NULL
      AND custom_application_url IS NULL
      AND custom_locations IS NULL
      AND custom_notes IS NULL
    )
    OR
    (
      position_id IS NULL
      AND NOT share_progress
      AND custom_company_name IS NOT NULL
      AND custom_company_category IS NOT NULL
      AND custom_title IS NOT NULL
      AND custom_job_type IS NOT NULL
      AND custom_application_url IS NOT NULL
      AND custom_locations IS NOT NULL
      AND custom_notes IS NOT NULL
    )
  );

-- +goose Down
DELETE FROM app.job_applications WHERE position_id IS NULL;
ALTER TABLE app.job_applications
  DROP CONSTRAINT job_applications_target_check,
  DROP COLUMN custom_notes,
  DROP COLUMN custom_locations,
  DROP COLUMN custom_application_url,
  DROP COLUMN custom_job_type,
  DROP COLUMN custom_title,
  DROP COLUMN custom_company_category,
  DROP COLUMN custom_company_name,
  ALTER COLUMN position_id SET NOT NULL;
