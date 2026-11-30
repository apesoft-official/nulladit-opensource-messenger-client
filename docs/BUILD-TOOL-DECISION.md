# Browser build-tool decision

**Decision: remove Vite from the public browser client.**

The previous manifest declared `vite: ^7.0.0`. The recorded production build resolved Vite 7.3.8. Vite 7.3.8's official package manifest lists these direct build-tool dependencies: esbuild, fdir, picomatch, postcss, rollup, and tinyglobby, with fsevents optional on supported platforms. They were part of the build chain, not the encrypted-messaging runtime, but they still increased the source and dependency surface of every browser build.

The official Vite advisory [GHSA-p4f5-76q4-ffq7](https://github.com/vitejs/vite/security/advisories/GHSA-p4f5-76q4-ffq7) describes a dev-server remote-code-execution issue in affected Vite versions through 7.3.7, fixed in 7.3.8. Its exposure required the development server to be network-accessible; a production `vite build` alone is not that vulnerable server. The Vite 7.3.8 dependency list is available in the [upstream package manifest](https://github.com/vitejs/vite/blob/v7.3.8/packages/vite/package.json).

This repository replaces Vite with a small project-owned Node.js build script. It copies native JavaScript modules, CSS, public assets, and the pinned runtime cryptography packages into a static `dist/` directory, then generates an import map from the packages' declared ESM exports. It uses Node built-ins only and introduces no bundler, dev server, build-time network fetch, or code-generation dependency. Runtime cryptography remains pinned in the lockfile.

This is a build-tool change, not a cryptographic implementation change. Browser ESM support, dependency integrity, release provenance, wallet authentication, encryption interoperability, and production HTTPS behavior still require their respective evidence. A successful build cannot establish a live deployment or secure messaging.
