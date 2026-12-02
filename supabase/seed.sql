-- Demo domain data for the Construction project. Idempotent. Run after the
-- migrations (Supabase SQL editor, or `supabase db reset` which runs seed.sql).
-- Demo auth users are created separately by scripts/seed-users.mjs, which also
-- writes user_profiles and user_firm_clients for them.

insert into firm_clients (id, name, type, pwcr_number) values
  ('11111111-1111-1111-1111-111111111101', 'Harland Builders Inc.', 'General contractor', '1000012345'),
  ('11111111-1111-1111-1111-111111111102', 'Soleado Electric LLC', 'Electrical subcontractor', '1000098765')
on conflict (id) do nothing;

insert into projects (id, firm_client_id, name, awarding_body, county, dir_project_id, status, bid_advertised_on) values
  ('22222222-2222-2222-2222-222222222201', '11111111-1111-1111-1111-111111111101',
   'Cedar Creek Elementary, Gym Modernization', 'Cedar Valley USD', 'Sacramento', 'PWC-100-497213', 'active', '2026-09-15')
on conflict (id) do nothing;

insert into determinations (id, craft, classification, county, det_code, effective_on, expires_on, base_rate_cents, fringe_rate_cents, version, source_url) values
  ('33333333-3333-3333-3333-333333333301', 'Carpenter', 'Carpenter (Journeyman)', 'Sacramento', 'C-23-31-2026-2', '2026-09-01', '2027-06-30', 4500, 3000, 2, 'https://www.dir.ca.gov/OPRL/DPreWageDetermination.htm'),
  ('33333333-3333-3333-3333-333333333302', 'Electrician', 'Inside Wireman (Electrician)', 'Alameda', 'C-16-77-2026-2', '2026-09-01', '2027-02-28', 5200, 2800, 2, 'https://www.dir.ca.gov/OPRL/DPreWageDetermination.htm'),
  ('33333333-3333-3333-3333-333333333303', 'Laborer', 'Laborer, Group 1', 'Statewide', 'C-61-X-2026-2', '2026-09-01', '2027-06-30', 3800, 2450, 2, 'https://www.dir.ca.gov/OPRL/DPreWageDetermination.htm'),
  ('33333333-3333-3333-3333-333333333304', 'Cement Mason', 'Cement Mason', 'Sacramento', 'C-09-12-2026-2', '2026-09-01', '2027-06-30', 4000, 2800, 2, 'https://www.dir.ca.gov/OPRL/DPreWageDetermination.htm'),
  ('33333333-3333-3333-3333-333333333305', 'Roofer', 'Roofer', 'Placer', 'C-39-X-2026-2', '2026-09-01', '2027-06-30', 4100, 2600, 2, 'https://www.dir.ca.gov/OPRL/DPreWageDetermination.htm'),
  ('33333333-3333-3333-3333-333333333306', 'Carpenter', 'Apprentice Carpenter, period 3 (70%)', 'Sacramento', 'C-23-31-2026-2A', '2026-09-01', '2027-06-30', 3150, 3000, 2, 'https://www.dir.ca.gov/OPRL/PWAppWage/PWAppWageStart.asp'),
  ('33333333-3333-3333-3333-333333333307', 'Electrician', 'Apprentice Wireman, period 2 (65%)', 'Alameda', 'C-16-77-2026-2A', '2026-09-01', '2027-02-28', 3380, 2800, 2, 'https://www.dir.ca.gov/OPRL/PWAppWage/PWAppWageStart.asp')
on conflict (id) do nothing;

insert into workers (id, firm_client_id, name, ssn_last4, default_classification) values
  ('44444444-4444-4444-4444-444444444401', '11111111-1111-1111-1111-111111111101', 'M. Delgado', '4821', 'Carpenter (Journeyman)'),
  ('44444444-4444-4444-4444-444444444402', '11111111-1111-1111-1111-111111111101', 'J. Okafor', '7310', 'Inside Wireman (Electrician)'),
  ('44444444-4444-4444-4444-444444444403', '11111111-1111-1111-1111-111111111101', 'S. Whitfield', '2298', 'Laborer, Group 1'),
  ('44444444-4444-4444-4444-444444444404', '11111111-1111-1111-1111-111111111101', 'R. Castellanos', '5540', 'Cement Mason'),
  ('44444444-4444-4444-4444-444444444405', '11111111-1111-1111-1111-111111111101', 'T. Nguyen', '6677', 'Apprentice Carpenter, period 3 (70%)')
on conflict (id) do nothing;

insert into payrolls (id, project_id, week_ending, payroll_number, status) values
  ('55555555-5555-5555-5555-555555555501', '22222222-2222-2222-2222-222222222201', '2026-11-29', 14, 'draft')
on conflict (id) do nothing;

insert into payroll_lines (id, payroll_id, worker_id, classification, determination_id, hours_by_day_json) values
  ('66666666-6666-6666-6666-666666666601', '55555555-5555-5555-5555-555555555501', '44444444-4444-4444-4444-444444444401', 'Carpenter (Journeyman)', '33333333-3333-3333-3333-333333333301', '[8,8,10,8,8,0,0]'::jsonb),
  ('66666666-6666-6666-6666-666666666602', '55555555-5555-5555-5555-555555555501', '44444444-4444-4444-4444-444444444402', 'Inside Wireman (Electrician)', '33333333-3333-3333-3333-333333333302', '[0,11,8,8,8,0,0]'::jsonb),
  ('66666666-6666-6666-6666-666666666603', '55555555-5555-5555-5555-555555555501', '44444444-4444-4444-4444-444444444403', 'Laborer, Group 1', '33333333-3333-3333-3333-333333333303', '[8,8,8,8,8,0,0]'::jsonb),
  ('66666666-6666-6666-6666-666666666604', '55555555-5555-5555-5555-555555555501', '44444444-4444-4444-4444-444444444404', 'Cement Mason', '33333333-3333-3333-3333-333333333304', '[10,10,10,10,0,0,0]'::jsonb),
  ('66666666-6666-6666-6666-666666666605', '55555555-5555-5555-5555-555555555501', '44444444-4444-4444-4444-444444444405', 'Apprentice Carpenter, period 3 (70%)', '33333333-3333-3333-3333-333333333306', '[8,8,8,0,0,0,0]'::jsonb)
on conflict (id) do nothing;

insert into audit_requests (firm_client_id, project_id, from_party, request_text, received_on, due_on, status) values
  ('11111111-1111-1111-1111-111111111101', '22222222-2222-2222-2222-222222222201', 'DIR Labor Commissioner', 'Certified payroll records, Cedar Creek weeks 9 to 12', '2026-11-24', '2026-12-04', 'open')
on conflict do nothing;
