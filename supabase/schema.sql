-- ============================================================================
-- VOUCHRA FULL-STACK POSTGRESQL SCHEMA (SUPABASE)
-- Run this once in your Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Audit Packets Table (3-Way Reconciliation Records)
create table if not exists public.audit_packets (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references auth.users(id) on delete cascade not null,
  packet_code text not null,
  vendor text not null,
  buyer text not null default 'Headquarters AP',
  invoice_no text not null,
  waybill_no text not null,
  po_no text default 'PO-AUTO',
  status text not null default 'flagged' check (status in ('flagged', 'cleared', 'resolved')),
  total_invoiced numeric not null default 0,
  total_approved numeric not null default 0,
  leakage_prevented numeric not null default 0,
  ai_confidence numeric default 99.6,
  source text default 'manual',
  items jsonb not null default '[]'::jsonb,
  file_url text,
  file_name text,
  created_at timestamptz default now()
);

-- 2. Debit Notes Table
create table if not exists public.debit_notes (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references auth.users(id) on delete cascade not null,
  packet_id uuid references public.audit_packets(id) on delete cascade,
  debit_note_code text not null,
  vendor text not null,
  amount numeric not null default 0,
  reason text not null,
  status text not null default 'issued',
  created_at timestamptz default now()
);

-- 3. Grant API role privileges & Enable Row Level Security (RLS)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.audit_packets to authenticated;
grant select, insert, update, delete on public.debit_notes to authenticated;

alter table public.audit_packets enable row level security;
alter table public.debit_notes enable row level security;

create policy "Users view own packets"
  on public.audit_packets for select
  using (auth.uid() = user_id);

create policy "Users insert own packets"
  on public.audit_packets for insert
  with check (auth.uid() = user_id);

create policy "Users update own packets"
  on public.audit_packets for update
  using (auth.uid() = user_id);

create policy "Users delete own packets"
  on public.audit_packets for delete
  using (auth.uid() = user_id);

create policy "Users view own debit notes"
  on public.debit_notes for select
  using (auth.uid() = user_id);

create policy "Users insert own debit notes"
  on public.debit_notes for insert
  with check (auth.uid() = user_id);

-- 4. Storage Bucket for Uploaded Invoices & Gate Waybills
insert into storage.buckets (id, name, public)
values ('documents', 'documents', false)
on conflict (id) do nothing;

create policy "Authenticated users upload documents"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'documents' and auth.uid()::text = (storage.foldername(name))[1]);

create policy "Authenticated users read own documents"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'documents' and auth.uid()::text = (storage.foldername(name))[1]);
