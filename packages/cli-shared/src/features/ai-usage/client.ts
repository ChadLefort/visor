import { getAiUsageProviders, signedInPiUsageFamilies } from './providers';
import { readVisorUsage } from './visor-usage';

export const usageClient = {
  visor: readVisorUsage,
  signedIn: signedInPiUsageFamilies,
  providers: getAiUsageProviders,
};

export type UsageClient = typeof usageClient;
