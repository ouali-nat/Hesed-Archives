insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'travaux-images',
  'travaux-images',
  true,
  5242880,
  array['image/jpeg','image/png','image/webp','image/gif']::text[]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "eneles_travaux_images_upload_own_folder"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'travaux-images'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
