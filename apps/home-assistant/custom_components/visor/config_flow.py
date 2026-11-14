"""Pairs Home Assistant with Visor using the setup code from its Connectors page."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.helpers import selector

from .api import CannotConnect, InvalidKey, InvalidSetupCode, Visor
from .const import CONF_SETUP_CODE, DOMAIN

SCHEMA = vol.Schema(
    {vol.Required(CONF_SETUP_CODE): selector.TextSelector(selector.TextSelectorConfig(multiline=True))}
)


class VisorConfigFlow(ConfigFlow, domain=DOMAIN):
    """Paste a setup code; a new code replaces the old pairing."""

    VERSION = 1

    async def _pair(self, user_input: dict[str, Any] | None) -> tuple[Visor | None, dict[str, str]]:
        if user_input is None:
            return None, {}

        try:
            visor = Visor.from_setup_code(user_input[CONF_SETUP_CODE])
            await visor.check(self.hass)
        except InvalidSetupCode:
            return None, {"base": "invalid_setup_code"}
        except InvalidKey:
            return None, {"base": "invalid_key"}
        except CannotConnect:
            return None, {"base": "cannot_connect"}

        return visor, {}

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Ask for the setup code."""
        visor, errors = await self._pair(user_input)

        if visor:
            await self.async_set_unique_id(visor.url)
            self._abort_if_unique_id_configured(updates=visor.as_entry())

            return self.async_create_entry(title="Visor", data=visor.as_entry())

        return self.async_show_form(step_id="user", data_schema=SCHEMA, errors=errors)

    async def async_step_reconfigure(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Paste a new setup code after making one in Visor."""
        visor, errors = await self._pair(user_input)

        if visor:
            return self.async_update_reload_and_abort(
                self._get_reconfigure_entry(), data=visor.as_entry()
            )

        return self.async_show_form(step_id="reconfigure", data_schema=SCHEMA, errors=errors)
