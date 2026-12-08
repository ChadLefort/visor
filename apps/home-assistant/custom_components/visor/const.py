"""Constants for the Visor integration."""

DOMAIN = "visor"

CONF_SETUP_CODE = "setup_code"

# tooling/check.py compares these with Visor's voice contract in packages/shared.
VOICE_PATH = "/api/home-assistant/voice"

VOICE_KEY_PREFIX = "vsv_"

# Visor answers within 50 seconds or says it's still working.
TIMEOUT_SECONDS = 60
