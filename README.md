# ECR Beach Stays

Open this folder in your editor. The Next.js website runs from the project root. The Spring Boot API has its own Maven project in `backend/`.

## Start the website

Use Node.js 24 and npm. Run the following in the folder containing `package.json`.

```powershell
npm ci
npm run dev
```

Copy `.env.example` to `.env.local` and fill in the backend address, the Supabase project address and the Supabase **publishable** key. Without the key the website still works, but guests cannot register or sign in, and send a booking request instead of paying.

Start the backend as well (see [the backend guide](backend/README.md)). Prices, free dates, accounts and the admin panel come from it.

Open [localhost on port 3000](http://localhost:3000). Install dependencies once and repeat `npm run dev` when you resume work. If PowerShell blocks npm scripts, use `npm.cmd` in place of `npm`.

## Where to edit

| Path                                                | Purpose                                                                                                                                                     |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/page.jsx`, `app/layout.jsx`                    | Homepage and document layout                                                                                                                                |
| `app/[...path]/page.jsx`                            | Page routes, property pages and page metadata                                                                                                               |
| `app/components/`                                   | Page shell, opening film (`Intro`), villa sections, booking, payment, account, guide                                                                        |
| `app/components/Admin.jsx`, `app/components/admin/` | Admin panel, one export for each section                                                                                                                    |
| `app/components/ui.jsx`                             | Forms, tables, dialogs and loading states shared by booking, account and admin                                                                              |
| `app/lib/`                                          | Backend calls, sign-in, Razorpay, dates and money                                                                                                           |
| `app/styles/`                                       | `base.css` (colours, type, booking, forms), `connected.css` (account, admin), `villas.css` (the design), `admin.css` (the black, white and red admin panel) |
| `app/data.js`                                       | The seven villas: names, photos and room clips with captions, features, stories, routes                                                                     |
| `app/areas.js`                                      | The pages for places on ECR (Kovalam, Nemmeli, Mahabalipuram …): their words, questions and villas                                                          |
| `app/lib/seo.jsx`                                   | Title, description, share picture and business data of every page, as Google reads them                                                                     |
| `app/film.json`                                     | The owner's opening film with its cuts, and the shots of the wide villa films; read by `scripts/make_film.py` and the page                                  |
| `home video/`                                       | The owner's opening film as delivered; not in Git                                                                                                           |
| `public/media/`                                     | Photos (WebP), villa films, room clips and the two opening films (MP4)                                                                                      |
| `ui/`                                               | The owner's original photos and clips, source of all photos and films; not in Git                                                                           |
| `all-videos/`                                       | The owner's collected home page clips and walkthroughs, source of the wide villa films; not in Git                                                          |
| `scripts/`                                          | Media source map, web conversion and path verification                                                                                                      |
| `scripts/make_share.py`                             | Makes `public/share/` (pictures of shared links) and `app/favicon.ico` from the photos and the logo                                                         |
| `tests/`                                            | Browser tests for booking, accounts, admin, the chat, films, the gallery and page widths                                                                    |
| `backend/src/`                                      | Java API, database migrations and backend tests                                                                                                             |
| `archive/`                                          | Earlier versions; `design-until-2026-12-28/` is the whole design before this one                                                                            |

The export in `archive/previous-export/` is incomplete. Use the source in `app/` for development. Keep `archive/`, `ui/` (it holds an old backend copy with its passwords) and local environment files private. Only serve the generated website and its public assets.

## Design

The beach behind every page, darkened like the films, as the owner asked on 2026-12-29: one picture of palm leaves, turquoise sea and sand (`body::before` in `base.css`, `public/design/beach/`, wide for computers and upright for phones), and every field lets it through. The words are white, the last word of a name slanted and apricot, one coral (`#e32348`) for everything that books. Names stand in Fraunces capitals, all of them starting at the left, everything else in Inter Tight. The owner chose Canela and Neue Haas Grotesk (2026-12-29); these two free fonts stand in for them until web licences are bought, then only `app/layout.jsx` has to point to the new files. The look with Cormorant and Jost is in `archive/cormorant-until-2026-12-29` (it and older archives need `npm install @fontsource-variable/cormorant @fontsource-variable/jost`). Every photo and film, and the sun, has a thin white line around it (`--edge`). The owner wants no cream, no gradients, blur or glow, no pause buttons and no timelines on films. The picture is made from a public domain photo (CC0, rawpixel.com/image/5957303): levelled, a second branch added, the sand made white, and darkened so that white words stay readable; `python archive/beach-picture/make.py 0.36` makes it lighter or darker. The light version, with dark blue words, is in `archive/light-beach-until-2026-12-29`, the plum evening before it in `archive/evening-until-2026-12-29`.

The home page opens with a film over the whole screen. It is the owner's own film (`home video/`, 59 seconds, upright, 4K), whole and in its order, and goes round. The logo, the menu, the name with its places and the booking bar, clear glass with two fine white lines and creamy white words (`--cream`, used nowhere else), come in over it as soon as the page opens; for them the film is a little darker (`.film::after`, without a colour of its own). The earlier version, with ten seconds of film alone, is in `archive/film-alone-until-2026-12-29`. Computers and phones have their own movement (`villas.css`). Visitors who come back from another page of the website see the content at once; those who asked their device for less movement see the first picture. Computers get a wide film (1920x1080), phones an upright one (1080x1920), both with 60 pictures a second. `app/film.json` says how far down the picture the wide one looks in each scene. It shows only a slice of the upright picture, so seven of its eleven scenes take the same pictures from the clips in `ui/` the film was cut from, which hold more texture (`scripts/film-frames.json`); the others have no such clip. The film for phones is light (28 MB), and a phone held sideways gets a light wide one (`opening-low.mp4`, 1280x720, 18 MB), made from the wide film with FFmpeg.

Below the film each villa has its own arrangement (`House` in `Villas.jsx`): its name rises in large letters when it is reached, then its film, two photos in steps, and the details underneath in three columns under the pictures, each with a line and a heading and without a box: about the villa, its features with a small sign each, and the stay with the price and the buttons. The sides change from villa to villa. Before the villas an orange sun with rings of light stands over a sea of plain, see-through waves (`Sunset.jsx`) that roll while they are on the screen. The Villas page shows the same list.

Every villa has its own looping film. An upright one (`public/media/<villa>/film.mp4`) plays in the list and on phones at the top of the villa's page; computers see a wide one there (`film-wide.mp4`, cut by `scripts/make_film.py` from the shots under `villas` in `app/film.json`). Below it that page shows a looping clip of each room (`rooms` in `app/data.js`). Only films on the screen are loaded.

The About us page (`About.jsx`) opens with the film of Anu Garden and is laid out like a villa. It says only what the houses show; add facts about the company there when the owner gives them.

The Gallery page (`Gallery.jsx`, `gallery.css`) shows every photo and film from `ui/`, `all-videos/` and `home video/` once: a row of names (kinds of room, then the villas) and under it columns of pictures in their own shapes, three on computers and two on phones, more as the end comes near. A click opens a picture over the whole screen, with the one before and the next one. `app/gallery.json` is the list; `python scripts/make_gallery.py photos|films|list` makes the files in `public/media/gallery/` and the list (`TWICE` are doubles, `SHAKY` films the owner had taken out). Films have a small copy (`-small`) for the columns on phones. The owner adds photos and videos (up to 50 MB each) and takes any out at `/admin` under Gallery; those come from the backend and need no new build.

## Property media

| Folder in `ui/`      | Villa                                                        |
| -------------------- | ------------------------------------------------------------ |
| `Anu garden`         | Anu Garden                                                   |
| `villa1`             | Chess Villa                                                  |
| `Ruby-Edited`        | Moon View Resorts (its entrance sign says Ruby Beach County) |
| `Sea24-Edited`       | Sky Heaven                                                   |
| `28 and 35`          | VNCT Villa 28 and Row Villa 35 (28 and 35 Beach Boulevard)   |
| `White-Villa-Edited` | White Villa                                                  |

Confirm the display names before publication. The VNCT houses have their own outside photos, matched by the number on the gate; the inside photos and clips are shared, because it is not known which house they show.

The originals have no video of any bathroom, of the front of Anu Garden, Chess Villa, Moon View and the VNCT houses, or of the bedrooms and kitchen of Chess Villa. Those clips are photos seen through a slowly moving camera (`photo` in `scripts/media-sources.json`); put a real video there to replace one.

- `npm run check:media` checks that every file is there and counts files the website does not use.
- `npm run prepare:media` makes the photos from `ui/`, as listed under `photos` in `scripts/media-sources.json`. Existing files are kept; delete one to have it made again. For a new photo, add it to that list and to the villa in `app/data.js`.
- `python scripts/clean_photos.py` takes the grain out of the dim photos listed as `clean` in `media-sources.json` and keeps the copies in `cleaned/`; run it before the two scripts that use them.
- `python scripts/make_clips.py` makes the room clips (`shots`) and the villa films (`films`, joined from those shots): steadied, 60 pictures a second, going round without a jump. `python scripts/make_film.py opening` makes the two opening films from the owner's film (`scripts/sharper.py` rebuilds the fine detail of the wide one on the graphics card); with the name of a villa it cuts that villa's wide film from the shots in `app/film.json`. All of them need FFmpeg (`FFMPEG_PATH`; `make_clips.py` one with vid.stab), opencv-python and numpy; `sharper.py` also onnxruntime-directml.
- The logo is the owner's picture of 2026-12-29 (`archive/new-logo-original.jpg`), drawn as sharp shapes in `public/brand/` without its white background: the badge in its own blue and orange with a thin white edge, the words white for the dark pages. `Logo` in `ui.jsx` puts the parts one behind the other, so the logo is solid and turns by itself (`base.css`). `app/icon.png` and `app/apple-icon.png` are the badge alone. The logo before it is in `archive/old-logo-until-2026-12-29`.

## Backend

Use Java 21 and the Maven wrapper in `backend/`. For local tests, run `cd backend` and then `.\mvnw.cmd test`. The tests use temporary PostgreSQL databases. See [the backend guide](backend/README.md) for API configuration, authentication and deployment.

Verify the target database before starting the API. Startup runs database migrations. Keep credentials in `backend/.env` and use `backend/.env.example` as the shareable template.

### Before the first real booking

1. The Supabase publishable key is in `.env.local` (needed again on the hosting). In Supabase, under Authentication > URL Configuration, set the Site URL and add the website's `/account` address to the redirect URLs, for example `http://localhost:3000/account`.
2. New guests are signed in as soon as they register: **Confirm email** is off (Authentication > Sign In / Providers > User Signups), so nobody checks that an address is real. Emails to reset a password still need an SMTP service under Authentication > Emails, because Supabase's own service only writes to members of the Supabase team.
3. The seven villas are in the live database with the owner's prices, times, guest numbers and facilities of 2026-12-30 (`backend/data/villas-2026-12-30.sql`). Change prices and times at `/admin` under Prices and times, the rest under Villas, and the features on the home page under Home page. The advance is 50 % for an entire villa and ₹500 for a couple room; there is no tax and no deposit (confirmed by the owner on 2026-12-31). Prices and times asks only for what the owner uses: four night prices, guests on Saturday, the advance, the couple room, and special dates. Under Villas, Close shuts a villa or single rooms for chosen dates. Cancelled bookings are not refunded, and to cancel, guests contact the owner: the sentence stands once in `app/data.js` (`cancelling`) and is used in the booking, the account, the chat and the guide. Terms, Privacy and Cancellation (`/terms`, `/privacy`, `/cancellation`) are in `app/components/Policies.jsx`; when the words change, change the date there too. They are linked on the Contact page, before booking and before registering.
4. The phones, WhatsApp numbers and Instagram of the Contact page stand in `app/data.js` (`contact`). The contact form opens WhatsApp at the main number with the guest's name, phone, villa, date and message; the guest presses Send there. The same query is also kept for the owner in the admin panel under Queries. Another `phone`, `whatsapp`, `email` or `address` in `ecr.site_content` under the key `contact` goes before them.
5. Add the Razorpay keys to `backend/.env`. Until then guests send booking requests, which arrive under Enquiries.

The cat in the corner of every guest page is the chat (`app/components/Chat.jsx`). Its answers come from rules in `app/lib/answers.js`, not from an outside AI service: prices, free dates, times, guest limits and facilities are read from the backend for every question, so a change in the admin panel counts at once. Weekdays (Monday to Thursday), weekends (Friday to Sunday), weeks and months are answered night by night, with the exact price of each night (`GET /api/public/properties/{id}/availability?prices=true`). What it does not know it says, and gives both phone numbers and a form whose query arrives under Queries. When the backend cannot be reached it gives the numbers too. The pictures of the cat are cut into layers by `scripts/cat_layers.py`.

Everyone may look around and choose dates. After check-in and check-out the website asks for an account (a new one first, or a sign-in), because every booking and request belongs to an account, where guests find it again. No link leads to the admin panel: staff type `/admin`, and whoever works here sees only the panel, never the guest pages. Guests follow their requests and bookings under Track Your Booking (`/account`). "Make this booking" on a request turns it into a booking of that guest. The owner can delete requests and those bookings that no money was received for. After check-in and check-out, the villas that also let rooms by the day (those with a day price: Moon View, Sky Heaven, VNCT Villa 28 and Row Villa 35) ask whether it is the entire villa or a couple room; the couple room is for the day of arrival, and choosing the same date twice is enough for it. Taken dates can be picked, and the guest is then told so. A date is crossed out when nothing is left on it; a dot means that a room is taken, so that only couple rooms are free. Rooms are always closed for certain dates, under Availability or with Close room on the villa's page. Prices can differ for each night of the week, named after the evening of arrival, with their own guest limit. A day visit is a room for a few hours; it keeps the whole villa from being sold for the night before and the night after.

A villa's own page (photos, story, place and its Google Maps link) is built from `app/data.js`; the chat gives the same links. A villa that is only added in the admin panel has no page until it is added there and the website is built again.

## Build and preview

Set `NEXT_PUBLIC_SITE_URL` to the production origin before building for a domain. From the project root run `npm run build`, then `npm start`. Visit [the production preview](http://localhost:4173). The `PORT` variable changes its port.

The preview server's `/api/health` covers the static server only.

After a build, `npm run check:search` reads all pages like a search engine: own title and description, one heading, share picture, sitemap, no dead links.

The website goes online through Cloudflare after every push to `main`: see [the Cloudflare guide](cloudflare/README.md).

## Tests

The browser tests use Google Chrome and a local stack: the real backend with a temporary database, a stand-in for Supabase login and a stand-in for Razorpay. It never touches the live database. Stop a running backend first, because the stack uses port 8080 too.

```powershell
# Terminal 1: wait for LOCAL STACK READY
cd backend
.\mvnw.cmd spring-boot:test-run "-Dspring-boot.run.main-class=com.ecrbeachstays.LocalStack"

# Terminal 2
npm run build:local
npm start

# Terminal 3
npm run test:booking
npm run test:account
npm run test:admin
npm run test:chat
npm run test:pages
npm run test:films
npm run test:gallery
npm test
```

To keep the real backend running on 8080 meanwhile, start the local stack with `-Dapi.port=8090`, build with that address and set `API=http://localhost:8090` for the tests. Restart the local stack before a second full run, or set `SHIFT` to a number of days to move all stays. Add a part of a name to run one test, for example `npm run test:booking -- "two guests"`. On a computer short of memory, set `AT_ONCE` to 1 and run one suite after another; a browser tab that crashes for lack of memory looks like a failed test. Screenshots go to `test-results/`. Run `npm run build` afterwards, so that `out/` uses your own settings again. To try the website by hand on the local stack, sign in as `owner@example.com` or `guest@example.com` with the password `password123`.
