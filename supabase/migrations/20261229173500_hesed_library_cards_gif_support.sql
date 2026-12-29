-- Allow animated GIF images in the library carousel, matching the public ad uploader.
alter table public.hesed_library_cards
  drop constraint if exists hesed_library_cards_file_type_check;

alter table public.hesed_library_cards
  add constraint hesed_library_cards_file_type_check
  check (file_type in (
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/zip',
    'image/jpeg', 'image/png', 'image/webp', 'image/gif'
  ));
