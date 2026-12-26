# The tags name the version for humans and Dependabot, the digests fix the content.
FROM node:24-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6 AS base
WORKDIR /app
RUN corepack enable
COPY .npmrc package.json pnpm-lock.yaml pnpm-workspace.yaml ./

FROM base AS build
# The only script would install Git hooks.
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN pnpm build
RUN mkdir /data
# The font licenses ask that their text goes wherever the fonts go.
RUN mkdir /licenses && cd node_modules/@fontsource-variable && \
  for font in *; do cp "$font/LICENSE" "/licenses/$font.txt" || exit 1; done

FROM base AS dependencies
RUN pnpm install --frozen-lockfile --ignore-scripts --prod
# The same for the libraries that process pictures. Their list names all parts and licenses.
# HarfBuzz and what is compiled together with it are a part of harfbuzzjs, which does not contain
# their licenses.
COPY src/lib/server/licenses /licenses/
RUN cp node_modules/sharp/LICENSE /licenses/sharp.txt && \
  for name in harfbuzzjs uqr; do cp "node_modules/$name/LICENSE" "/licenses/$name.txt" || exit 1; done && \
  cp node_modules/.pnpm/node_modules/@img/sharp-libvips-linux-*/README.md /licenses/libvips.txt && \
  for name in LGPL-3 GPL-3; do cp "/usr/share/common-licenses/$name" "/licenses/$name.txt" || exit 1; done

# Contains Node and nothing else: no shell, no package manager.
FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe
# WORKDIR gives the folder to the current user. The app must not own its own code.
USER 0
WORKDIR /app
# The adapter would stop at 512 KB, which is too little for pictures.
ENV NODE_ENV=production BODY_SIZE_LIMIT=12M
COPY package.json ./
COPY drizzle ./drizzle
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY --from=build /licenses ./licenses
COPY --from=dependencies /licenses ./licenses
# The only place for files that must last, and the only one the app may write to.
COPY --from=build --chown=65532:65532 /data /data
USER 65532:65532
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --start-interval=2s \
  CMD ["/nodejs/bin/node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT ?? 3000}/healthz`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["build/index.js"]
