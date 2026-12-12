insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'Pdfs',
  'Pdfs',
  false,
  62914560,
  array['application/pdf','image/png']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Aurore private bucket read"
on storage.objects
for select
to authenticated
using (
  (
    bucket_id = 'Pdfs'
    and (public.is_admin() or (storage.foldername(name))[2] = (select auth.uid())::text)
  )
  or (
    bucket_id = 'source-library'
    and public.is_admin()
  )
);

create policy "Aurore private bucket insert"
on storage.objects
for insert
to authenticated
with check (
  bucket_id in ('Pdfs','source-library')
  and public.is_admin()
  and (bucket_id <> 'Pdfs' or lower(storage.extension(name)) = 'pdf')
);

create policy "Aurore private bucket update"
on storage.objects
for update
to authenticated
using (
  bucket_id in ('Pdfs','source-library')
  and public.is_admin()
)
with check (
  bucket_id in ('Pdfs','source-library')
  and public.is_admin()
  and (bucket_id <> 'Pdfs' or lower(storage.extension(name)) = 'pdf')
);

create policy "Aurore private bucket delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id in ('Pdfs','source-library')
  and public.is_admin()
);
