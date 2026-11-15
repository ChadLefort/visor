# The one environment visual baselines are made and compared in, locally and in CI. The tag pins
# Chromium, its fonts and Node; it matches the pinned @playwright/test. apps/app/e2e/container.ts runs it as
# linux/arm64: native on Apple Silicon, where Bun crashes under Docker's amd64 emulation, and on
# GitHub's arm64 runners. Chromium on amd64 can antialias text differently, so don't mix the two.
FROM mcr.microsoft.com/playwright:v1.65.1-noble

# The Bun this checkout runs on; the image already has Git for the demo's repository.
RUN npm install --global bun@1.4.4 && bun --version

ENV VISOR_E2E_VISUAL=1
