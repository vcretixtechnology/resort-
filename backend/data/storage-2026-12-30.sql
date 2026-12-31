-- Where the owner's own photos and videos are kept: a public bucket in Supabase Storage. Run once in the Supabase SQL editor,
-- after the backend has made its tables. Running it again changes nothing.
-- Everyone can see a file by its address. Only the owner, and managers for their own villas, can add, list or delete.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gallery', 'gallery', true, 52428800,
        array['image/jpeg','image/png','image/webp','image/avif','video/mp4','video/webm','video/quicktime'])
on conflict (id) do nothing;

create or replace function ecr.may_edit_gallery(file text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select file ~ '^villas/[0-9a-f-]{36}/[0-9a-f-]{36}\.[a-z0-9]+$' and exists (
    select 1 from ecr.profiles p
    where p.id = (select auth.uid()) and p.active
      and (p.role = 'OWNER' or p.role = 'MANAGER' and exists (
        select 1 from ecr.staff_properties s where s.user_id = p.id and s.property_id::text = split_part(file, '/', 2))))
$$;
revoke all on function ecr.may_edit_gallery(text) from public;
grant execute on function ecr.may_edit_gallery(text) to authenticated;

drop policy if exists "Staff add gallery files" on storage.objects;
create policy "Staff add gallery files" on storage.objects for insert to authenticated
  with check (bucket_id = 'gallery' and ecr.may_edit_gallery(name));
drop policy if exists "Staff find gallery files" on storage.objects;
create policy "Staff find gallery files" on storage.objects for select to authenticated
  using (bucket_id = 'gallery' and ecr.may_edit_gallery(name));
drop policy if exists "Staff delete gallery files" on storage.objects;
create policy "Staff delete gallery files" on storage.objects for delete to authenticated
  using (bucket_id = 'gallery' and ecr.may_edit_gallery(name));
