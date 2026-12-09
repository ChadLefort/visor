"""Talks to Visor over its LAN address, pinning its certificate."""

from __future__ import annotations

import base64
import binascii
import json
import re
from dataclasses import dataclass
from typing import Any

import aiohttp

from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .const import TIMEOUT_SECONDS, VOICE_KEY_PREFIX, VOICE_PATH

FINGERPRINT = re.compile(r"^([0-9A-F]{2}:){31}[0-9A-F]{2}$")


class InvalidSetupCode(Exception):
    """The setup code isn't one Visor made."""


class InvalidKey(Exception):
    """Visor doesn't know this key anymore."""


class CannotConnect(Exception):
    """Visor didn't answer."""


class CertificateChanged(CannotConnect):
    """Visor serves a certificate other than the one its setup code pinned."""


@dataclass(frozen=True)
class Visor:
    """Where Visor is, the key it gave Home Assistant and its certificate."""

    url: str
    key: str
    fingerprint: str

    @classmethod
    def from_setup_code(cls, code: str) -> Visor:
        """Read the code from Visor's Connectors page."""
        text = code.strip()

        try:
            data = json.loads(base64.urlsafe_b64decode(text + "=" * (-len(text) % 4)))
            visor = cls(url=data["url"], key=data["key"], fingerprint=data["fingerprint"].upper())
        except (binascii.Error, ValueError, KeyError, TypeError, AttributeError) as error:
            raise InvalidSetupCode from error

        if not visor.url.startswith("https://") or not visor.key.startswith(VOICE_KEY_PREFIX):
            raise InvalidSetupCode

        if not FINGERPRINT.match(visor.fingerprint):
            raise InvalidSetupCode

        return visor

    @classmethod
    def from_entry(cls, data: dict[str, Any]) -> Visor:
        """Rebuild from a config entry."""
        return cls(url=data["url"], key=data["key"], fingerprint=data["fingerprint"])

    def as_entry(self) -> dict[str, str]:
        """What the config entry keeps."""
        return {"url": self.url, "key": self.key, "fingerprint": self.fingerprint}

    async def _post(self, hass: HomeAssistant, body: dict[str, Any]) -> dict[str, Any]:
        # Visor's certificate comes from a local CA, so its fingerprint is pinned instead.
        pinned = aiohttp.Fingerprint(bytes.fromhex(self.fingerprint.replace(":", "")))

        try:
            async with async_get_clientsession(hass).post(
                f"{self.url}{VOICE_PATH}",
                json=body,
                headers={"Authorization": f"Bearer {self.key}"},
                ssl=pinned,
                timeout=aiohttp.ClientTimeout(total=TIMEOUT_SECONDS),
            ) as response:
                if response.status == 401:
                    raise InvalidKey

                if response.status >= 400:
                    raise CannotConnect(f"Visor answered {response.status}")

                return await response.json()
        except aiohttp.ServerFingerprintMismatch as error:
            raise CertificateChanged(str(error)) from error
        except (aiohttp.ClientError, TimeoutError) as error:
            raise CannotConnect(str(error)) from error

    async def check(self, hass: HomeAssistant) -> None:
        """Make sure Visor is reachable and still knows the key."""
        await self._post(hass, {"check": True})

    async def ask(self, hass: HomeAssistant, text: str, spoken: bool) -> tuple[str, bool]:
        """Send what was said; returns the reply to speak and whether to keep listening."""
        reply = await self._post(hass, {"text": text, "spoken": spoken})

        return str(reply.get("speech") or ""), bool(reply.get("listen"))
