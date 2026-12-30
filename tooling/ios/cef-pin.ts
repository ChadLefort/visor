// oxlint-disable-next-line visor/comments -- minimal build for Apple silicon from https://cef-builds.spotifycdn.com, which publishes a SHA-1; this SHA-256 is of the file matching it
export const CEF = {
  version: '156.0.7',
  build: '156.0.7+g47dbc1d+chromium-156.0.8078.17',
  sha256: 'd9a4e98dfde499bfecc49ec2290395fbfffc3923fed5f967bb95c6e05e03e903',
};

// oxlint-disable-next-line visor/comments -- `early-malloc-zone.c` registers it, and Chromium looks it up by name (early_zone_registration_utils_apple.h) to load safely beside threads
export const EARLY_MALLOC_ZONE = 'DelegatingDefaultZoneForPartitionAlloc';
