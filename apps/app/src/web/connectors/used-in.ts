import { CONNECTOR_PLACES, CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';
import type { ConnectorId } from '@visor/shared/integrations/connector-words';

export const usedIn = (connector: ConnectorId) =>
  CONNECTOR_WORDS[connector].uses.map((place) => CONNECTOR_PLACES[place]).join(', ');
