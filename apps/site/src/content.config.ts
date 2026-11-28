import { docsLoader, i18nLoader } from '@astrojs/starlight/loaders';
import { docsSchema, i18nSchema } from '@astrojs/starlight/schema';
import { defineCollection } from 'astro:content';

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
  // Starlight reads this on every build, translated or not; en.json is where its English UI text
  // would be overridden.
  i18n: defineCollection({ loader: i18nLoader(), schema: i18nSchema() }),
};
