-- Add the six subject marks to each issued trial exam certificate.
ALTER TABLE public.trial_exam_certificates
ADD COLUMN IF NOT EXISTS subject_scores jsonb NOT NULL DEFAULT '[]'::jsonb;
