-- Add the Brief Reviewer role. The new enum value is used in the following migration.
alter type public.app_role add value if not exists 'brief_reviewer';
