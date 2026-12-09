"""Hands what was said to Visor and speaks its reply."""

from __future__ import annotations

import logging

from homeassistant.components import conversation
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import MATCH_ALL
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr, intent
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .api import CannotConnect, CertificateChanged, InvalidKey, Visor
from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Add Visor as a conversation agent."""
    async_add_entities([VisorAgent(entry)])


class VisorAgent(conversation.ConversationEntity):
    """Visor, answering in today's voice chat."""

    _attr_has_entity_name = True
    _attr_name = None

    def __init__(self, entry: ConfigEntry) -> None:
        self._visor = Visor.from_entry(dict(entry.data))
        self._attr_unique_id = entry.entry_id
        self._attr_device_info = dr.DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)},
            name="Visor",
            manufacturer="Visor",
            entry_type=dr.DeviceEntryType.SERVICE,
        )

    @property
    def supported_languages(self) -> str:
        """Visor answers in whatever language it's spoken to."""
        return MATCH_ALL

    async def _async_handle_message(
        self,
        user_input: conversation.ConversationInput,
        chat_log: conversation.ChatLog,
    ) -> conversation.ConversationResult:
        listen = False

        try:
            # A satellite heard it and speaks the reply; Assist typed in the app or a dashboard has none.
            speech, listen = await self._visor.ask(
                self.hass, user_input.text, user_input.satellite_id is not None
            )
        except InvalidKey:
            speech = "Visor doesn't know this Home Assistant anymore. Make a new setup code."
        except CertificateChanged:
            speech = "Visor's certificate changed. Make a new setup code."
        except CannotConnect as error:
            _LOGGER.warning("Visor didn't answer: %s", error)
            speech = "Visor isn't answering right now."

        chat_log.async_add_assistant_content_without_tools(
            conversation.AssistantContent(agent_id=user_input.agent_id, content=speech)
        )

        response = intent.IntentResponse(language=user_input.language)
        response.async_set_speech(speech)

        return conversation.ConversationResult(
            response=response,
            conversation_id=chat_log.conversation_id,
            continue_conversation=listen,
        )
