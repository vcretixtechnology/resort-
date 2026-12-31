-- Photos and videos the owner adds to the gallery: a small picture for the wall (for a video, a still of it) and the shape,
-- so that the page can keep the place before the file has come. `category` holds the room, for example 'pool'.
alter table ecr.media
  add column preview_key text,
  add column width  int check (width > 0),
  add column height int check (height > 0);
