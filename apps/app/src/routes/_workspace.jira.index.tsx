import { createFileRoute } from '@tanstack/react-router';

import { JiraView } from '~/web/jira/JiraView';
import { JiraSearchSchema } from '~/web/jira/search';
import { rememberSearch } from '~/web/router/remembered-search';

export const Route = createFileRoute('/_workspace/jira/')({
  validateSearch: JiraSearchSchema,
  beforeLoad: rememberSearch('/jira', JiraSearchSchema),
  component: JiraView,
});
