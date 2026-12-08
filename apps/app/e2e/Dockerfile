# The one environment visual baselines are made and compared in, locally and in CI. container.ts
# passes the root package.json's Playwright, whose image pins Chromium, its fonts and Node, and runs
# it as linux/arm64: native on Apple Silicon, where Bun crashes under Docker's amd64 emulation, and on
# GitHub's arm64 runners. Chromium on amd64 can antialias text differently, so don't mix the two.
ARG PLAYWRIGHT_VERSION
FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble

# The image already has Git for the demo's repository.
ARG BUN_VERSION
RUN npm install --global bun@${BUN_VERSION} && bun --version

ENV VISOR_E2E_VISUAL=1
