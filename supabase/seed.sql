-- Optional local-development seed. Run after creating a test user in Supabase Auth.
-- The authenticated user should call: select public.create_organization('EC Creative Studios', 'ec-creative-studios');

insert into public.email_templates (organization_id, name, subject, body_html, category)
select id, 'New inquiry confirmation', 'We received your inquiry, {{client.first_name}}',
  '<p>Hi {{client.first_name}},</p><p>Thank you for reaching out. We received your inquiry and will be in touch within one business day.</p>', 'inquiry'
from public.organizations where slug = 'ec-creative-studios'
on conflict do nothing;

insert into public.forms (organization_id, name, slug, type, status, confirmation_message)
select id, 'General inquiry', 'general-inquiry', 'inquiry', 'published', 'Thank you. Your inquiry is safely in our studio inbox.'
from public.organizations where slug = 'ec-creative-studios'
on conflict (organization_id, slug) do nothing;
