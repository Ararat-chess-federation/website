# Original logo

The regular logo and favicon, kept while the holiday (Santa hat) version is live.

To switch back after New Year:

```sh
cd frontend
cp public/original-logo/logo.webp public/logo.webp
cp public/original-logo/favicon.ico app/favicon.ico
```

`Logo.tsx` can stay as it is (`width={50} height={50}` works for both versions).
