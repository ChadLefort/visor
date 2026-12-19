# Builds and smoke-tests the Linux desktop app, so the host needs no desktop libraries:
#   docker build -f apps/app/desktop/linux.Dockerfile -t visor-desktop-linux .
FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive

# What Electrobun's Linux wrapper and CEF link against, the compiler for the launcher, librsvg's
# converter for the icon, bubblewrap for the command sandbox, and Xvfb with screenshots for the
# smoke test.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl file git unzip xz-utils zstd build-essential librsvg2-bin \
    libgtk-3-0t64 libwebkit2gtk-4.1-0 libayatana-appindicator3-1 librsvg2-2 \
    libnss3 libatk-bridge2.0-0t64 libcups2t64 libxcomposite1 libxdamage1 libxrandr2 \
    libgbm1 libxkbcommon0 libasound2t64 libxss1 libdrm2 libpango-1.0-0 libnotify-bin \
    xvfb xauth x11-apps imagemagick dbus-x11 bubblewrap \
  && rm -rf /var/lib/apt/lists/*

# Bun 1.5.0, like CI and package.json's engines, at a pinned release and checksum.
# The app bundles this Bun. It answers to `node` too, for the Electrobun scripts that ask for it.
ARG BUN_ZIP=https://github.com/oven-sh/bun/releases/download/bun-v1.5.0/bun-linux-x64.zip
ARG BUN_SHA256=a88270d43012c3dd0bf41f1977af753851c383b179c889ae1dba822c43533b8e
RUN curl -fsSL "$BUN_ZIP" -o /tmp/bun.zip \
  && echo "$BUN_SHA256  /tmp/bun.zip" | sha256sum -c - \
  && unzip -q /tmp/bun.zip -d /tmp \
  && install -m 0755 /tmp/bun-linux-x64/bun /usr/local/bin/bun \
  && ln -s bun /usr/local/bin/node \
  && rm -rf /tmp/bun.zip /tmp/bun-linux-x64

# nFPM, which packs the app as a .deb, an .rpm and an Arch package, at a pinned release and checksum.
ARG NFPM=https://github.com/goreleaser/nfpm/releases/download/v2.48.0/nfpm_2.48.0_Linux_x86_64.tar.gz
ARG NFPM_SHA256=6d7f9a28b2f397934403950fcbba83f598b08d02edbe79a0815b3b4897341750
RUN curl -fsSL "$NFPM" -o /tmp/nfpm.tgz \
  && echo "$NFPM_SHA256  /tmp/nfpm.tgz" | sha256sum -c - \
  && tar -xzf /tmp/nfpm.tgz -C /usr/local/bin nfpm \
  && rm /tmp/nfpm.tgz

# Visor ties its private profile to the machine, which on Linux is /etc/machine-id; containers start
# without one, desktops always have it.
RUN tr -d - < /proc/sys/kernel/random/uuid > /etc/machine-id

RUN useradd --create-home builder
USER builder
WORKDIR /home/builder/pi
