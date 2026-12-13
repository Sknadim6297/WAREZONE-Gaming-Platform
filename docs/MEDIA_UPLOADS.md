# Image uploads and media hosting

Authenticated clients submit one multipart `image` to `POST /api/upload`. The response includes `url`, `path` and `filename`. Prefer storing **`path`** (`/uploads/...`) in MongoDB so hosts can change without rewriting records.

Bytes are stored in MongoDB (`UploadedFile`) so they survive Hostinger redeploys (disk `uploads/` is not shipped in the Hostinger zip). The API serves `/uploads/:filename` from Mongo first, then legacy disk as a read-only fallback.

The API accepts JPEG, PNG, WebP and GIF and verifies the format from the bytes. It re-encodes decoded pixels, applies JPEG orientation, and strips source metadata. The input and output limits are 4 MiB each. The dimensions are limited to 8,192 pixels per side, 12 million pixels across all frames, and 100 frames. Standard GIF and WebP animation are supported. Animated PNG is decoded as a still image.

Existing timestamp-based URLs continue to resolve when the binary exists in Mongo or on disk. The app and API rewrite stale `sk-win-api.onrender.com` / `sk-win-media.onrender.com` upload hosts to `PUBLIC_BASE_URL`. Unsupported extensions, invalid images and files that exceed the safety limits return 404.

## Deployment (Hostinger — default)

1. Set `PUBLIC_BASE_URL=https://api.nazora.tech`. **Leave `MEDIA_PUBLIC_ORIGIN` unset** so the API serves `/uploads` same-origin from MongoDB.
2. Keep `PAYMENT_ENABLED=false` and `ZAPUPI_ENABLED=false` until payment go-live approval.
3. After deploy, verify: `curl -I https://api.nazora.tech/uploads/<filename-from-admin>`.
4. Optional one-shot: `node backend/scripts/migrate-uploads-to-mongo.js` on a machine with Atlas access to import any remaining local `backend/uploads/*` into Mongo (never deletes disk files).

## Optional dedicated media host

1. Provision `sk-win-media` (or `media.nazora.tech`) running `backend/mediaServer.js` with the same `MONGODB_URI`.
2. Set API `MEDIA_PUBLIC_ORIGIN` to that HTTPS origin (no path). The API then redirects `/uploads` to the media host.
3. `MEDIA_PUBLIC_ORIGIN` must differ from the API origin; invalid values fail closed with 503.
