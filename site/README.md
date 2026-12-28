# BMAD-Comms landing page

The one-page site for https://bmad-comms.netlify.app. React, Vite and TypeScript, with no runtime services.

```bash
npm ci          # install exactly what package-lock.json lists
npm run dev     # local dev server
npm run build   # type-check and build into dist/
npx vite preview --port 4317 --strictPort   # serve the built site
```

- Copy lives in `src/content.ts`; the page layout is `src/App.tsx`; styles are `src/styles.css`.
- Screenshots are in `public/shots/` (WebP, made from made-up demo chats: the chat, the hub, and the chat switcher). `public/og.jpg` is the 1200×630 Open Graph image.
- `netlify.toml` builds this folder: set the Netlify site's base directory to `site/`. Its `ignore` command skips builds for pushes that change nothing here.
- The `og:image` and canonical URLs in `index.html` are absolute (`https://bmad-comms.netlify.app/`), because social crawlers need that. Change them if the site moves to another domain.
