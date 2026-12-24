// oxlint-disable-next-line visor/comments -- where these come from
// The minimal Chromium Embedded Framework build for Apple silicon from https://cef-builds.spotifycdn.com,
// which publishes a SHA-1. This SHA-256 is of the file that matches it.
export const CEF = {
  version: '156.0.7',
  build: '156.0.7+g47dbc1d+chromium-156.0.8078.17',
  sha256: 'd9a4e98dfde499bfecc49ec2290395fbfffc3923fed5f967bb95c6e05e03e903',
};

// oxlint-disable-next-line visor/comments -- Chromium looks this name up in early_zone_registration_utils_apple.h
/** The malloc zone `early-malloc-zone.c` registers, which Chromium has to know to load safely beside other threads. */
export const EARLY_MALLOC_ZONE = 'DelegatingDefaultZoneForPartitionAlloc';
